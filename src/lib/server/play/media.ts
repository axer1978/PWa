import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { eq } from 'drizzle-orm';
import type { ClipFormat } from '../../player/api-types';
import type { Db } from '../db';
import { users } from '../db/schema';
import { parseMediaFile, verifyMediaToken } from '../storage/local';
import { parseRange } from './range';

// GET/HEAD /media/<clipId>.<ext>?exp=…&uid=…&sig=… (STORAGE_DRIVER=local).
// The gate lets these through ('signed' in access.ts); this module is the whole
// authorisation: a valid, unexpired signature for this exact file, issued to a
// user who exists and is STILL age-verified (checked on every request, so URLs
// stop working as soon as verification is withdrawn). Only then does it touch
// the file system. Nothing here logs the URL: its query string is a credential.

export interface MediaDeps {
	db: Db;
	/** mediaKey(APP_SECRET) */
	key: Buffer;
	/** MEDIA_DIR */
	mediaDir: string;
	/** Upper bound for Cache-Control max-age (MEDIA_URL_TTL_SECONDS). */
	maxCacheSeconds: number;
	now?: () => Date;
}

const CONTENT_TYPES: Record<ClipFormat, string> = {
	// .opus files are Ogg Opus.
	opus: 'audio/ogg',
	m4a: 'audio/mp4'
};

const BASE_HEADERS = {
	'x-content-type-options': 'nosniff',
	'content-security-policy': "default-src 'none'",
	'cross-origin-resource-policy': 'same-origin'
};

const MESSAGES = {
	401: 'Sign-in required.',
	403: 'This link has expired or is not valid.',
	404: 'Not found.',
	416: 'Range not satisfiable.'
} as const;

export function mediaError(
	status: keyof typeof MESSAGES,
	headers: Record<string, string> = {}
): Response {
	return new Response(MESSAGES[status], {
		status,
		headers: {
			...BASE_HEADERS,
			'content-type': 'text/plain; charset=utf-8',
			'cache-control': 'no-store',
			...headers
		}
	});
}

async function stillVerified(db: Db, userId: string): Promise<boolean> {
	const [row] = await db
		.select({ avVerified: users.avVerified })
		.from(users)
		.where(eq(users.id, userId))
		.limit(1);
	return row?.avVerified === true;
}

/** A Range applies unless If-Range names a different version of the file. */
function rangeApplies(ifRange: string | null, etag: string, lastModified: string): boolean {
	return ifRange === null || ifRange === etag || ifRange === lastModified;
}

export async function serveMedia(
	deps: MediaDeps,
	req: { request: Request; url: URL; file: string; signedIn: boolean }
): Promise<Response> {
	const clip = parseMediaFile(req.file);
	if (!clip) return mediaError(404);

	const now = deps.now?.() ?? new Date();
	const token = verifyMediaToken(deps.key, req.file, req.url.searchParams, now);
	if (!token.ok) {
		// No credentials of any kind (no token, no session) is "sign in" (401);
		// a token that is present but wrong, tampered or expired is 403.
		return mediaError(token.reason === 'missing' && !req.signedIn ? 401 : 403);
	}
	if (!(await stillVerified(deps.db, token.userId))) return mediaError(403);

	// parseMediaFile already rules out separators; this keeps it true by construction.
	const root = resolve(deps.mediaDir);
	const path = resolve(root, req.file);
	if (dirname(path) !== root) return mediaError(404);
	const info = await stat(path).catch(() => null);
	if (!info?.isFile()) return mediaError(404);

	const size = info.size;
	const etag = `"${size.toString(16)}-${Math.floor(info.mtimeMs).toString(16)}"`;
	const lastModified = info.mtime.toUTCString();
	const nowSeconds = Math.floor(now.getTime() / 1000);
	const maxAge = Math.max(0, Math.min(token.exp - nowSeconds, deps.maxCacheSeconds));
	const headers: Record<string, string> = {
		...BASE_HEADERS,
		'content-type': CONTENT_TYPES[clip.format],
		'accept-ranges': 'bytes',
		// private: never in a shared cache; max-age: never beyond the URL's own life.
		'cache-control': `private, max-age=${maxAge}`,
		etag,
		'last-modified': lastModified
	};

	const range = rangeApplies(req.request.headers.get('if-range'), etag, lastModified)
		? parseRange(req.request.headers.get('range'), size)
		: ({ kind: 'full' } as const);
	if (range.kind === 'unsatisfiable') {
		return mediaError(416, { 'content-range': `bytes */${size}`, 'accept-ranges': 'bytes' });
	}

	let status = 200;
	let start = 0;
	let end = size - 1;
	if (range.kind === 'partial') {
		({ start, end } = range);
		status = 206;
		headers['content-range'] = `bytes ${start}-${end}/${size}`;
	}
	headers['content-length'] = String(end - start + 1);

	if (req.request.method === 'HEAD' || size === 0) return new Response(null, { status, headers });
	// Readable.toWeb ties the file handle's lifetime to the response: if the
	// client goes away, the web stream is cancelled and the file closed.
	const body = Readable.toWeb(createReadStream(path, { start, end })) as ReadableStream<Uint8Array>;
	return new Response(body, { status, headers });
}

import { CLIP_FORMATS, type ClipFormat } from '../../player/api-types';
import { deriveKey, hmacBase64Url, safeEqual } from '../crypto';
import { clipFileName, type SignInput, type StorageAdapter } from './types';

// Signed, expiring URLs for clips the app serves itself (STORAGE_DRIVER=local):
//   /media/<clipId>.<ext>?exp=<epoch seconds>&uid=<user id>&sig=<base64url HMAC-SHA256>
// The signature covers "<file>|<exp>|<uid>", so a URL can't be moved to another
// clip, stretched past its expiry or detached from the user it was issued to.
// The /media route (src/lib/server/play/media.ts) verifies it and re-checks that
// the user is still age-verified on every request.

/** Longest lifetime a URL may claim (MEDIA_URL_TTL_SECONDS max), plus clock skew. */
export const MAX_URL_LIFETIME_SECONDS = 3600 + 60;

/** A clip id (engine/schema.ts ClipId) and a known format: nothing that could form a path. */
const FILE = new RegExp(`^([a-z0-9][a-z0-9_-]{0,63})\\.(${CLIP_FORMATS.join('|')})$`);
const EXP = /^[1-9][0-9]{0,11}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** 32 bytes of HMAC-SHA256, base64url without padding. */
const SIG = /^[A-Za-z0-9_-]{43}$/;

/** The purpose-bound key for media URLs (never APP_SECRET itself). */
export function mediaKey(appSecret: string): Buffer {
	return deriveKey(appSecret, 'media');
}

function signature(key: Buffer, file: string, exp: number, uid: string): string {
	return hmacBase64Url(key, `${file}|${exp}|${uid}`);
}

/** Epoch seconds at which a URL signed at `now` expires. */
export function expiresAt(now: Date, ttlSeconds: number): number {
	return Math.floor(now.getTime() / 1000) + ttlSeconds;
}

/** "<clipId>.<ext>" → its parts, or null for anything else (so no path can be smuggled in). */
export function parseMediaFile(file: string): { clipId: string; format: ClipFormat } | null {
	const m = FILE.exec(file);
	return m ? { clipId: m[1]!, format: m[2] as ClipFormat } : null;
}

export function createLocalStorage(opts: { appSecret: string }): StorageAdapter {
	const key = mediaKey(opts.appSecret);
	return {
		id: 'local',
		// Same origin: already covered by 'self' in media-src and connect-src.
		mediaOrigins: [],
		signedUrl({ clipId, format, userId, ttlSeconds, now = new Date() }: SignInput): string {
			const file = clipFileName(clipId, format);
			const exp = expiresAt(now, ttlSeconds);
			const params = new URLSearchParams({
				exp: String(exp),
				uid: userId,
				sig: signature(key, file, exp, userId)
			});
			return `/media/${file}?${params}`;
		}
	};
}

export type TokenCheck =
	| { ok: true; userId: string; exp: number }
	| { ok: false; reason: 'missing' | 'malformed' | 'bad_signature' | 'expired' | 'too_long' };

/** The single value of a query parameter; repeated parameters are rejected as ambiguous. */
function single(params: URLSearchParams, name: string): string | null | undefined {
	const all = params.getAll(name);
	if (all.length === 0) return null;
	return all.length === 1 ? all[0] : undefined;
}

/**
 * Checks a media URL's token for `file` (already validated by parseMediaFile).
 * The signature is checked before anything else is believed, in constant time.
 */
export function verifyMediaToken(
	key: Buffer,
	file: string,
	params: URLSearchParams,
	now: Date = new Date()
): TokenCheck {
	const exp = single(params, 'exp');
	const uid = single(params, 'uid');
	const sig = single(params, 'sig');
	if (exp === null && uid === null && sig === null) return { ok: false, reason: 'missing' };
	if (!exp || !uid || !sig || !EXP.test(exp) || !UUID.test(uid) || !SIG.test(sig)) {
		return { ok: false, reason: 'malformed' };
	}

	const expSeconds = Number(exp);
	if (!safeEqual(signature(key, file, expSeconds, uid), sig)) {
		return { ok: false, reason: 'bad_signature' };
	}
	const nowSeconds = Math.floor(now.getTime() / 1000);
	if (expSeconds <= nowSeconds) return { ok: false, reason: 'expired' };
	// Only reachable with a leaked key or a changed TTL policy: refuse URLs that
	// claim to live longer than any URL we would ever issue.
	if (expSeconds - nowSeconds > MAX_URL_LIFETIME_SECONDS) return { ok: false, reason: 'too_long' };
	return { ok: true, userId: uid, exp: expSeconds };
}

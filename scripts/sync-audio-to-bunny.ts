// Uploads the clip files (content/audio/<clipId>.opus|.m4a) to the Bunny storage
// zone behind the CDN pull zone (STORAGE_DRIVER=bunny). Run it after adding or
// re-encoding clips, before deploying the session files that use them. Only this
// script uses the storage zone password; the running app never does.
//
//   npx tsx --env-file=.env scripts/sync-audio-to-bunny.ts [--dir content/audio] [--dry-run] [--force]
//
// Reads BUNNY_STORAGE_ZONE, BUNNY_STORAGE_PASSWORD, BUNNY_STORAGE_HOST and
// BUNNY_PATH_PREFIX. Bunny Edge Storage API (docs.bunny.net, Storage API reference):
// - GET  https://<host>/<zone><prefix>/        lists a folder (JSON array: ObjectName, Length, IsDirectory, …)
// - GET  https://<host>/<zone><prefix>/<file>  downloads a file
// - PUT  https://<host>/<zone><prefix>/<file>  uploads raw bytes (201); the optional
//   Checksum header (SHA-256, uppercase hex) makes the server reject corrupted uploads
// Every request authenticates with the AccessKey header (the zone password).
//
// A file is skipped as unchanged when the remote copy has the same size and the
// same SHA-256: from the listing's Checksum field when present (not in the
// documented schema), otherwise by downloading and hashing the remote copy.
// Remote files with no local counterpart are reported, never deleted.
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { envSchema } from '../src/lib/server/config/env-schema';
import { parseMediaFile } from '../src/lib/server/storage/local';

export interface SyncOptions {
	dir: string;
	zone: string;
	password: string;
	host: string;
	/** BUNNY_PATH_PREFIX, e.g. "/audio" ("" for the zone root). */
	prefix: string;
	dryRun: boolean;
	/** Upload everything, even files that look unchanged. */
	force: boolean;
	fetch?: typeof fetch;
	log?: (line: string) => void;
}

export interface SyncReport {
	uploaded: string[];
	unchanged: string[];
	failed: string[];
	remoteOnly: string[];
}

const LIST_TIMEOUT_MS = 30_000;
const TRANSFER_TIMEOUT_MS = 120_000;

const RemoteObject = z.object({
	ObjectName: z.string(),
	Length: z.number(),
	IsDirectory: z.boolean(),
	Checksum: z.string().nullish()
});

const sha256 = (data: Uint8Array) => createHash('sha256').update(data).digest('hex').toUpperCase();

function kb(bytes: number): string {
	return `${(bytes / 1024).toFixed(1)} KB`;
}

/** fetch() reports network failures as "fetch failed" with the reason in `cause`. */
function describe(e: unknown): string {
	const err = e as Error & { cause?: { message?: string } };
	return err.cause?.message ? `${err.message} (${err.cause.message})` : String(err.message ?? e);
}

export class SyncError extends Error {
	override name = 'SyncError';
}

export async function syncAudio(opts: SyncOptions): Promise<SyncReport> {
	const http = opts.fetch ?? fetch;
	const log = opts.log ?? console.log;
	if (!/^[A-Za-z0-9.-]+$/.test(opts.host))
		throw new SyncError(`invalid storage host "${opts.host}"`);
	const folder = `https://${opts.host}/${encodeURIComponent(opts.zone)}${opts.prefix}/`;
	const auth = { AccessKey: opts.password };

	const names = (await readdir(opts.dir)).filter((f) => !f.startsWith('.')).sort();
	const clips = names.filter((f) => parseMediaFile(f));
	for (const f of names.filter((n) => !parseMediaFile(n))) {
		log(`  skip      ${f} (not a <clipId>.opus|.m4a file name)`);
	}
	if (!clips.length) throw new SyncError(`no clip files in ${opts.dir}`);

	const listing = await http(folder, {
		headers: { ...auth, accept: 'application/json' },
		signal: AbortSignal.timeout(LIST_TIMEOUT_MS)
	});
	// 404: the folder doesn't exist yet; the first upload creates it.
	if (!listing.ok && listing.status !== 404) {
		throw new SyncError(`listing ${opts.prefix || '/'} failed: HTTP ${listing.status}`);
	}
	const remote = new Map(
		(listing.ok ? z.array(RemoteObject).parse(await listing.json()) : [])
			.filter((o) => !o.IsDirectory)
			.map((o) => [o.ObjectName, o])
	);

	async function remoteMatches(name: string, local: Uint8Array, hash: string): Promise<boolean> {
		const r = remote.get(name);
		if (!r || r.Length !== local.byteLength) return false;
		if (r.Checksum) return r.Checksum.toUpperCase() === hash;
		const res = await http(folder + name, {
			headers: auth,
			signal: AbortSignal.timeout(TRANSFER_TIMEOUT_MS)
		});
		if (!res.ok) return false;
		return sha256(new Uint8Array(await res.arrayBuffer())) === hash;
	}

	const report: SyncReport = { uploaded: [], unchanged: [], failed: [], remoteOnly: [] };
	for (const name of clips) {
		try {
			const data = new Uint8Array(await readFile(join(opts.dir, name)));
			const hash = sha256(data);
			if (!opts.force && (await remoteMatches(name, data, hash))) {
				report.unchanged.push(name);
				log(`  same      ${name}`);
				continue;
			}
			if (opts.dryRun) {
				report.uploaded.push(name);
				log(`  upload    ${name} (${kb(data.byteLength)}) [dry run]`);
				continue;
			}
			const res = await http(folder + name, {
				method: 'PUT',
				headers: { ...auth, Checksum: hash, 'content-type': 'application/octet-stream' },
				body: data,
				signal: AbortSignal.timeout(TRANSFER_TIMEOUT_MS)
			});
			if (res.status !== 201 && res.status !== 200) throw new SyncError(`HTTP ${res.status}`);
			report.uploaded.push(name);
			log(`  upload    ${name} (${kb(data.byteLength)})`);
		} catch (e) {
			report.failed.push(name);
			log(`  FAIL      ${name}: ${describe(e)}`);
		}
	}

	const local = new Set(clips);
	for (const name of [...remote.keys()].sort()) {
		if (!local.has(name)) {
			report.remoteOnly.push(name);
			log(`  remote    ${name} (not in ${opts.dir}; left in place)`);
		}
	}
	return report;
}

const SyncEnv = z.object({
	BUNNY_STORAGE_ZONE: z.string({ error: 'is required' }).min(1, 'is required'),
	BUNNY_STORAGE_PASSWORD: z.string({ error: 'is required' }).min(1, 'is required'),
	BUNNY_STORAGE_HOST: envSchema.shape.BUNNY_STORAGE_HOST,
	BUNNY_PATH_PREFIX: envSchema.shape.BUNNY_PATH_PREFIX
});

async function main(): Promise<number> {
	const { values } = parseArgs({
		options: {
			dir: { type: 'string', default: 'content/audio' },
			'dry-run': { type: 'boolean', default: false },
			force: { type: 'boolean', default: false }
		}
	});
	const env = SyncEnv.safeParse(process.env);
	if (!env.success) {
		for (const issue of env.error.issues) {
			console.error(`sync-audio: ${issue.path.join('.')} ${issue.message}`);
		}
		console.error('sync-audio: pass the env file, e.g. npx tsx --env-file=.env scripts/…');
		return 1;
	}

	const { BUNNY_STORAGE_ZONE, BUNNY_STORAGE_PASSWORD, BUNNY_STORAGE_HOST, BUNNY_PATH_PREFIX } =
		env.data;
	console.log(
		`sync-audio: ${values.dir}/ → ${BUNNY_STORAGE_HOST}/${BUNNY_STORAGE_ZONE}${BUNNY_PATH_PREFIX}/` +
			(values['dry-run'] ? ' (dry run)' : '')
	);
	try {
		const r = await syncAudio({
			dir: values.dir,
			zone: BUNNY_STORAGE_ZONE,
			password: BUNNY_STORAGE_PASSWORD,
			host: BUNNY_STORAGE_HOST,
			prefix: BUNNY_PATH_PREFIX,
			dryRun: values['dry-run'],
			force: values.force
		});
		const verb = values['dry-run'] ? 'to upload' : 'uploaded';
		console.log(
			`sync-audio: ${r.uploaded.length} ${verb}, ${r.unchanged.length} unchanged, ` +
				`${r.failed.length} failed, ${r.remoteOnly.length} only on the CDN`
		);
		return r.failed.length ? 1 : 0;
	} catch (e) {
		console.error(`sync-audio: ${describe(e)}`);
		return 1;
	}
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
	process.exitCode = await main();
}

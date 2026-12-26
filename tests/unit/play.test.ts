import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { ClipUrlsResponse } from '../../src/lib/player/api-types';
import { loadCatalog } from '../../src/lib/server/content/catalog';
import type { Db } from '../../src/lib/server/db';
import { entitlements, users } from '../../src/lib/server/db/schema';
import { clipUrlsResponse, type ClipDeps } from '../../src/lib/server/play/clips';
import { serveMedia } from '../../src/lib/server/play/media';
import { progressGetResponse, progressPutResponse } from '../../src/lib/server/play/progress';
import { parseRange } from '../../src/lib/server/play/range';
import { captionsDir, clipWords } from '../../src/lib/server/play/words';
import { createRateLimiter } from '../../src/lib/server/rate-limit';
import { createLocalStorage, mediaKey } from '../../src/lib/server/storage/local';
import { person } from '../helpers/people';
import { createTestDb } from '../helpers/test-db';

const SECRET = 's'.repeat(32);
const catalog = loadCatalog(resolve(import.meta.dirname, '../../sessions'));
const mediaDir = mkdtempSync(join(tmpdir(), 'media-'));
const FILE = 'demo-free-intro.opus';
writeFileSync(join(mediaDir, FILE), '0123456789');

let db: Db;
let close: () => Promise<void>;
beforeAll(async () => ({ db, close } = await createTestDb()));
afterAll(async () => {
	rmSync(mediaDir, { recursive: true });
	await close();
});
beforeEach(() => db.delete(users));

const deps = (limit = 100) => ({
	db,
	catalog,
	storage: createLocalStorage({ appSecret: SECRET }),
	ttlSeconds: 600,
	limiter: createRateLimiter({ limit, windowMs: 60_000 })
});

describe('clip links', () => {
	const ask = async (
		user: Awaited<ReturnType<typeof person>> | null,
		sessionId: string,
		node: string | null
	) => (await clipUrlsResponse(deps(), { user, sessionId, node })).status;

	it('bring the words of those clips along, and only for people who may play', async () => {
		const verified = await person(db, 'w@example.com', true);
		const words: ClipDeps['words'] = async (id) =>
			id.endsWith('-intro') ? { ms: 900, lines: [[0, 900, `Hello from ${id}.`]] } : null;
		const ask = (sessionId: string) =>
			clipUrlsResponse({ ...deps(), words }, { user: verified, sessionId, node: 'intro' });
		const free = (await (await ask('demo-free')).json()) as ClipUrlsResponse;
		expect(Object.keys(free.words!)).toEqual(['demo-free-intro']);
		const paid = await ask('demo-sub');
		expect(paid.status).toBe(402);
		expect(await paid.text()).not.toContain('Hello');
	});

	it("find a clip's words next to the audio, or none", async () => {
		const root = mkdtempSync(join(tmpdir(), 'words-'));
		const audio = join(root, 'audio');
		mkdirSync(captionsDir(audio));
		writeFileSync(join(captionsDir(audio), 'a.json'), '{"ms":5,"lines":[]}');
		expect(await clipWords(audio, 'a')).toEqual({ ms: 5, lines: [] });
		expect(await clipWords(audio, 'b')).toBeNull();
		rmSync(root, { recursive: true });
	});

	it('need sign-in, the age check and a plan, in that order', async () => {
		const plain = await person(db, 'a@example.com');
		const verified = await person(db, 'b@example.com', true);
		expect(await ask(null, 'demo-free', 'intro')).toBe(401);
		expect(await ask(plain, 'demo-free', 'intro')).toBe(403);
		expect(await ask(verified, 'demo-free', 'intro')).toBe(200);
		expect(await ask(verified, 'demo-sub', 'intro')).toBe(402);
		expect(await ask(verified, 'nope', 'intro')).toBe(404);
		expect(await ask(verified, 'demo-free', 'nope')).toBe(404);
		expect(await ask(verified, 'demo-free', '../x')).toBe(400);

		await db.insert(entitlements).values({
			userId: verified.id,
			kind: 'subscription',
			planId: 'monthly',
			provider: 'mock',
			providerRef: 'r1',
			status: 'active',
			currentPeriodEnd: new Date(Date.now() + 1000 * 60)
		});
		expect(await ask(verified, 'demo-sub', 'intro')).toBe(200);
	});

	it('cover the current node and one step ahead, never the whole session', async () => {
		const user = await person(db, 'a@example.com', true);
		const res = await clipUrlsResponse(deps(), { user, sessionId: 'demo-free', node: 'intro' });
		const { clips } = (await res.json()) as ClipUrlsResponse;
		expect(Object.keys(clips)).toEqual(['demo-free-intro', 'demo-free-hub']);
	});

	it('are rate-limited per user', async () => {
		const user = await person(db, 'a@example.com', true);
		const d = deps(1);
		const input = { user, sessionId: 'demo-free', node: 'intro' };
		expect((await clipUrlsResponse(d, input)).status).toBe(200);
		expect((await clipUrlsResponse(d, input)).status).toBe(429);
	});
});

describe('signed media', () => {
	const link = (userId: string, now = new Date()) =>
		new URL(
			createLocalStorage({ appSecret: SECRET }).signedUrl({
				clipId: 'demo-free-intro',
				format: 'opus',
				userId,
				ttlSeconds: 600,
				now
			}),
			'https://app.test'
		);
	const get = (url: URL, opts: { file?: string; range?: string; signedIn?: boolean } = {}) =>
		serveMedia(
			{ db, key: mediaKey(SECRET), mediaDir, maxCacheSeconds: 600 },
			{
				request: new Request(url, { headers: opts.range ? { range: opts.range } : {} }),
				url,
				file: opts.file ?? FILE,
				signedIn: opts.signedIn ?? true
			}
		);

	it('plays with a valid link, including byte ranges', async () => {
		const user = await person(db, 'a@example.com', true);
		const full = await get(link(user.id));
		expect([full.status, await full.text()]).toEqual([200, '0123456789']);
		expect(full.headers.get('content-type')).toBe('audio/ogg');
		const part = await get(link(user.id), { range: 'bytes=2-4' });
		expect([part.status, await part.text()]).toEqual([206, '234']);
		expect(part.headers.get('content-range')).toBe('bytes 2-4/10');
	});

	it('refuses missing, moved, stretched and expired links', async () => {
		const user = await person(db, 'a@example.com', true);
		const bare = new URL(`https://app.test/media/${FILE}`);
		expect((await get(bare, { signedIn: false })).status).toBe(401);
		expect((await get(bare)).status).toBe(403);
		expect((await get(link(user.id), { file: 'demo-sub-intro.opus' })).status).toBe(403);
		const stretched = link(user.id);
		stretched.searchParams.set('exp', String(Number(stretched.searchParams.get('exp')) + 60));
		expect((await get(stretched)).status).toBe(403);
		expect((await get(link(user.id, new Date(Date.now() - 601_000)))).status).toBe(403);
		expect((await get(link(user.id), { file: '..%2f.env' })).status).toBe(404);
	});

	it('stops working as soon as the age check is withdrawn', async () => {
		const user = await person(db, 'a@example.com', true);
		const url = link(user.id);
		await db.update(users).set({ avVerified: false }).where(eq(users.id, user.id));
		expect((await get(url)).status).toBe(403);
	});

	it.each([
		[null, { kind: 'full' }],
		['bytes=5-', { kind: 'partial', start: 5, end: 9 }],
		['bytes=-3', { kind: 'partial', start: 7, end: 9 }],
		['bytes=0-99', { kind: 'partial', start: 0, end: 9 }],
		['bytes=10-', { kind: 'unsatisfiable' }],
		['bytes=4-2', { kind: 'unsatisfiable' }],
		['bytes=0-1,3-4', { kind: 'full' }]
	])('range %s', (header, expected) => {
		expect(parseRange(header, 10)).toEqual(expected);
	});
});

describe('progress', () => {
	it('is saved and read back, but only for positions that exist', async () => {
		const user = await person(db, 'a@example.com', true);
		const at = { user, sessionId: 'demo-free' };
		const put = async (body: unknown) =>
			(
				await progressPutResponse(deps(), {
					...at,
					request: new Request('https://app.test/', {
						method: 'PUT',
						headers: { 'content-type': 'application/json' },
						body: JSON.stringify(body)
					})
				})
			).status;
		expect((await progressGetResponse(deps(), at)).status).toBe(204);
		expect(await put({ nodeId: 'hub', state: { pace: 'fast' }, done: false })).toBe(200);
		expect(await put({ nodeId: 'nope', state: {}, done: false })).toBe(400);
		expect(await put({ nodeId: 'hub', state: { pace: 5 }, done: false })).toBe(400);
		expect(await put({ nodeId: 'hub', state: {}, done: true })).toBe(400);
		expect(await (await progressGetResponse(deps(), at)).json()).toMatchObject({
			nodeId: 'hub',
			state: { pace: 'fast', intensity: 1 },
			done: false
		});
	});
});

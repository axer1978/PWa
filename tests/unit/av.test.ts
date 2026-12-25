import { constants, generateKeyPairSync, sign } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSession, validateSession } from '../../src/lib/server/auth/session';
import { createMockProvider, signedMockCallback } from '../../src/lib/server/av/mock';
import { handleYotiNotification } from '../../src/lib/server/av/notifications';
import { afterVerified, callbackRedirect } from '../../src/lib/server/av/redirects';
import {
	ATTEMPT_TTL_MS,
	ATTEMPTS_PER_HOUR,
	beginVerification,
	completeVerification,
	confirmAdult
} from '../../src/lib/server/av/service';
import { createYotiProvider, verifyYotiNotification } from '../../src/lib/server/av/yoti';
import type { Db } from '../../src/lib/server/db';
import { users } from '../../src/lib/server/db/schema';
import { person } from '../helpers/people';
import { createTestDb } from '../helpers/test-db';

const ORIGIN = 'https://app.test';
const key = Buffer.from('k'.repeat(32));
const mock = createMockProvider({ key });
const t0 = new Date();

let db: Db;
let close: () => Promise<void>;
beforeAll(async () => ({ db, close } = await createTestDb()));
afterAll(() => close());
beforeEach(async () => {
	await db.delete(users);
	vi.spyOn(console, 'warn').mockImplementation(() => {});
	vi.spyOn(console, 'error').mockImplementation(() => {});
});

const isVerified = async (id: string) =>
	(await db.select().from(users).where(eq(users.id, id)))[0]!.avVerified;

async function started(email = 'a@example.com') {
	const user = await person(db, email);
	const r = await beginVerification(db, user, mock, { origin: ORIGIN, next: '/play/x', now: t0 });
	if (!r.ok) throw new Error(r.reason);
	return { user, attemptId: r.attemptId };
}

function callback(attemptId: string, userId: string, outcome: 'approve' | 'decline' = 'approve') {
	const back = `${ORIGIN}/av/callback/mock?attempt=${attemptId}`;
	return new URL(signedMockCallback(key, back, { attemptId, userId, outcome, now: t0.getTime() }));
}
const complete = (attemptId: string, user: { id: string }, url: URL, now = t0) =>
	completeVerification(db, {
		provider: mock,
		attemptId,
		user,
		url,
		request: new Request(url),
		now
	});

describe('age check', () => {
	it('verifies the user after an approved check, and repeats are harmless', async () => {
		const { user, attemptId } = await started();
		const url = callback(attemptId, user.id);
		expect(await complete(attemptId, user, url)).toEqual({ status: 'passed' });
		expect(await isVerified(user.id)).toBe(true);
		expect(await complete(attemptId, user, url)).toEqual({ status: 'passed' });
	});

	it('does not verify after a declined check', async () => {
		const { user, attemptId } = await started();
		const url = callback(attemptId, user.id, 'decline');
		expect(await complete(attemptId, user, url)).toEqual({ status: 'failed' });
		// A later approval can't reopen it.
		expect(await complete(attemptId, user, callback(attemptId, user.id))).toEqual({
			status: 'failed'
		});
		expect(await isVerified(user.id)).toBe(false);
	});

	it('refuses an edited outcome, an unsigned callback and another user’s attempt', async () => {
		const { user, attemptId } = await started();
		const other = await person(db, 'b@example.com');

		const edited = callback(attemptId, user.id, 'decline');
		edited.searchParams.set('outcome', 'approve');
		expect(await complete(attemptId, user, edited)).toEqual({ status: 'invalid' });

		const unsigned = callback(attemptId, user.id);
		unsigned.searchParams.delete('sig');
		expect(await complete(attemptId, user, unsigned)).toEqual({ status: 'invalid' });

		expect(await complete(attemptId, other, callback(attemptId, user.id))).toEqual({
			status: 'invalid'
		});
		expect(await isVerified(user.id)).toBe(false);
		expect(await isVerified(other.id)).toBe(false);
	});

	it('expires unfinished attempts', async () => {
		const { user, attemptId } = await started();
		const late = new Date(t0.getTime() + ATTEMPT_TTL_MS);
		expect(await complete(attemptId, user, callback(attemptId, user.id), late)).toEqual({
			status: 'expired'
		});
	});

	it('limits how many checks can be started per hour', async () => {
		const user = await person(db, 'a@example.com');
		for (let i = 0; i < ATTEMPTS_PER_HOUR; i++) {
			expect((await beginVerification(db, user, mock, { origin: ORIGIN, now: t0 })).ok).toBe(true);
		}
		expect(await beginVerification(db, user, mock, { origin: ORIGIN, now: t0 })).toEqual({
			ok: false,
			reason: 'rate_limited'
		});
	});

	it('sends people on to a safe page only', () => {
		expect(afterVerified('/play/x')).toBe('/play/x');
		expect(afterVerified('/.//evil.example')).toBe('/library');
		expect(afterVerified('/verify-age?next=/x')).toBe('/library');
		expect(callbackRedirect('invalid', { next: '/play/x' })).toBe(
			'/verify-age?result=error&next=%2Fplay%2Fx'
		);
	});
});

describe('Yoti', () => {
	const provider = (reply: (path: string) => unknown) =>
		createYotiProvider({
			sdkId: 'sdk',
			apiKey: 'secret',
			baseUrl: 'https://yoti.test/api/v1',
			hostedUrl: 'https://yoti.test',
			threshold: 18,
			ttlSeconds: 3600,
			fetch: (async (url: string) => Response.json(reply(new URL(url).pathname))) as typeof fetch
		});

	async function run(result: Record<string, unknown>) {
		const yoti = provider((path) => (path.endsWith('/result') ? result : { id: 'session-1' }));
		const user = await person(db, 'y@example.com');
		const r = await beginVerification(db, user, yoti, { origin: ORIGIN });
		if (!r.ok) throw new Error(r.reason);
		expect(r.redirectUrl).toBe('https://yoti.test/?sessionId=session-1&sdkId=sdk');
		// Whatever the browser claims is ignored; only Yoti's own answer counts.
		const url = new URL(`${ORIGIN}/av/callback/yoti?attempt=${r.attemptId}&status=COMPLETE`);
		const done = await completeVerification(db, {
			provider: yoti,
			attemptId: r.attemptId,
			user,
			url,
			request: new Request(url)
		});
		return { ...done, verified: await isVerified(user.id) };
	}

	it.each([
		[{ status: 'COMPLETE', type: 'OVER' }, 'passed', true],
		[{ status: 'COMPLETE', type: 'OVER', age: 17 }, 'failed', false],
		[{ status: 'COMPLETE', type: 'UNDER' }, 'failed', false],
		[{ status: 'FAIL' }, 'failed', false],
		[{ status: 'PENDING' }, 'pending', false],
		[{ status: 'EXPIRED' }, 'expired', false],
		[{ status: 'SOMETHING_NEW' }, 'error', false],
		[{ status: 'COMPLETE', reference_id: 'someone-else' }, 'invalid', false]
	])('%o → %s', async (result, status, verified) => {
		expect(await run(result)).toEqual({ status, verified });
	});

	const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
	const pem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
	function signed(payload: Record<string, unknown>) {
		const signature = sign('sha256', Buffer.from(JSON.stringify(payload)), {
			key: privateKey,
			padding: constants.RSA_PKCS1_PSS_PADDING
		}).toString('base64');
		return { ...payload, sequence_number: 1, signature };
	}

	it('accepts only notifications with a genuine signature', () => {
		const good = signed({ session_key: 'session-1', topic: 'session_completion' });
		expect(verifyYotiNotification(good, pem)).toEqual({ sessionId: 'session-1' });
		expect(verifyYotiNotification({ ...good, session_key: 'session-2' }, pem)).toBeNull();
		expect(verifyYotiNotification({ session_key: 'session-1' }, pem)).toBeNull();
	});

	it('a notification finishes the check of someone who closed the tab', async () => {
		const yoti = provider((p) =>
			p.endsWith('/result') ? { status: 'COMPLETE', type: 'OVER' } : { id: 'session-9' }
		);
		const user = await person(db, 'y@example.com');
		await beginVerification(db, user, yoti, { origin: ORIGIN });
		const url = new URL(`${ORIGIN}/av/webhook/yoti`);
		const send = (body: unknown) =>
			handleYotiNotification(
				db,
				yoti,
				new Request(url, { method: 'POST', body: JSON.stringify(body) }),
				{ url, publicKey: pem }
			);
		expect((await send({ session_key: 'session-9', signature: 'bm8=' })).status).toBe(401);
		expect(await isVerified(user.id)).toBe(false);
		expect((await send(signed({ session_key: 'session-9' }))).status).toBe(200);
		expect(await isVerified(user.id)).toBe(true);
	});
});

it('takes your own word, except where a provider is needed, and a provider then outranks it', async () => {
	const user = await person(db, 'a@example.com');
	await confirmAdult(db, user.id);
	expect(await isVerified(user.id)).toBe(true);

	const { token } = await createSession(db, user.id, { ttlDays: 1 });
	const seen = async (needsProvider: boolean) =>
		(await validateSession(db, token, { ttlDays: 1, needsProvider }))?.user.avVerified;
	expect(await seen(false)).toBe(true);
	expect(await seen(true)).toBe(false);

	const check = await beginVerification(db, user, mock, { origin: ORIGIN, now: t0 });
	if (!check.ok) throw new Error(check.reason);
	const url = callback(check.attemptId, user.id);
	expect(await complete(check.attemptId, user, url)).toEqual({ status: 'passed' });
	expect(await seen(true)).toBe(true);

	await confirmAdult(db, user.id);
	expect(await seen(true)).toBe(true);
});

it('only the age-check service ever sets users.av_*', () => {
	const root = resolve(import.meta.dirname, '../../src');
	const writers = readdirSync(root, { recursive: true, encoding: 'utf8' })
		.filter((f) => /\.(ts|svelte)$/.test(f))
		.filter((f) => /avVerified:\s*true/.test(readFileSync(join(root, f), 'utf8')))
		.map((f) => f.replaceAll('\\', '/'));
	expect(writers).toEqual(['lib/server/av/service.ts']);
});

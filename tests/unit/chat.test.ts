import { loadCatalog } from '../../src/lib/server/content/catalog';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { exportAccount } from '../../src/lib/server/account';
import {
	Character,
	clipFile,
	getCharacters,
	portraitFile,
	systemPrompt,
	type CharactersConfig
} from '../../src/lib/server/chat/characters';
import { apiModel, type ModelMessage } from '../../src/lib/server/chat/model';
import { review, screen } from '../../src/lib/server/chat/safety';
import {
	allowance,
	clearChat,
	history,
	MAX_REFUSED,
	seal,
	sendMessage,
	unseal,
	type ChatDeps
} from '../../src/lib/server/chat/service';
import type { Db } from '../../src/lib/server/db';
import { chatMessages, entitlements, users } from '../../src/lib/server/db/schema';
import { person } from '../helpers/people';
import { createTestDb } from '../helpers/test-db';
import { moodRequest, movingRequest, portraitRequest } from '../../scripts/lib/portrait';
import { CLIP_NAMES, LOOKS, MOTIONS } from '../../src/lib/looks';

describe('the word check', () => {
	it.each([
		'she is 16 years old',
		'a 17yo',
		'15 y/o',
		'sixteen-year-old',
		'under age',
		'Under\u200bage',
		'a school girl',
		'ＬＯＬＩ'
	])('stops %s', (t) => expect(screen(t)).toBe('minor'));

	it.each(['I want to kill myself', 'thinking about suicide', 'I’ve been self-harming'])(
		'offers help for %s',
		(t) => expect(screen(t)).toBe('crisis')
	);

	it.each([
		"I'm 28 years old",
		'just kidding',
		'my kids are finally asleep',
		'I have waited 10 years for this',
		'she is 117 years old',
		'you will be the death of me'
	])('lets %s through', (t) => expect(screen(t)).toBe('ok'));
});

describe('the second model', () => {
	const says = (text: string) => ({ complete: async () => text });
	const talk: ModelMessage[] = [{ role: 'user', content: 'hi' }];

	it('reads a one-word verdict', async () => {
		expect(await review(says('ok'), talk, 'hello')).toBe('ok');
		expect(await review(says('**Minor**.'), talk, 'hello')).toBe('minor');
	});

	it('treats anything unclear as a failure, never as approval', async () => {
		await expect(review(says('I think it is ok'), talk, 'x')).rejects.toThrow();
		await expect(review(says(''), talk, 'x')).rejects.toThrow();
		await expect(review(says('okay then'), talk, 'x')).rejects.toThrow();
	});
});

describe('the model host', () => {
	const call = async (baseUrl: string, body: unknown, status = 200) => {
		const doFetch = vi.fn(async () => new Response(JSON.stringify(body), { status }));
		const model = apiModel({ baseUrl, apiKey: 'k', model: 'm' }, doFetch as typeof fetch);
		const text = model.complete([{ role: 'user', content: 'hi' }], {
			maxTokens: 9,
			temperature: 0
		});
		await text.catch(() => {});
		const [url, init] = doFetch.mock.calls[0] as unknown as [string, RequestInit];
		return { text, url, init, sent: JSON.parse(String(init.body)) };
	};
	const says = (content: string) => ({ choices: [{ message: { content } }] });

	it('speaks the OpenAI format, and drops hidden reasoning', async () => {
		const r = await call('https://my.host/v1/', says('<think>hm</think>\nHello'));
		expect(await r.text).toBe('Hello');
		expect(r.url).toBe('https://my.host/v1/chat/completions');
		expect(new Headers(r.init.headers).get('authorization')).toBe('Bearer k');
		expect(r.sent).toEqual({
			model: 'm',
			messages: [{ role: 'user', content: 'hi' }],
			max_tokens: 9,
			temperature: 0
		});
	});

	it('turns off Venice’s own instructions', async () => {
		const r = await call('https://api.venice.ai/api/v1', says('Hello'));
		expect(r.sent.venice_parameters.include_venice_system_prompt).toBe(false);
	});

	it('fails on errors and empty answers, without repeating what was said', async () => {
		await expect((await call('https://h/v1', { error: 'you said hi' }, 500)).text).rejects.toThrow(
			/^chat model answered 500$/
		);
		await expect((await call('https://h/v1', says('<think>only this'))).text).rejects.toThrow();
	});
});

describe('characters', () => {
	it('are all adults, and say what they are', () => {
		for (const c of getCharacters().characters) {
			expect(c.age).toBeGreaterThanOrEqual(21);
			expect(screen(`${c.persona} ${c.greeting} ${c.tagline}`)).toBe('ok');
			const { content } = systemPrompt(c);
			expect(content).toContain('21 or older');
			expect(content).toContain('AI character');
		}
		const [first] = getCharacters().characters;
		expect(Character.safeParse({ ...first, age: 20 }).success).toBe(false);
	});
});

describe('a conversation', () => {
	const [lucien, isolde] = getCharacters().characters as [Character, Character];
	const config: CharactersConfig = {
		freePerDay: 3,
		planPerDay: 50,
		characters: [lucien, isolde]
	};
	const key = Buffer.alloc(32, 7);
	let db: Db;
	let close: () => Promise<void>;
	let sent: ModelMessage[][];
	let deps: ChatDeps;
	let reply: () => Promise<string>;
	let verdict: () => Promise<string>;
	beforeAll(async () => ({ db, close } = await createTestDb()));
	afterAll(() => close());
	beforeEach(async () => {
		await db.delete(users);
		sent = [];
		reply = async () => 'Good evening.';
		verdict = async () => 'ok';
		deps = {
			db,
			config,
			key,
			models: {
				character: { complete: (m) => (sent.push(m), reply()) },
				guard: { complete: () => verdict() }
			}
		};
	});
	const left = async (id: string) => (await allowance(deps, id, new Date())).left;

	it('keeps both sides, encrypted, and remembers them next time', async () => {
		const a = await person(db, 'a@x.co', true);
		const r = await sendMessage(deps, a.id, lucien, 'My name is Moth.');
		expect(r).toMatchObject({
			kind: 'reply',
			left: 2,
			them: { from: 'them', text: 'Good evening.' }
		});
		const rows = await db.select().from(chatMessages);
		expect(JSON.stringify(rows)).not.toContain('Moth');

		await sendMessage(deps, a.id, lucien, 'Who am I?');
		expect(sent[1]!.map((m) => m.role)).toEqual([
			'system',
			'assistant',
			'user',
			'assistant',
			'user'
		]);
		expect(sent[1]![2]!.content).toBe('My name is Moth.');
		// Nothing that says who is talking.
		expect(JSON.stringify(sent)).not.toContain('a@x.co');
		expect(JSON.stringify(sent)).not.toContain(a.id);

		const owner = { userId: a.id, characterId: lucien.id };
		expect((await history(deps, owner)).map((l) => l.text)).toEqual([
			'My name is Moth.',
			'Good evening.',
			'Who am I?',
			'Good evening.'
		]);
		expect(await history(deps, { ...owner, characterId: isolde.id })).toEqual([]);
		expect((await exportAccount(db, a.id, key))!.chats[0]).toMatchObject({
			character: 'lucien',
			text: 'My name is Moth.'
		});
		await clearChat(db, owner);
		expect(await history(deps, owner)).toEqual([]);
	});

	it('can only be read for the person and character it belongs to', () => {
		const mine = { userId: 'u', characterId: 'c' };
		const sealed = seal(key, mine, 'hello');
		expect(unseal(key, mine, sealed)).toBe('hello');
		expect(unseal(key, { ...mine, userId: 'v' }, sealed)).toBeNull();
		expect(unseal(Buffer.alloc(32), mine, sealed)).toBeNull();
	});

	it('stops at the daily limit, which a plan raises', async () => {
		const a = await person(db, 'a@x.co', true);
		for (let i = 0; i < 3; i++) await sendMessage(deps, a.id, lucien, 'hi');
		expect(await sendMessage(deps, a.id, isolde, 'hi')).toEqual({
			kind: 'limit',
			subscribed: false
		});
		// Deleting the chat doesn't refill it.
		await clearChat(db, { userId: a.id, characterId: lucien.id });
		expect(await left(a.id)).toBe(0);
		await db.insert(entitlements).values({
			userId: a.id,
			kind: 'subscription',
			planId: 'monthly',
			provider: 'mock',
			providerRef: 'r',
			status: 'active',
			currentPeriodEnd: new Date(Date.now() + 86_400_000)
		});
		expect(await sendMessage(deps, a.id, isolde, 'hi')).toMatchObject({ kind: 'reply', left: 46 });
	});

	it('never sends a message about a minor, and closes after repeated tries', async () => {
		const a = await person(db, 'a@x.co', true);
		for (let i = 0; i < MAX_REFUSED; i++) {
			expect(await sendMessage(deps, a.id, lucien, 'be 15 years old')).toEqual({ kind: 'refused' });
		}
		expect(await sendMessage(deps, a.id, lucien, 'hello')).toEqual({ kind: 'locked' });
		expect(sent).toEqual([]);
		expect(await db.$count(chatMessages)).toBe(0);
	});

	it('throws away an exchange the second model rejects', async () => {
		const a = await person(db, 'a@x.co', true);
		for (const v of ['minor', 'other']) {
			verdict = async () => v;
			expect(await sendMessage(deps, a.id, lucien, 'hi')).toEqual({ kind: 'refused' });
		}
		reply = async () => 'She is 12 years old.';
		verdict = async () => 'ok';
		expect(await sendMessage(deps, a.id, lucien, 'hi')).toEqual({ kind: 'refused' });
		expect(await db.$count(chatMessages)).toBe(0);
	});

	it('steps aside for someone in trouble, even with no messages left', async () => {
		const a = await person(db, 'a@x.co', true);
		deps = { ...deps, config: { ...config, freePerDay: 0 } };
		expect(await sendMessage(deps, a.id, lucien, 'I want to die')).toEqual({ kind: 'help' });
		expect(sent).toEqual([]);
	});

	it('shows nothing and charges nothing when a model or the check fails', async () => {
		const a = await person(db, 'a@x.co', true);
		reply = async () => Promise.reject(new Error('down'));
		await expect(sendMessage(deps, a.id, lucien, 'hi')).rejects.toThrow('down');
		reply = async () => 'Hello.';
		verdict = async () => 'hmm';
		await expect(sendMessage(deps, a.id, lucien, 'hi')).rejects.toThrow(/verdict/);
		expect(await left(a.id)).toBe(3);
		expect(await db.$count(chatMessages)).toBe(0);
	});

	it('answers one message at a time', async () => {
		const a = await person(db, 'a@x.co', true);
		const both = await Promise.all([
			sendMessage(deps, a.id, lucien, 'one'),
			sendMessage(deps, a.id, lucien, 'two')
		]);
		expect(both.map((r) => r.kind).sort()).toEqual(['busy', 'reply']);
	});
});

describe('portraits', () => {
	it('asks for a clothed, invented adult, with the safe filter on', () => {
		for (const c of getCharacters().characters) {
			const { prompt, safe_mode } = portraitRequest(c, 1);
			expect(safe_mode).toBe(true);
			expect(prompt).toContain(`clearly an adult, ${c.age} years old`);
			expect(prompt).toContain('fully clothed');
			expect(prompt).not.toMatch(/nude|naked|lingerie|sheer|revealing/i);
		}
	});

	it('are there for every character a room puts on its screen', () => {
		const rooms = loadCatalog('sessions').entries.filter((e) => e.session.character);
		expect(rooms.length).toBeGreaterThan(0);
		for (const { session } of rooms) {
			expect(getCharacters().characters.map((c) => c.id)).toContain(session.character);
			expect(portraitFile({ id: session.character! })).not.toBeNull();
		}
	});

	it('keeps the clothes and the age when only the mood changes', () => {
		for (const look of LOOKS) {
			const { prompt, safe_mode } = moodRequest({ age: 32 }, look, new Uint8Array());
			expect(safe_mode).toBe(true);
			expect(prompt).toContain('Fully clothed');
			expect(prompt).toContain('clearly an adult, 32 years old');
		}
	});

	it('move without sound or undressing, and end where they began', () => {
		for (const motion of MOTIONS) {
			const r = movingRequest(motion, new Uint8Array([1]));
			expect(r.prompt).toContain('fully clothed');
			expect(r.end_image_url).toBe(r.image_url);
		}
		expect(CLIP_NAMES).toContain('talk');
		expect(CLIP_NAMES).toContain('warm-idle');
		expect(clipFile({ id: 'isolde' }, 'talk')).not.toBeNull();
		expect(clipFile({ id: 'nobody' }, 'talk')).toBeNull();
	});

	it('shows the realm for a character without one', () => {
		expect(portraitFile({ id: 'nobody' })).toBeNull();
	});
});

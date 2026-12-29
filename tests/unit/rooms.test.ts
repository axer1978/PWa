import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LEADS, LIGHTS, MATCH, REALM_IDS } from '../../src/lib/realms';
import { toContinue, tonight, type RoomCard } from '../../src/lib/rooms';
import type { Db } from '../../src/lib/server/db';
import { playbackProgress } from '../../src/lib/server/db/schema';
import { saveProgress } from '../../src/lib/server/play/progress';
import { roomCards } from '../../src/lib/server/rooms';
import { person } from '../helpers/people';
import { createTestDb } from '../helpers/test-db';

let db: Db;
let close: () => Promise<void>;
beforeAll(async () => ({ db, close } = await createTestDb()));
afterAll(() => close());

it('lists free rooms first, then by title, with each listener’s own status', async () => {
	const a = await person(db, 'a@example.com', true);
	const b = await person(db, 'b@example.com', true);
	await db
		.insert(playbackProgress)
		.values({ userId: a.id, sessionId: 'demo-free', nodeId: 'hub', state: {}, done: false });

	const rooms = await roomCards(db, a.id);
	const rest = rooms.slice(1).map((r) => r.title);
	expect(rest).toEqual([...rest].sort());
	expect(rooms[0]).toMatchObject({
		id: 'demo-free',
		free: true,
		realm: 'wood',
		scene: 'wood-1',
		host: null,
		status: 'started',
		choices: 1,
		endings: { found: [], total: 2 }
	});
	expect(rooms[0]!.tags.length).toBeGreaterThan(0);
	expect(rooms.slice(1).every((r) => r.status === 'locked')).toBe(true);

	expect((await roomCards(db, b.id))[0]).toMatchObject({ status: 'new', playedAt: null });
});

it('remembers every ending once, and keeps them when a room is played again', async () => {
	const c = await person(db, 'c@example.com', true);
	const free = async () => (await roomCards(db, c.id)).find((r) => r.id === 'demo-free')!;
	const save = (nodeId: string, done: boolean) =>
		saveProgress(db, c.id, 'demo-free', { nodeId, state: {}, done });

	const { getCatalog } = await import('../../src/lib/server/content/catalog');
	const ends = getCatalog()
		.byId.get('demo-free')!
		.session.nodes.filter((n) => n.type === 'end')
		.map((n) => n.id);
	expect(ends).toHaveLength(2);

	await save(ends[1]!, true);
	await save(ends[1]!, true);
	expect((await free()).endings.found).toEqual([ends[1]]);
	await save('hub', false);
	expect(await free()).toMatchObject({ status: 'started', endings: { found: [ends[1]] } });
	await save(ends[0]!, true);
	expect((await free()).endings).toEqual({ found: ends, total: 2 });
});

describe('featured rooms', () => {
	const room = (id: string, playedAt: string | null = null) =>
		({ id, playedAt, status: playedAt ? 'started' : 'new' }) as RoomCard;
	const day = (n: number) => new Date(Date.UTC(2026, 0, n, 23, 59));

	it('continues the room left most recently', () => {
		const rooms = [room('a', '2026-01-01'), room('b', '2026-01-03'), room('c', '2026-01-02')];
		expect(toContinue(rooms)?.id).toBe('b');
		expect(toContinue([room('a')])).toBeNull();
	});

	it('changes tonight’s room every day, goes through them all, and skips the one in progress', () => {
		const rooms = [room('c'), room('a'), room('b')];
		const week = [1, 2, 3].map((n) => tonight(rooms, day(n))!.id);
		expect(new Set(week).size).toBe(3);
		expect(tonight([...rooms].reverse(), day(1))!.id).toBe(week[0]);
		expect(tonight(rooms, day(1), week[0])!.id).not.toBe(week[0]);
		expect(tonight([room('a')], day(1), 'a')).toBeNull();
		expect(tonight([], day(1))).toBeNull();
	});
});

it('matches every pair of answers to a different realm', () => {
	const found = LIGHTS.flatMap((l) => LEADS.map((w) => MATCH[l.id][w.id]));
	expect(new Set(found)).toEqual(new Set(REALM_IDS));
});

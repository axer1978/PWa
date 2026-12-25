import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { compile } from '../../src/lib/engine/graph';
import { Session } from '../../src/lib/engine/schema';
import { MORE, MOVE_ON } from '../../src/lib/group';
import { groupPlans } from '../../src/lib/server/config/plan-view';
import { loadPlans, type PlansConfig } from '../../src/lib/server/config/plans';
import { loadCatalog } from '../../src/lib/server/content/catalog';
import type { Db } from '../../src/lib/server/db';
import { groupVotes, users } from '../../src/lib/server/db/schema';
import {
	canPlay,
	liveEntitlements,
	opensGroup,
	planSummary
} from '../../src/lib/server/entitlements';
import { buildGroup, showAt } from '../../src/lib/server/group/config';
import { castVote, groupState } from '../../src/lib/server/group/service';
import {
	MAX_REPEATS,
	positionAt,
	winner,
	type TimelineInput
} from '../../src/lib/server/group/timeline';
import { startCheckout } from '../../src/lib/server/payments/checkout';
import { createMockProvider } from '../../src/lib/server/payments/mock';
import { applyPaymentEvent } from '../../src/lib/server/payments/apply';
import { person } from '../helpers/people';
import { createTestDb } from '../helpers/test-db';

const graph = compile(
	Session.parse({
		id: 's',
		version: 1,
		title: 'S',
		access: 'paid',
		start: 'intro',
		nodes: [
			{ id: 'intro', type: 'play', clipId: 'c-intro', next: 'pick' },
			{
				id: 'pick',
				type: 'choice',
				clipId: 'c-pick',
				options: [
					{ label: 'Left', target: 'hold' },
					{ label: 'Right', target: 'wait' }
				]
			},
			{ id: 'hold', type: 'loop', clipId: 'c-hold', next: 'end' },
			{ id: 'wait', type: 'timer', clipId: 'c-wait', timeoutMs: 8000, defaultTarget: 'end' },
			{ id: 'end', type: 'end', clipId: 'c-end' }
		]
	})
);
const lengths = { 'c-intro': 4000, 'c-end': 3000 };
const at = (now: number, votes: Record<number, number[]> = {}, over: Partial<TimelineInput> = {}) =>
	positionAt({
		graph,
		lengths,
		voteMs: 10_000,
		showId: 'x',
		startsAt: 0,
		endsAt: 300_000,
		tallies: new Map(Object.entries(votes).map(([k, v]) => [Number(k), v])),
		now,
		...over
	});

describe('where a show is', () => {
	it('plays, then opens a vote that also offers more of the same', () => {
		expect(at(3999)).toMatchObject({
			nodeId: 'intro',
			step: { seq: 0, options: null, loop: false }
		});
		expect(at(4000)).toMatchObject({
			nodeId: 'pick',
			step: {
				seq: 1,
				startedAt: 4000,
				endsAt: 14_000,
				loop: true,
				options: ['Left', 'Right', MORE]
			}
		});
	});

	it('follows the majority, and nothing changes while the vote is open', () => {
		expect(at(13_999, { 1: [0, 9] }).nodeId).toBe('pick');
		expect(at(14_000, { 1: [0, 9] })).toMatchObject({ nodeId: 'wait', last: 'Right' });
		expect(at(14_000, { 1: [2, 1] })).toMatchObject({
			nodeId: 'hold',
			step: { options: [MORE, MOVE_ON] }
		});
		expect(at(22_000, { 1: [0, 9] }).nodeId).toBe('end');
		expect(at(25_000, { 1: [0, 9] })).toMatchObject({ step: null, nodeId: null });
	});

	it('takes the first way on when nobody votes', () => {
		expect(at(14_000)).toMatchObject({ nodeId: 'hold', last: null });
		expect(at(24_000).nodeId).toBe('end');
	});

	it('replays the last part for "more like this", but not for ever', () => {
		const more = { 1: [0, 0, 3], 3: [0, 0, 3], 5: [0, 0, 3] };
		expect(at(14_000, more)).toMatchObject({ nodeId: 'intro', last: MORE, step: { seq: 2 } });
		const third = at(4000 + MAX_REPEATS * 14_000, more);
		expect(third).toMatchObject({ nodeId: 'pick', step: { seq: 5, options: ['Left', 'Right'] } });
	});

	it('repeats a loop while the room wants more, up to the same limit', () => {
		const votes = { 1: [1], 2: [5, 1], 3: [5, 1], 4: [5, 1] };
		expect(at(24_000, votes)).toMatchObject({ nodeId: 'hold', step: { seq: 3 }, last: MORE });
		expect(at(34_000, votes)).toMatchObject({ nodeId: 'hold', step: { seq: 4, options: null } });
		expect(at(44_000, votes).nodeId).toBe('end');
	});

	it('stops when the next show is due', () => {
		expect(at(4500, {}, { endsAt: 5000 }).step).toMatchObject({ endsAt: 5000 });
		expect(at(5000, {}, { endsAt: 5000 }).step).toBeNull();
	});

	it('draws ties the same way every time', () => {
		expect(winner([], 'a')).toBeNull();
		expect(winner([0, 0], 'a')).toBeNull();
		expect(winner([1, 3, 2], 'a')).toBe(1);
		const draws = Array.from({ length: 40 }, (_, i) => winner([2, 2, 1], `seed${i}`));
		expect(new Set(draws)).toEqual(new Set([0, 1]));
		expect(winner([2, 2], 'seed1')).toBe(winner([2, 2], 'seed1'));
	});
});

describe('the room', () => {
	const catalog = loadCatalog('sessions');
	const lens = Object.fromEntries(
		catalog.entries.flatMap((e) => e.clipIds).map((id) => [id, 4000])
	);
	const config = { everyMinutes: 5, voteSeconds: 20, sessions: ['demo-pack', 'demo-sub'] };
	const group = buildGroup(config, lens, catalog);
	const storage = { signedUrl: ({ clipId, format }) => `/${clipId}.${format}` } as Parameters<
		typeof groupState
	>[0]['storage'];
	let db: Db;
	let close: () => Promise<void>;
	beforeAll(async () => ({ db, close } = await createTestDb()));
	afterAll(() => close());
	beforeEach(async () => void (await db.delete(users)));

	// 05:00 on some day: an even slot, so demo-pack is on.
	const start = Math.floor(Date.UTC(2026, 0, 1) / group.everyMs / 2) * 2 * group.everyMs;
	const state = (userId: string, now: number, have: string | null = null) =>
		groupState({ db, group, storage, ttlSeconds: 600 }, { userId, have, now });
	/** The first moment a vote is open. */
	async function voteOpen(userId: string) {
		for (let now = start; now < start + group.everyMs; now += 1000) {
			const s = await state(userId, now);
			if (s.step?.options) return { s, now };
		}
		throw new Error('no vote');
	}

	it('refuses sessions or clip lengths that are missing', () => {
		expect(() => buildGroup({ ...config, sessions: ['nope'] }, lens, catalog)).toThrow(/nope/);
		expect(() => buildGroup(config, {}, catalog)).toThrow(/group:lengths/);
	});

	it('goes through its shows on a fixed timetable', () => {
		const ids = [0, 1, 2].map((n) => showAt(group, start + 5, n).entry.id);
		expect(ids).toEqual(['demo-pack', 'demo-sub', 'demo-pack']);
		expect(showAt(group, start + group.everyMs - 1).info.startsAt).toBe(start);
	});

	it('counts one changeable vote each and shows real numbers', async () => {
		const [a, b] = [await person(db, 'a@x.co', true), await person(db, 'b@x.co', true)];
		const { s, now } = await voteOpen(a.id);
		const vote = (
			userId: string,
			option: number,
			when = now,
			step = s.step!.seq,
			show = s.show.id
		) => castVote(db, group, { userId, show, step, option }, when);

		expect(await vote(a.id, 0)).toBe(true);
		expect(await vote(b.id, 0)).toBe(true);
		expect(await vote(a.id, 1)).toBe(true);
		const seen = await state(b.id, now);
		expect(seen.votes.slice(0, 2)).toEqual([1, 1]);
		expect(seen).toMatchObject({ mine: 0, here: 2 });

		expect(await vote(a.id, 5)).toBe(false);
		expect(await vote(a.id, 0, now, s.step!.seq + 1)).toBe(false);
		expect(await vote(a.id, 0, now, s.step!.seq, '1')).toBe(false);
		expect(await vote(a.id, 0, s.step!.endsAt - 500)).toBe(false);
		expect((await state(b.id, now)).votes.slice(0, 2)).toEqual([1, 1]);

		// Everyone else has left ten seconds later, and old votes go within a day.
		expect((await state(b.id, now + 10_500)).here).toBe(1);
		const later = now + 2 * 86_400_000;
		const shift = Math.floor(later / group.everyMs) * group.everyMs - start;
		await castVote(
			db,
			group,
			{ userId: a.id, show: String((start + shift) / 60_000), step: s.step!.seq, option: 0 },
			now + shift
		);
		expect(await db.$count(groupVotes)).toBe(1);
	});

	it('gives links only for what is on and what can follow, and only once', async () => {
		const a = await person(db, 'a@x.co', true);
		const s = await state(a.id, start);
		const entry = showAt(group, start).entry;
		const given = Object.keys(s.clips!.clips);
		expect(given).toContain(s.step!.clipId);
		expect(given.length).toBeLessThan(entry.clipIds.length);
		expect((await state(a.id, start, `${s.show.id}:${s.step!.seq}`)).clips).toBeNull();
	});

	it('a pass opens the group rooms for its hours, never a session, and can be bought again', async () => {
		const plans: PlansConfig = {
			currency: 'EUR',
			plans: [
				{ id: 'p', kind: 'pass', name: 'Pass', priceMinor: 299, hours: 24, description: '' },
				{
					id: 'm',
					kind: 'subscription',
					name: 'M',
					priceMinor: 999,
					interval: 'month',
					description: ''
				}
			]
		};
		const provider = createMockProvider({ origin: 'https://app.test', appSecret: 's'.repeat(32) });
		const user = await person(db, 'a@x.co', true);
		const t0 = new Date('2026-01-01T12:00:00Z');
		const hours = (n: number) => new Date(t0.getTime() + n * 3_600_000);
		const buy = (now: Date) =>
			startCheckout(db, user, 'p', { provider, plans, origin: 'https://app.test', now });
		const r = await buy(t0);
		if (!r.ok) throw new Error(r.reason);
		const sale = {
			provider: provider.id,
			providerEventId: 'e1',
			providerRef: 'sale1',
			type: 'pack_purchased' as const,
			checkoutId: r.checkoutId,
			planId: 'p',
			occurredAt: t0,
			periodEnd: null,
			amountMinor: 299,
			currency: 'EUR',
			raw: {}
		};
		expect(await applyPaymentEvent(db, sale, { plans, now: t0 })).toBe('applied');

		const open = async (now: Date) => opensGroup(await liveEntitlements(db, user.id, now));
		expect(await open(hours(23))).toBe(true);
		expect(await open(hours(25))).toBe(false);
		expect(await canPlay(db, user.id, { id: 'demo-sub', access: 'paid' }, hours(1))).toBe(false);
		expect((await planSummary(db, user.id, hours(1))).passes).toEqual([
			{ planId: 'p', until: hours(24) }
		]);
		expect(await buy(hours(1))).toEqual({ ok: false, reason: 'already_owned' });
		expect((await buy(hours(25))).ok).toBe(true);

		const refund = { ...sale, providerEventId: 'e2', type: 'refunded' as const };
		expect(await applyPaymentEvent(db, refund, { plans, now: hours(2) })).toBe('applied');
		expect(await open(hours(2))).toBe(false);
	});
});

it('a pass is the cheapest way in', () => {
	const plans = loadPlans('config/plans.json');
	expect(groupPlans(plans)[0]).toMatchObject({ id: 'group-pass', per: 'for 24 hours' });
	const cheapest = [...plans.plans].sort((a, b) => a.priceMinor - b.priceMinor)[0];
	expect(cheapest!.kind).toBe('pass');
});

import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { deleteAccount, exportAccount } from '../../src/lib/server/account';
import { plansFor } from '../../src/lib/server/config/plan-view';
import type { PlansConfig } from '../../src/lib/server/config/plans';
import type { Db } from '../../src/lib/server/db';
import { entitlements, paymentEvents, users } from '../../src/lib/server/db/schema';
import { canPlay } from '../../src/lib/server/entitlements';
import { checkoutState, startCheckout } from '../../src/lib/server/payments/checkout';
import {
	createMockProvider,
	mockSaleRef,
	type MockPostback
} from '../../src/lib/server/payments/mock';
import { addInterval, endOfUtcDay } from '../../src/lib/server/payments/period';
import { processPostback } from '../../src/lib/server/payments/postback';
import { createVerotelProvider, flexpaySignature } from '../../src/lib/server/payments/verotel';
import type { PaymentProvider } from '../../src/lib/server/payments/types';
import { person } from '../helpers/people';
import { createTestDb } from '../helpers/test-db';

const ORIGIN = 'https://app.test';
const plans: PlansConfig = {
	currency: 'EUR',
	plans: [
		{
			id: 'monthly',
			kind: 'subscription',
			name: 'M',
			priceMinor: 999,
			interval: 'month',
			description: ''
		},
		{ id: 'pack', kind: 'pack', name: 'P', priceMinor: 499, sessions: ['one'], description: '' }
	]
};
const mock = createMockProvider({ origin: ORIGIN, appSecret: 's'.repeat(32) });
const one = { id: 'one', access: 'paid' as const };
const two = { id: 'two', access: 'paid' as const };
const now = new Date();

let db: Db;
let close: () => Promise<void>;
beforeAll(async () => ({ db, close } = await createTestDb()));
afterAll(() => close());
beforeEach(async () => {
	await db.delete(paymentEvents);
	await db.delete(users);
	for (const level of ['info', 'warn', 'error'] as const) {
		vi.spyOn(console, level).mockImplementation(() => {});
	}
});

async function buy(planId: 'monthly' | 'pack', provider: PaymentProvider = mock) {
	const user = await person(db, 'a@example.com', true);
	const r = await startCheckout(db, user, planId, { provider, plans, origin: ORIGIN });
	if (!r.ok) throw new Error(r.reason);
	return { user, checkoutId: r.checkoutId, hostedUrl: r.hostedUrl };
}
const send = async (checkoutId: string, pb: Partial<MockPostback> & Pick<MockPostback, 'type'>) =>
	processPostback(
		db,
		mock,
		mock.postbackRequest({
			providerEventId: `${pb.type}:${checkoutId}`,
			providerRef: mockSaleRef(checkoutId),
			occurredAt: now,
			...pb
		}),
		{ plans }
	);

describe('buying', () => {
	it('gives access only once the signed postback arrives', async () => {
		const { user, checkoutId } = await buy('monthly');
		expect(await canPlay(db, user.id, one)).toBe(false);
		expect((await checkoutState(db, user.id, checkoutId)).state).toBe('pending');

		expect((await send(checkoutId, { type: 'subscription_started', checkoutId })).status).toBe(200);
		expect(await canPlay(db, user.id, one)).toBe(true);
		expect((await checkoutState(db, user.id, checkoutId)).state).toBe('active');
		// Somebody else can't look the checkout up.
		const other = await person(db, 'b@example.com', true);
		expect((await checkoutState(db, other.id, checkoutId)).state).toBe('not_found');
	});

	it('a pack unlocks its own sessions and nothing else', async () => {
		const { user, checkoutId } = await buy('pack');
		await send(checkoutId, { type: 'pack_purchased', checkoutId });
		expect(await canPlay(db, user.id, one)).toBe(true);
		expect(await canPlay(db, user.id, two)).toBe(false);
	});

	it('refuses forged postbacks and stores nothing', async () => {
		const { user, checkoutId } = await buy('monthly');
		const real = mock.postbackRequest({
			type: 'subscription_started',
			providerEventId: 'e1',
			providerRef: mockSaleRef(checkoutId),
			checkoutId,
			occurredAt: now
		});
		const forged = new URL(real.url);
		forged.searchParams.set('event', 'pack_purchased');
		expect((await processPostback(db, mock, new Request(forged), { plans })).status).toBe(403);
		expect(await db.$count(paymentEvents)).toBe(0);
		expect(await canPlay(db, user.id, one)).toBe(false);
	});

	it('refuses sales that match no checkout of ours', async () => {
		const id = '00000000-0000-4000-8000-000000000001';
		expect((await send(id, { type: 'subscription_started', checkoutId: id })).status).toBe(200);
		expect(await db.$count(entitlements)).toBe(0);
	});

	it('is refused before the age check, and for something already owned', async () => {
		const ctx = { provider: mock, plans, origin: ORIGIN };
		const minorUnknown = await person(db, 'c@example.com');
		expect(await startCheckout(db, minorUnknown, 'monthly', ctx)).toEqual({
			ok: false,
			reason: 'not_verified'
		});
		const { user, checkoutId } = await buy('monthly');
		await send(checkoutId, { type: 'subscription_started', checkoutId });
		expect(await startCheckout(db, user, 'monthly', ctx)).toEqual({
			ok: false,
			reason: 'already_subscribed'
		});
	});
});

describe('after buying', () => {
	const row = async () => (await db.select().from(entitlements))[0]!;

	it('the same event delivered twice changes nothing', async () => {
		const { checkoutId } = await buy('monthly');
		await send(checkoutId, { type: 'subscription_started', checkoutId });
		await send(checkoutId, { type: 'renewed' });
		const { currentPeriodEnd } = await row();
		await send(checkoutId, { type: 'renewed' });
		expect((await row()).currentPeriodEnd).toEqual(currentPeriodEnd);
	});

	it('cancelling keeps access until the paid period ends', async () => {
		const { user, checkoutId } = await buy('monthly');
		await send(checkoutId, { type: 'subscription_started', checkoutId });
		await send(checkoutId, { type: 'cancelled' });
		expect(await canPlay(db, user.id, one)).toBe(true);
		const end = (await row()).currentPeriodEnd!;
		expect(await canPlay(db, user.id, one, new Date(end.getTime() + 1))).toBe(false);
	});

	it.each(['refunded', 'chargeback'] as const)('%s ends access for good', async (type) => {
		const { user, checkoutId } = await buy('monthly');
		await send(checkoutId, { type: 'subscription_started', checkoutId });
		await send(checkoutId, { type });
		await send(checkoutId, { type: 'renewed' });
		expect(await canPlay(db, user.id, one)).toBe(false);
		expect((await checkoutState(db, user.id, checkoutId)).state).toBe('ended');
	});

	it('a refund that arrives before its sale still counts', async () => {
		const { user, checkoutId } = await buy('monthly');
		await send(checkoutId, { type: 'refunded' });
		await send(checkoutId, { type: 'subscription_started', checkoutId });
		expect(await canPlay(db, user.id, one)).toBe(false);
	});
});

describe('Verotel', () => {
	const KEY = 'signature-key';
	const verotel = createVerotelProvider({
		shopId: '12345',
		signatureKey: KEY,
		baseUrl: 'https://secure.verotel.com'
	});
	function postback(params: Record<string, string>, key = KEY) {
		const all = { shopID: '12345', ...params };
		const q = new URLSearchParams({ ...all, signature: flexpaySignature(key, all) });
		return processPostback(db, verotel, new Request(`${ORIGIN}/pay/postback/verotel?${q}`), {
			plans
		});
	}

	it('signs the order and grants from a genuine postback, answering exactly "OK"', async () => {
		const { user, checkoutId, hostedUrl } = await buy('monthly', verotel);
		const order = new URL(hostedUrl).searchParams;
		expect(order.get('priceAmount')).toBe('9.99');
		expect(order.get('referenceID')).toBe(checkoutId);
		const { signature, email, ...signed } = Object.fromEntries(order);
		expect(email).toBe('a@example.com');
		expect(signature).toBe(flexpaySignature(KEY, signed as Record<string, string>));

		const sale = {
			type: 'subscription',
			event: 'initial',
			saleID: '777',
			referenceID: checkoutId,
			priceAmount: '9.99',
			priceCurrency: 'EUR',
			nextChargeOn: '2099-01-31',
			truncatedPAN: '4111xxxxxxxx1111'
		};
		expect((await postback(sale, 'wrong-key')).status).toBe(403);
		expect(await canPlay(db, user.id, one)).toBe(false);

		const res = await postback(sale);
		expect([res.status, await res.text()]).toEqual([200, 'OK']);
		expect(await canPlay(db, user.id, one)).toBe(true);
		const [event] = await db.select().from(paymentEvents);
		expect(JSON.stringify(event!.raw)).not.toContain('4111');
		expect(event!.amountMinor).toBe(999);
	});
});

describe('billing dates', () => {
	it('clamp to the end of the month and never shift with time zones', () => {
		expect(addInterval(new Date('2027-01-31T10:00:00Z'), 'month').toISOString()).toBe(
			'2027-02-28T10:00:00.000Z'
		);
		expect(addInterval(new Date('2028-02-29T00:00:00Z'), 'year').toISOString()).toBe(
			'2029-02-28T00:00:00.000Z'
		);
		expect(endOfUtcDay('2026-11-24')?.toISOString()).toBe('2026-11-25T00:00:00.000Z');
		expect(endOfUtcDay('2026-02-30')).toBeNull();
	});
});

describe('account', () => {
	it('can’t be deleted while it would still be charged; afterwards only payment records stay', async () => {
		const { user, checkoutId } = await buy('monthly');
		await send(checkoutId, { type: 'subscription_started', checkoutId });
		expect(await deleteAccount(db, user.id)).toBe('subscription_active');
		await send(checkoutId, { type: 'cancelled' });

		const copy = await exportAccount(db, user.id, Buffer.alloc(32));
		expect(copy!.account.email).toBe('a@example.com');
		expect(copy!.paymentEvents).toHaveLength(2);

		expect(await deleteAccount(db, user.id)).toBe('deleted');
		expect(await db.select().from(users).where(eq(users.id, user.id))).toEqual([]);
		const kept = await db.select().from(paymentEvents);
		expect(kept).toHaveLength(2);
		expect(kept.every((e) => e.userId === null)).toBe(true);
		expect(JSON.stringify(kept)).not.toContain('a@example.com');
	});
});

it('the paywall offers only plans that unlock the session', () => {
	expect(plansFor('one', plans).map((p) => p.id)).toEqual(['monthly', 'pack']);
	expect(plansFor('two', plans).map((p) => p.id)).toEqual(['monthly']);
});

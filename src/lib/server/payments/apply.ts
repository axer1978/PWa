import { and, asc, eq, isNull, ne, sql } from 'drizzle-orm';
import { getPlans, type Plan, type PlansConfig } from '../config/plans';
import { sha256Hex } from '../crypto';
import type { Db } from '../db';
import {
	checkouts,
	entitlements,
	paymentEvents,
	type Checkout,
	type Entitlement,
	type EntitlementStatus
} from '../db/schema';
import { addInterval, laterOf } from './period';
import type { PaymentEvent, PaymentEventType } from './types';

// The write side of entitlements: the ONLY code that creates or changes them,
// always from a verified payment event, always in one transaction.
//
// Idempotency: payment_events is unique on (provider, provider_event_id); a
// re-delivered event inserts nothing and changes nothing.
//
// Ordering: processors retry failed postbacks, so a later event (cancel,
// chargeback) can arrive before the sale it belongs to. Such events are stored
// ("deferred") and replayed, in arrival order, as soon as the sale is known.
// Access is only ever granted from a sale tied to one of our own checkouts.

export type ApplyOutcome =
	/** Stored, and the entitlement was created or updated. */
	| 'applied'
	/** Seen before: nothing stored, nothing changed. */
	| 'duplicate'
	/** Stored; waits for the sale it belongs to. */
	| 'deferred'
	/** Stored for the audit trail, but not applicable (unknown checkout, wrong kind, final state). */
	| 'ignored';

export interface ApplyOptions {
	/** Defaults to config/plans.json. */
	plans?: PlansConfig;
	now?: Date;
}

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
type EntitlementState = Pick<Entitlement, 'kind' | 'status' | 'currentPeriodEnd'>;
type Next = { status: EntitlementStatus; currentPeriodEnd: Date | null };

const SALE_EVENTS: ReadonlySet<PaymentEventType> = new Set([
	'subscription_started',
	'pack_purchased'
]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Pure state machine for one entitlement. Returns the new state, or null when
 * the event doesn't apply to it. Rules:
 * - revoked (refund/chargeback) is final; nothing brings it back.
 * - non-final events never shorten a paid period (they take the later end).
 * - only `reactivated` undoes a cancellation: a renewal that arrives after a
 *   cancel is a delayed retry of an earlier charge, not a change of mind.
 */
export function transition(
	current: EntitlementState,
	event: Pick<PaymentEvent, 'type' | 'periodEnd' | 'occurredAt'>,
	interval?: 'month' | 'year'
): Next | null {
	if (current.status === 'revoked') return null;
	const end = current.currentPeriodEnd;
	const subscription = current.kind === 'subscription';

	switch (event.type) {
		case 'refunded':
		case 'chargeback':
			return { status: 'revoked', currentPeriodEnd: end };
		case 'pack_purchased':
			return subscription ? null : { status: current.status, currentPeriodEnd: end };
		case 'subscription_started':
			if (!subscription) return null;
			return { status: current.status, currentPeriodEnd: laterOf(end, event.periodEnd) };
		case 'renewed': {
			if (!subscription) return null;
			const from = laterOf(end, event.occurredAt)!;
			const renewedTo = event.periodEnd ?? (interval ? addInterval(from, interval) : null);
			return {
				status: current.status === 'cancelled' ? 'cancelled' : 'active',
				currentPeriodEnd: laterOf(end, renewedTo)
			};
		}
		case 'cancelled':
			if (!subscription || current.status === 'expired') return null;
			return { status: 'cancelled', currentPeriodEnd: laterOf(end, event.periodEnd) };
		case 'reactivated':
			if (!subscription || current.status === 'expired') return null;
			return { status: 'active', currentPeriodEnd: laterOf(end, event.periodEnd) };
		case 'expired':
			if (!subscription) return null;
			return { status: 'expired', currentPeriodEnd: end };
	}
}

/** Serialises everything that happens to one sale (Postgres advisory lock, released at commit). */
function lockKey(provider: string, providerRef: string): string {
	const hex = sha256Hex(`payments:${provider}:${providerRef}`).slice(0, 16);
	return BigInt.asIntN(64, BigInt(`0x${hex}`)).toString();
}

function log(level: 'info' | 'warn' | 'error', event: PaymentEvent, message: string) {
	// Processor references only: never emails or other personal data.
	console[level](
		`[payments] ${event.provider} ${event.type} for sale ${event.providerRef} (${event.providerEventId}): ${message}`
	);
}

export async function applyPaymentEvent(
	db: Db,
	event: PaymentEvent,
	opts: ApplyOptions = {}
): Promise<ApplyOutcome> {
	const plans = opts.plans ?? getPlans();
	const now = opts.now ?? new Date();
	const planById = (id: string): Plan | undefined => plans.plans.find((p) => p.id === id);

	return db.transaction(async (tx) => {
		await tx.execute(
			sql`select pg_advisory_xact_lock(${lockKey(event.provider, event.providerRef)}::bigint)`
		);

		const checkoutId = event.checkoutId && UUID.test(event.checkoutId) ? event.checkoutId : null;
		const [checkout] = checkoutId
			? await tx
					.select()
					.from(checkouts)
					.where(and(eq(checkouts.id, checkoutId), eq(checkouts.provider, event.provider)))
			: [];
		const [existing] = await tx
			.select()
			.from(entitlements)
			.where(
				and(
					eq(entitlements.provider, event.provider),
					eq(entitlements.providerRef, event.providerRef)
				)
			);

		const [stored] = await tx
			.insert(paymentEvents)
			.values({
				provider: event.provider,
				providerEventId: event.providerEventId,
				type: event.type,
				userId: existing?.userId ?? checkout?.userId ?? null,
				checkoutId: checkout?.id ?? null,
				planId: existing?.planId ?? checkout?.planId ?? event.planId,
				providerRef: event.providerRef,
				amountMinor: event.amountMinor,
				currency: event.currency,
				occurredAt: event.occurredAt,
				raw: event.raw
			})
			.onConflictDoNothing({ target: [paymentEvents.provider, paymentEvents.providerEventId] })
			.returning({ id: paymentEvents.id });
		if (!stored) return 'duplicate';

		if (!existing) {
			if (!SALE_EVENTS.has(event.type)) {
				log('info', event, 'no sale known yet; stored until it arrives');
				return 'deferred';
			}
			const created = await grant(tx, event, checkout, planById, now);
			if (!created) return 'ignored';
			await replayDeferred(tx, created, stored.id, planById, now);
			return 'applied';
		}

		if (checkout && checkout.userId !== existing.userId) {
			log('error', event, 'checkout and sale belong to different users; not applied');
			return 'ignored';
		}
		if (checkout && SALE_EVENTS.has(event.type)) await completeCheckout(tx, checkout.id, now);

		const plan = planById(existing.planId);
		const next = transition(
			existing,
			event,
			plan?.kind === 'subscription' ? plan.interval : undefined
		);
		if (!next) {
			log('info', event, `not applicable to a ${existing.status} ${existing.kind}`);
			return 'ignored';
		}
		await tx
			.update(entitlements)
			.set({ ...next, updatedAt: now })
			.where(eq(entitlements.id, existing.id));
		return 'applied';
	});
}

async function completeCheckout(tx: Tx, checkoutId: string, now: Date) {
	await tx
		.update(checkouts)
		.set({ completedAt: now })
		.where(and(eq(checkouts.id, checkoutId), isNull(checkouts.completedAt)));
}

/** Creates the entitlement for a sale, if it can be tied to our checkout and plan. */
async function grant(
	tx: Tx,
	event: PaymentEvent,
	checkout: Checkout | undefined,
	planById: (id: string) => Plan | undefined,
	now: Date
): Promise<Entitlement | null> {
	if (!checkout) {
		log('warn', event, 'no matching checkout; access not granted');
		return null;
	}
	// The plan comes from our own checkout row, never from the postback.
	const plan = planById(checkout.planId);
	if (!plan) {
		log('error', event, `plan ${checkout.planId} is no longer configured; grant it manually`);
		return null;
	}
	const expected = plan.kind === 'subscription' ? 'subscription_started' : 'pack_purchased';
	if (event.type !== expected) {
		log('error', event, `checkout is for a ${plan.kind}; not applied`);
		return null;
	}

	const [row] = await tx
		.insert(entitlements)
		.values({
			userId: checkout.userId,
			kind: plan.kind,
			planId: plan.id,
			provider: event.provider,
			providerRef: event.providerRef,
			status: 'active',
			...(plan.kind === 'subscription'
				? {
						currentPeriodEnd: event.periodEnd ?? addInterval(event.occurredAt, plan.interval),
						sessionIds: null
					}
				: plan.kind === 'pass'
					? {
							currentPeriodEnd: new Date(event.occurredAt.getTime() + plan.hours * 3_600_000),
							sessionIds: null
						}
					: // Snapshot: later edits to the plans file never take away what was paid for.
						{ currentPeriodEnd: null, sessionIds: [...plan.sessions] })
		})
		.returning();
	await completeCheckout(tx, checkout.id, now);
	// Earlier events for this sale arrived before we knew whose it was.
	await tx
		.update(paymentEvents)
		.set({ userId: checkout.userId })
		.where(
			and(
				eq(paymentEvents.provider, event.provider),
				eq(paymentEvents.providerRef, event.providerRef),
				isNull(paymentEvents.userId)
			)
		);
	return row!;
}

/** Applies events that arrived before their sale, in the order they arrived. */
async function replayDeferred(
	tx: Tx,
	entitlement: Entitlement,
	saleEventId: string,
	planById: (id: string) => Plan | undefined,
	now: Date
) {
	const earlier = await tx
		.select()
		.from(paymentEvents)
		.where(
			and(
				eq(paymentEvents.provider, entitlement.provider),
				eq(paymentEvents.providerRef, entitlement.providerRef),
				ne(paymentEvents.id, saleEventId)
			)
		)
		.orderBy(asc(paymentEvents.receivedAt), asc(paymentEvents.occurredAt));
	if (!earlier.length) return;

	const plan = planById(entitlement.planId);
	const interval = plan?.kind === 'subscription' ? plan.interval : undefined;
	let state: EntitlementState = entitlement;
	for (const e of earlier) {
		if (SALE_EVENTS.has(e.type)) continue;
		// payment_events keeps no period end: a replayed renewal extends by the plan
		// interval, and every other event keeps the period the sale started with.
		const replayed = { type: e.type, periodEnd: null, occurredAt: e.occurredAt };
		const next = transition(state, replayed, interval);
		if (next) state = { ...state, ...next };
	}
	await tx
		.update(entitlements)
		.set({ status: state.status, currentPeriodEnd: state.currentPeriodEnd, updatedAt: now })
		.where(eq(entitlements.id, entitlement.id));
}

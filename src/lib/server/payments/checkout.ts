import { and, eq } from 'drizzle-orm';
import type { Plan, PlansConfig } from '../config/plans';
import type { Db } from '../db';
import { checkouts, entitlements, paymentEvents } from '../db/schema';
import { liveEntitlements, opensGroup } from '../entitlements';
import type { PaymentProvider } from './types';

// Starting a purchase: a checkouts row (its id is the reference the processor
// echoes back in every postback), then the processor's hosted page. We never
// collect card details ourselves.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface CheckoutContext {
	provider: PaymentProvider;
	plans: PlansConfig;
	/** Public origin, for the absolute return URLs the processor redirects to. */
	origin: string;
	now?: Date;
}

export type StartCheckoutResult =
	| { ok: true; checkoutId: string; hostedUrl: string }
	| { ok: false; reason: 'not_verified' | 'unknown_plan' | 'already_subscribed' | 'already_owned' };

export function findPlan(plans: PlansConfig, planId: string): Plan | undefined {
	return plans.plans.find((p) => p.id === planId);
}

/** Where the processor sends the browser back to, with or without a decline flag. */
export function returnUrls(origin: string, checkoutId: string) {
	const url = new URL('/pay/return', origin);
	url.searchParams.set('checkout', checkoutId);
	const returnUrl = url.href;
	url.searchParams.set('status', 'declined');
	return { returnUrl, declineUrl: url.href };
}

export async function startCheckout(
	db: Db,
	user: { id: string; email: string | null; avVerified: boolean },
	planId: string,
	ctx: CheckoutContext
): Promise<StartCheckoutResult> {
	// The gate already requires age verification on /checkout; checked again
	// here because buying must never depend on a route rule alone.
	if (!user.avVerified) return { ok: false, reason: 'not_verified' };
	const plan = findPlan(ctx.plans, planId);
	if (!plan) return { ok: false, reason: 'unknown_plan' };

	const live = await liveEntitlements(db, user.id, ctx.now);
	if (plan.kind === 'subscription' && live.some((e) => e.kind === 'subscription')) {
		return { ok: false, reason: 'already_subscribed' };
	}
	if (plan.kind === 'pass' && opensGroup(live)) return { ok: false, reason: 'already_owned' };
	if (plan.kind === 'pack') {
		const owned = new Set(live.flatMap((e) => (e.kind === 'pack' ? (e.sessionIds ?? []) : [])));
		const samePlan = live.some((e) => e.kind === 'pack' && e.planId === plan.id);
		if (samePlan || plan.sessions.every((s) => owned.has(s))) {
			return { ok: false, reason: 'already_owned' };
		}
	}

	const [checkout] = await db
		.insert(checkouts)
		.values({ userId: user.id, planId: plan.id, provider: ctx.provider.id })
		.returning({ id: checkouts.id });
	const { returnUrl, declineUrl } = returnUrls(ctx.origin, checkout!.id);
	const { hostedUrl } = await ctx.provider.createCheckout({
		checkoutId: checkout!.id,
		user: { id: user.id, email: user.email },
		plan,
		currency: ctx.plans.currency,
		returnUrl,
		cancelUrl: declineUrl
	});
	return { ok: true, checkoutId: checkout!.id, hostedUrl };
}

export type CheckoutState =
	/** No such checkout for this user. */
	| { state: 'not_found' }
	/** Waiting for the processor's postback. */
	| { state: 'pending'; planId: string }
	/** Paid, and the access it bought is live now. */
	| { state: 'active'; planId: string }
	/** Paid, but since refunded, reversed or ended. */
	| { state: 'ended'; planId: string };

/** What a returning buyer's checkout led to. Only ever looks at the user's own checkouts. */
export async function checkoutState(
	db: Db,
	userId: string,
	checkoutId: string | null,
	now: Date = new Date()
): Promise<CheckoutState> {
	if (!checkoutId || !UUID.test(checkoutId)) return { state: 'not_found' };
	const [checkout] = await db
		.select()
		.from(checkouts)
		.where(and(eq(checkouts.id, checkoutId), eq(checkouts.userId, userId)));
	if (!checkout) return { state: 'not_found' };
	if (!checkout.completedAt) return { state: 'pending', planId: checkout.planId };

	// The sale(s) this checkout started, by the processor's reference.
	const sales = await db
		.selectDistinct({ ref: paymentEvents.providerRef })
		.from(paymentEvents)
		.where(
			and(eq(paymentEvents.checkoutId, checkout.id), eq(paymentEvents.provider, checkout.provider))
		);
	const refs = sales.map((s) => s.ref);
	const live = refs.length
		? (await liveEntitlements(db, userId, now)).filter(
				(e) => e.provider === checkout.provider && refs.includes(e.providerRef)
			)
		: [];
	return { state: live.length ? 'active' : 'ended', planId: checkout.planId };
}

/** The entitlement row behind a sale, for the simulated processor's console. */
export async function entitlementForSale(db: Db, provider: string, providerRef: string) {
	const [row] = await db
		.select()
		.from(entitlements)
		.where(and(eq(entitlements.provider, provider), eq(entitlements.providerRef, providerRef)));
	return row ?? null;
}

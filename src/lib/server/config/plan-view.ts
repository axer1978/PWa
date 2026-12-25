import { formatPrice, type Plan, type PlansConfig } from './plans';

/** What pages show about a plan. Session ids are content, so they're never included. */
export interface PlanView {
	id: string;
	name: string;
	description: string;
	price: string;
	per: string;
}

export function planView(plan: Plan, currency: string): PlanView {
	return {
		id: plan.id,
		name: plan.name,
		description: plan.description,
		price: formatPrice(plan.priceMinor, currency),
		per:
			plan.kind === 'subscription'
				? plan.interval === 'month'
					? 'per month'
					: 'per year'
				: plan.kind === 'pass'
					? `for ${plan.hours} hours`
					: 'once'
	};
}

/** The plans that unlock a paid session: every subscription, and packs that list it. */
export function plansFor(sessionId: string, { currency, plans }: PlansConfig): PlanView[] {
	return plans
		.filter(
			(p) => p.kind === 'subscription' || (p.kind === 'pack' && p.sessions.includes(sessionId))
		)
		.map((p) => planView(p, currency));
}

/** The plans that open the group rooms, the cheapest first. */
export function groupPlans({ currency, plans }: PlansConfig): PlanView[] {
	return plans
		.filter((p) => p.kind !== 'pack')
		.sort((a, b) => a.priceMinor - b.priceMinor)
		.map((p) => planView(p, currency));
}

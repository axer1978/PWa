import { error, fail, redirect } from '@sveltejs/kit';
import { planView } from '$lib/server/config/plan-view';
import { getPlans } from '$lib/server/config/plans';
import { getDb } from '$lib/server/db';
import { getEnv } from '$lib/server/env';
import { describeError } from '$lib/server/log';
import { getPaymentProvider } from '$lib/server/payments';
import { findPlan, startCheckout } from '$lib/server/payments/checkout';
import { checkoutStarts } from '$lib/server/payments/limits';
import type { Actions, PageServerLoad } from './$types';

// Signed in and age-verified (default-deny gate). The last page of ours before
// the processor's hosted payment page; the paywall posts straight to the action.

export const load: PageServerLoad = ({ url }) => {
	const plans = getPlans();
	const plan = findPlan(plans, url.searchParams.get('plan') ?? '');
	if (!plan) redirect(303, '/pricing');
	return {
		plan: planView(plan, plans.currency),
		renews: plan.kind === 'subscription',
		group: plan.kind === 'pass'
	};
};

export const actions: Actions = {
	default: async ({ locals, request }) => {
		const user = locals.user!;
		const form = await request.formData();
		const planId = String(form.get('plan') ?? '');
		if (!checkoutStarts.hit(user.id)) return fail(429, { problem: 'rate_limited' as const });

		let started: Awaited<ReturnType<typeof startCheckout>>;
		try {
			started = await startCheckout(getDb(), user, planId, {
				provider: getPaymentProvider(),
				plans: getPlans(),
				origin: getEnv().ORIGIN
			});
		} catch (e) {
			console.error(`[payments] starting a checkout failed: ${describeError(e)}`);
			return fail(502, { problem: 'provider_error' as const });
		}
		if (started.ok) redirect(303, started.hostedUrl);
		if (started.reason === 'unknown_plan') error(400, 'Unknown plan');
		if (started.reason === 'not_verified') redirect(303, '/verify-age');
		return fail(409, { problem: started.reason });
	}
};

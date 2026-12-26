import { accessCode, codeKey } from '$lib/server/auth/visitor';
import { getEnv } from '$lib/server/env';
import { getPlans } from '$lib/server/config/plans';
import { getDb } from '$lib/server/db';
import { checkoutState, findPlan } from '$lib/server/payments/checkout';
import type { PageServerLoad } from './$types';

// Where the processor sends the browser back. Nothing in this URL is believed:
// access comes only from the signed postback, so the page reports what our own
// records say and polls until the postback has arrived.
export const load: PageServerLoad = async ({ locals, url, depends }) => {
	depends('app:checkout');
	const result = await checkoutState(getDb(), locals.user!.id, url.searchParams.get('checkout'));
	const plan = 'planId' in result ? findPlan(getPlans(), result.planId) : undefined;
	return {
		state: result.state,
		code:
			result.state === 'active'
				? await accessCode(getDb(), codeKey(getEnv()), locals.user!.id)
				: null,
		declined: result.state === 'pending' && url.searchParams.get('status') === 'declined',
		planId: plan?.id ?? null,
		planName: plan?.name ?? null,
		group: plan?.kind === 'pass'
	};
};

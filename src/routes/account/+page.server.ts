import { accessCode, codeKey } from '$lib/server/auth/visitor';
import { getEnv } from '$lib/server/env';
import { getPlans } from '$lib/server/config/plans';
import { getDb } from '$lib/server/db';
import { planSummary } from '$lib/server/entitlements';
import { getPaymentProvider } from '$lib/server/payments';
import { findPlan } from '$lib/server/payments/checkout';
import type { PageServerLoad } from './$types';

// SFW: needs sign-in but not age verification, so anyone can always reach their
// account and its one-click cancel link. Plan names only, never session titles.
export const load: PageServerLoad = async ({ locals }) => {
	// The gate guarantees a user here.
	const user = locals.user!;
	const { subscription, packs, passes } = await planSummary(getDb(), user.id);
	const provider = getPaymentProvider();
	const name = (id: string) => findPlan(getPlans(), id)?.name ?? id;
	return {
		email: user.email,
		code: await accessCode(getDb(), codeKey(getEnv()), user.id),
		avVerified: user.avVerified,
		subscription: subscription && {
			name: name(subscription.planId),
			cancelled: subscription.status === 'cancelled',
			periodEnd: subscription.currentPeriodEnd,
			// Null when another provider (or the admin CLI) made the sale.
			cancelUrl:
				subscription.status === 'active' && subscription.provider === provider.id
					? provider.cancelUrl({ providerRef: subscription.providerRef })
					: null
		},
		packs: packs.map((p) => name(p.planId)),
		passes: passes.map((p) => ({ name: name(p.planId), until: p.until }))
	};
};

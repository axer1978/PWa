import { planView } from '$lib/server/config/plan-view';
import { formatPrice, getPlans } from '$lib/server/config/plans';
import type { PageServerLoad } from './$types';

// Only plan names, prices and descriptions: no session titles or content, as this page is pre-gate.
export const load: PageServerLoad = () => {
	const { currency, plans } = getPlans();
	return {
		plans: plans.map((p) => planView(p, currency)),
		freePrice: formatPrice(0, currency)
	};
};

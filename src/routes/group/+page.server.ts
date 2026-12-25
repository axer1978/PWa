import { groupPlans } from '$lib/server/config/plan-view';
import { getPlans } from '$lib/server/config/plans';
import { getCatalog } from '$lib/server/content/catalog';
import { getDb } from '$lib/server/db';
import { liveEntitlements, opensGroup } from '$lib/server/entitlements';
import { getGroup, showAt } from '$lib/server/group/config';
import { peopleHere } from '$lib/server/group/service';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const now = new Date();
	const group = getGroup(getCatalog());
	const open = opensGroup(await liveEntitlements(getDb(), locals.user!.id, now));
	return {
		open,
		here: peopleHere(now.getTime()),
		shows: [0, 1, 2, 3].map((ahead) => showAt(group, now.getTime(), ahead).info),
		plans: open ? [] : groupPlans(getPlans())
	};
};

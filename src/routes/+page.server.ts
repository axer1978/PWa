import { REALM_IDS } from '$lib/realms';
import { getCatalog } from '$lib/server/content/catalog';
import type { PageServerLoad } from './$types';

// Public page: only how many rooms each realm holds. Names, tags and summaries
// are content, and stay behind the age gate.
export const load: PageServerLoad = () => {
	const { entries } = getCatalog();
	return {
		realms: REALM_IDS.map((id) => {
			const inside = entries.filter((e) => e.realm === id);
			return { id, count: inside.length, free: inside.some((e) => e.access === 'free') };
		}).filter((r) => r.count)
	};
};

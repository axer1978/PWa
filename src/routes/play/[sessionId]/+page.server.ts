import { error } from '@sveltejs/kit';
import type { PlayPageSession } from '$lib/player/api-types';
import { plansFor } from '$lib/server/config/plan-view';
import { getPlans } from '$lib/server/config/plans';
import { getCatalog } from '$lib/server/content/catalog';
import { getDb } from '$lib/server/db';
import { canPlay } from '$lib/server/entitlements';
import { loadProgress } from '$lib/server/play/progress';
import type { PageServerLoad } from './$types';

// Behind the gate (default-deny). The session graph is sent only to listeners
// who may play it; everyone else gets its title and the plans that unlock it.
export const load: PageServerLoad = async ({ params, locals }) => {
	const entry = getCatalog().byId.get(params.sessionId);
	if (!entry) error(404, 'Not found');
	const db = getDb();
	const user = locals.user!;
	const about = { id: entry.id, title: entry.title, summary: entry.summary ?? null };

	if (!(await canPlay(db, user.id, entry))) {
		return { access: 'paywall' as const, about, plans: plansFor(entry.id, getPlans()) };
	}
	return {
		access: 'granted' as const,
		play: { ...about, session: entry.session } satisfies PlayPageSession,
		progress: await loadProgress(db, user.id, entry)
	};
};

import { error } from '@sveltejs/kit';
import { CLIP_NAMES, LOOKS } from '$lib/looks';
import type { PlayPageSession } from '$lib/player/api-types';
import { plansFor } from '$lib/server/config/plan-view';
import { getPlans } from '$lib/server/config/plans';
import { clipFile, getCharacters, portraitFile } from '$lib/server/chat/characters';
import { getCatalog } from '$lib/server/content/catalog';
import { getDb } from '$lib/server/db';
import { canPlay } from '$lib/server/entitlements';
import { loadProgress } from '$lib/server/play/progress';
import { roomCards } from '$lib/server/rooms';
import type { PageServerLoad } from './$types';

// Behind the gate (default-deny). The session graph is sent only to listeners
// who may play it; everyone else gets its title and the plans that unlock it.
export const load: PageServerLoad = async ({ params, locals }) => {
	const entry = getCatalog().byId.get(params.sessionId);
	if (!entry) error(404, 'Not found');
	const db = getDb();
	const user = locals.user!;
	const about = {
		id: entry.id,
		title: entry.title,
		summary: entry.summary ?? null,
		scene: entry.scene
	};

	if (!(await canPlay(db, user.id, entry))) {
		return {
			access: 'paywall' as const,
			about,
			plans: plansFor(entry.id, getPlans())
		};
	}
	const who = getCharacters().characters.find((c) => c.id === entry.session.character);
	const host =
		who && portraitFile(who)
			? {
					id: who.id,
					name: who.name,
					looks: LOOKS.filter((l) => portraitFile(who, l)),
					clips: CLIP_NAMES.filter((n) => clipFile(who, n))
				}
			: null;
	const [progress, rooms] = await Promise.all([
		loadProgress(db, user.id, entry),
		roomCards(db, user.id)
	]);
	return {
		access: 'granted' as const,
		play: { ...about, session: entry.session, host } satisfies PlayPageSession,
		progress,
		endings: rooms.find((r) => r.id === entry.id)?.endings.found ?? [],
		more: rooms.filter((r) => r.id !== entry.id).slice(0, 6)
	};
};

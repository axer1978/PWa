import { getDb } from '$lib/server/db';
import { isRealm, REALM_IDS } from '$lib/realms';
import { roomCards } from '$lib/server/rooms';
import { toContinue, tonight, type RoomCard } from '$lib/rooms';
import type { PageServerLoad } from './$types';

const SHOW = {
	free: (r) => r.free,
	started: (r) => r.status === 'started',
	open: (r) => r.status !== 'locked'
} satisfies Record<string, (r: RoomCard) => boolean>;

export type Show = keyof typeof SHOW;

const isShow = (v: string | null): v is Show => v !== null && Object.hasOwn(SHOW, v);

// Behind the gate (default-deny): signed in and age-verified. Filters live in
// the address, so they work without JavaScript and with the back button.
export const load: PageServerLoad = async ({ locals, url }) => {
	const all = await roomCards(getDb(), locals.user!.id);
	const tags = [...new Set(all.flatMap((r) => r.tags))].sort();

	const showParam = url.searchParams.get('show');
	const tagParam = url.searchParams.get('tag');
	const show = isShow(showParam) ? showParam : null;
	const realmParam = url.searchParams.get('realm');
	const realm = !show && isRealm(realmParam) ? realmParam : null;
	const tag = !show && !realm && tagParam && tags.includes(tagParam) ? tagParam : null;

	const resume = toContinue(all);

	return {
		show,
		realm,
		tag,
		// Only on the unfiltered page.
		featured:
			show || realm || tag
				? null
				: { resume, tonight: tonight(all, new Date(), resume?.id ?? null) },
		rooms: all.filter((r) =>
			show ? SHOW[show](r) : realm ? r.realm === realm : tag ? r.tags.includes(tag) : true
		),
		counts: {
			all: all.length,
			free: all.filter(SHOW.free).length,
			started: all.filter(SHOW.started).length,
			open: all.filter(SHOW.open).length
		},
		realms: REALM_IDS.map((id) => ({
			id,
			count: all.filter((r) => r.realm === id).length
		})).filter((r) => r.count),
		tags: tags.map((name) => ({ name, count: all.filter((r) => r.tags.includes(name)).length }))
	};
};

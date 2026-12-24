import { eq } from 'drizzle-orm';
import { getCatalog } from '$lib/server/content/catalog';
import { getDb } from '$lib/server/db';
import { playbackProgress } from '$lib/server/db/schema';
import { accessMap } from '$lib/server/entitlements';
import type { PageServerLoad } from './$types';

// Behind the gate (default-deny): signed in and age-verified.
export const load: PageServerLoad = async ({ locals }) => {
	const db = getDb();
	const userId = locals.user!.id;
	const { entries } = getCatalog();
	const [access, progress] = await Promise.all([
		accessMap(db, userId, entries),
		db
			.select({ sessionId: playbackProgress.sessionId, done: playbackProgress.done })
			.from(playbackProgress)
			.where(eq(playbackProgress.userId, userId))
	]);
	const done = new Map(progress.map((p) => [p.sessionId, p.done]));
	const statusOf = (id: string) => {
		if (!access.get(id)) return 'locked' as const;
		if (!done.has(id)) return 'new' as const;
		return done.get(id) ? ('finished' as const) : ('started' as const);
	};
	return {
		sessions: entries.map((e) => ({
			id: e.id,
			title: e.title,
			summary: e.summary ?? null,
			free: e.access === 'free',
			status: statusOf(e.id)
		}))
	};
};

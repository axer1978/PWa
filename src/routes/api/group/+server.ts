import { getEnv } from '$lib/server/env';
import { answer, authorizeGroup } from '$lib/server/group';
import { groupState } from '$lib/server/group/service';
import { getStorage } from '$lib/server/storage';
import type { RequestHandler } from './$types';

/** What the room is hearing right now, and the votes so far. */
export const GET: RequestHandler = async ({ locals, url }) => {
	const now = new Date();
	const grant = await authorizeGroup(locals.user, now);
	if (!grant.ok) return grant.response;
	const env = getEnv();
	return answer(
		await groupState(
			{
				db: grant.db,
				group: grant.group,
				storage: getStorage(env),
				ttlSeconds: env.MEDIA_URL_TTL_SECONDS
			},
			{ userId: grant.user.id, have: url.searchParams.get('have'), now: now.getTime() }
		)
	);
};

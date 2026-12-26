import { getCatalog } from '$lib/server/content/catalog';
import { getDb } from '$lib/server/db';
import { getEnv } from '$lib/server/env';
import { clipUrlsResponse } from '$lib/server/play/clips';
import { clipRequests } from '$lib/server/play/limits';
import { clipWords } from '$lib/server/play/words';
import { getStorage } from '$lib/server/storage';
import type { RequestHandler } from './$types';

// Access level 'verified' (default-deny): the gate answers 401/403 before this runs.
export const GET: RequestHandler = ({ params, url, locals }) => {
	const env = getEnv();
	return clipUrlsResponse(
		{
			db: getDb(),
			catalog: getCatalog(),
			storage: getStorage(env),
			ttlSeconds: env.MEDIA_URL_TTL_SECONDS,
			limiter: clipRequests,
			words: (clipId) => clipWords(env.MEDIA_DIR, clipId)
		},
		{ user: locals.user, sessionId: params.sessionId, node: url.searchParams.get('node') }
	);
};

import type { SessionUser } from '../auth/session';
import type { Catalog, CatalogEntry } from '../content/catalog';
import type { Db } from '../db';
import { canPlay } from '../entitlements';
import { playError } from './errors';
import { PLAY_WINDOW_MS, type RateLimiter } from './limits';

export type PlayGrant =
	{ ok: true; user: SessionUser; entry: CatalogEntry } | { ok: false; response: Response };

/**
 * The checks every play API call makes, from the server's own records only:
 * signed in, age-verified (the gate checks both first; repeated here so the
 * API stays safe even if a route rule changes), under the rate limit, a known
 * session, and entitled to it.
 */
export async function authorizePlay(
	deps: { db: Db; catalog: Catalog; limiter: RateLimiter; now?: () => Date },
	user: SessionUser | null,
	sessionId: string
): Promise<PlayGrant> {
	if (!user) return { ok: false, response: playError('unauthenticated') };
	if (!user.avVerified) return { ok: false, response: playError('age_verification_required') };
	if (!deps.limiter.hit(user.id)) {
		return {
			ok: false,
			response: playError('rate_limited', {
				headers: { 'retry-after': String(PLAY_WINDOW_MS / 1000) }
			})
		};
	}

	const entry = deps.catalog.byId.get(sessionId);
	if (!entry) return { ok: false, response: playError('not_found') };
	if (!(await canPlay(deps.db, user.id, entry, deps.now?.()))) {
		return { ok: false, response: playError('payment_required') };
	}
	return { ok: true, user, entry };
}

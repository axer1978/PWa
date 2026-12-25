import { json } from '@sveltejs/kit';
import { getCatalog } from '../content/catalog';
import { getDb } from '../db';
import { liveEntitlements, opensGroup } from '../entitlements';
import { NO_STORE, playError } from '../play/errors';
import { createRateLimiter } from '../rate-limit';
import type { SessionUser } from '../auth/session';
import { getGroup } from './config';

/** A question every two seconds, plus one at every step, with room for a second tab. */
const requests = createRateLimiter({ limit: 180, windowMs: 60_000 });

/** The checks both group endpoints make, from the server's own records. */
export async function authorizeGroup(user: SessionUser | null, now: Date) {
	const no = (response: Response) => ({ ok: false as const, response });
	if (!user) return no(playError('unauthenticated'));
	if (!user.avVerified) return no(playError('age_verification_required'));
	if (!requests.hit(user.id)) return no(playError('rate_limited'));
	const db = getDb();
	if (!opensGroup(await liveEntitlements(db, user.id, now))) {
		return no(playError('payment_required'));
	}
	return { ok: true as const, db, user, group: getGroup(getCatalog()) };
}

export const answer = (body: unknown, status = 200) => json(body, { status, headers: NO_STORE });

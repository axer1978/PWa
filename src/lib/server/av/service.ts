import { and, eq, gt } from 'drizzle-orm';
import { safeNext } from '../access';
import type { Db } from '../db';
import { avAttempts, users, type AvAttempt, type AvAttemptState } from '../db/schema';
import { AvPendingError, AvSessionExpiredError } from './errors';
import { AvCallbackError, type AgeVerificationProvider, type AvOutcome } from './types';

// The age-check lifecycle. This module owns av_attempts and is the ONLY code
// that sets users.av_* (tests/unit/av-invariants.test.ts enforces that), and it
// does so only from completeVerification, after a provider vouched for the
// outcome, or from confirmAdult, where the law accepts the visitor's own word. An attempt is bound to the signed-in user who started it; a callback
// can only ever complete that user's own attempt.

/** A started check must be finished within this time, or it expires. */
export const ATTEMPT_TTL_MS = 60 * 60_000;
/** Checks a user may start per rolling hour (counted in the database). */
export const ATTEMPTS_PER_HOUR = 10;

/** users.av_provider of people who confirmed their age themselves. */
export const SELF = 'self';

/** Records that the visitor says they are an adult. Never replaces a provider's check. */
export async function confirmAdult(db: Db, userId: string, now = new Date()): Promise<void> {
	await db
		.update(users)
		.set({ avVerified: true, avVerifiedAt: now, avProvider: SELF, avProviderRef: SELF })
		.where(and(eq(users.id, userId), eq(users.avVerified, false)));
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isAttemptId(value: unknown): value is string {
	return typeof value === 'string' && UUID.test(value);
}

/** Our callback for an attempt, relative to the origin (`next` is re-validated). */
export function callbackPath(providerId: string, attemptId: string, next?: string | null): string {
	const params = new URLSearchParams({ attempt: attemptId });
	const safe = safeNext(next);
	if (safe) params.set('next', safe);
	return `/av/callback/${providerId}?${params}`;
}

function message(e: unknown): string {
	return e instanceof Error ? `${e.name}: ${e.message}` : String(e);
}

export type BeginResult =
	| { ok: true; attemptId: string; redirectUrl: string }
	| { ok: false; reason: 'already_verified' | 'rate_limited' | 'provider_error' };

/**
 * Starts a check: records the attempt, asks the provider for its hosted page
 * and returns where to send the browser. The provider sends the browser back
 * to ORIGIN/av/callback/<provider>?attempt=<id>[&next=…].
 */
export async function beginVerification(
	db: Db,
	user: { id: string },
	provider: AgeVerificationProvider,
	opts: { origin: string; next?: string | null; now?: Date }
): Promise<BeginResult> {
	const now = opts.now ?? new Date();

	const started = await db.transaction(async (tx) => {
		// Locking the user row serialises concurrent starts, so the hourly limit holds.
		const [row] = await tx
			.select({ avVerified: users.avVerified, avProvider: users.avProvider })
			.from(users)
			.where(eq(users.id, user.id))
			.for('update');
		if (!row) throw new Error('age check started for a user that does not exist');
		if (row.avVerified && row.avProvider !== SELF) return 'already_verified' as const;

		const recent = await tx.$count(
			avAttempts,
			and(
				eq(avAttempts.userId, user.id),
				gt(avAttempts.createdAt, new Date(now.getTime() - ATTEMPT_TTL_MS))
			)
		);
		if (recent >= ATTEMPTS_PER_HOUR) return 'rate_limited' as const;

		const [attempt] = await tx
			.insert(avAttempts)
			.values({ userId: user.id, provider: provider.id, createdAt: now })
			.returning({ id: avAttempts.id });
		return attempt!;
	});
	if (typeof started === 'string') return { ok: false, reason: started };

	const attemptId = started.id;
	try {
		const result = await provider.startVerification({
			attemptId,
			userId: user.id,
			returnUrl: new URL(callbackPath(provider.id, attemptId, opts.next), opts.origin).href
		});
		await db
			.update(avAttempts)
			.set({ providerRef: result.providerRef })
			.where(eq(avAttempts.id, attemptId));
		return { ok: true, attemptId, redirectUrl: result.redirectUrl };
	} catch (e) {
		console.error(`[av] ${provider.id}: starting attempt ${attemptId} failed: ${message(e)}`);
		await db
			.update(avAttempts)
			.set({ state: 'error', completedAt: now })
			.where(eq(avAttempts.id, attemptId));
		return { ok: false, reason: 'provider_error' };
	}
}

/**
 * What a callback ended in. `invalid` covers everything that isn't this user's
 * genuine callback (unknown or someone else's attempt, wrong provider, a bad or
 * expired signature): nothing changes, and the page shows a generic error.
 * `unavailable` is a notification that couldn't reach the provider; the attempt
 * stays open (a browser callback in the same situation closes it as `error`).
 */
export type CompleteStatus =
	'passed' | 'failed' | 'pending' | 'expired' | 'error' | 'unavailable' | 'invalid';

const SETTLED: Record<Exclude<AvAttemptState, 'started'>, CompleteStatus> = {
	passed: 'passed',
	failed: 'failed',
	expired: 'expired',
	error: 'error'
};

/** Moves a still-open attempt to a final state; false if it was already settled. */
async function close(db: Db, attemptId: string, state: 'expired' | 'error', now: Date) {
	const rows = await db
		.update(avAttempts)
		.set({ state, completedAt: now })
		.where(and(eq(avAttempts.id, attemptId), eq(avAttempts.state, 'started')))
		.returning({ id: avAttempts.id });
	return rows.length > 0;
}

/**
 * Records a provider-vouched outcome in one transaction: the attempt becomes
 * passed/failed and, if passed, the attempt's own user becomes verified. The
 * conditional update makes concurrent or repeated callbacks settle once.
 */
async function settle(
	db: Db,
	attempt: AvAttempt,
	outcome: AvOutcome,
	now: Date
): Promise<CompleteStatus> {
	return db.transaction(async (tx) => {
		const [won] = await tx
			.update(avAttempts)
			.set({ state: outcome.verified ? 'passed' : 'failed', completedAt: now })
			.where(and(eq(avAttempts.id, attempt.id), eq(avAttempts.state, 'started')))
			.returning({ id: avAttempts.id });
		if (!won) {
			const [current] = await tx
				.select({ state: avAttempts.state })
				.from(avAttempts)
				.where(eq(avAttempts.id, attempt.id));
			return current && current.state !== 'started' ? SETTLED[current.state] : 'error';
		}
		if (outcome.verified) {
			await tx
				.update(users)
				.set({
					avVerified: true,
					avVerifiedAt: now,
					avProvider: attempt.provider,
					avProviderRef: outcome.providerRef
				})
				.where(eq(users.id, attempt.userId));
		}
		return outcome.verified ? 'passed' : 'failed';
	});
}

/**
 * Completes an attempt when the browser returns from the provider (or, with
 * `via: 'notification'`, when the provider notifies us server-to-server).
 *
 * The attempt must belong to `user`, have been started with this provider and
 * still be open; a passed attempt is an idempotent success, other settled
 * attempts report their state. The provider decides the outcome from a
 * signature or its own API, never from client-supplied data.
 */
export async function completeVerification(
	db: Db,
	input: {
		provider: AgeVerificationProvider;
		attemptId: string | null | undefined;
		user: { id: string };
		url: URL;
		request: Request;
		now?: Date;
		/**
		 * 'notification': a verified provider notification about the attempt's
		 * owner. Only a pass is recorded from it (a person may fail one method and
		 * pass another within one provider session), and transient errors leave
		 * the attempt open so the browser callback or a redelivery can finish it.
		 */
		via?: 'browser' | 'notification';
	}
): Promise<{ status: CompleteStatus }> {
	const { provider, user, url, request } = input;
	const now = input.now ?? new Date();
	const via = input.via ?? 'browser';
	if (!isAttemptId(input.attemptId)) return { status: 'invalid' };

	const [attempt] = await db.select().from(avAttempts).where(eq(avAttempts.id, input.attemptId));
	if (!attempt || attempt.userId !== user.id || attempt.provider !== provider.id) {
		return { status: 'invalid' };
	}
	if (attempt.state !== 'started') return { status: SETTLED[attempt.state] };

	if (now.getTime() - attempt.createdAt.getTime() >= ATTEMPT_TTL_MS) {
		await close(db, attempt.id, 'expired', now);
		return { status: 'expired' };
	}

	let outcome: AvOutcome;
	try {
		outcome = await provider.handleCallback({
			url,
			request,
			attempt: { id: attempt.id, userId: attempt.userId, providerRef: attempt.providerRef }
		});
	} catch (e) {
		if (e instanceof AvPendingError) return { status: 'pending' };
		if (e instanceof AvSessionExpiredError) {
			await close(db, attempt.id, 'expired', now);
			return { status: 'expired' };
		}
		if (e instanceof AvCallbackError) {
			console.warn(
				`[av] ${provider.id}: rejected callback for attempt ${attempt.id}: ${e.message}`
			);
			return { status: 'invalid' };
		}
		console.error(
			`[av] ${provider.id}: completing attempt ${attempt.id} failed (${via}): ${message(e)}`
		);
		if (via === 'notification') return { status: 'unavailable' };
		await close(db, attempt.id, 'error', now);
		return { status: 'error' };
	}

	if (!outcome.verified && via === 'notification') return { status: 'pending' };
	return { status: await settle(db, attempt, outcome, now) };
}

/**
 * Completes the attempt a verified provider notification refers to. The
 * notification only says "look again": the outcome is still fetched by the
 * provider server-to-server, and only the attempt's own user can be verified.
 */
export async function completeFromNotification(
	db: Db,
	input: {
		provider: AgeVerificationProvider;
		providerRef: string;
		url: URL;
		request: Request;
		now?: Date;
	}
): Promise<{ status: CompleteStatus }> {
	const { providerRef, ...rest } = input;
	const [attempt] = await db
		.select({ id: avAttempts.id, userId: avAttempts.userId })
		.from(avAttempts)
		.where(and(eq(avAttempts.provider, rest.provider.id), eq(avAttempts.providerRef, providerRef)));
	if (!attempt) return { status: 'invalid' };
	return completeVerification(db, {
		...rest,
		attemptId: attempt.id,
		user: { id: attempt.userId },
		via: 'notification'
	});
}

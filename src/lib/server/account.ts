import { and, asc, eq, gt } from 'drizzle-orm';
import type { Db } from './db';
import {
	avAttempts,
	checkouts,
	entitlements,
	magicLinks,
	paymentEvents,
	playbackProgress,
	sessions,
	users
} from './db/schema';

// Data-subject rights: a full copy of what we hold, and deletion.

/** Everything stored about a user, minus secrets (token hashes). */
export async function exportAccount(db: Db, userId: string) {
	const [user] = await db.select().from(users).where(eq(users.id, userId));
	if (!user) return null;
	const [signIns, checks, orders, payments, plans, progress] = await Promise.all([
		db
			.select({ createdAt: sessions.createdAt, expiresAt: sessions.expiresAt })
			.from(sessions)
			.where(eq(sessions.userId, userId)),
		db.select().from(avAttempts).where(eq(avAttempts.userId, userId)),
		db.select().from(checkouts).where(eq(checkouts.userId, userId)),
		db
			.select()
			.from(paymentEvents)
			.where(eq(paymentEvents.userId, userId))
			.orderBy(asc(paymentEvents.receivedAt)),
		db.select().from(entitlements).where(eq(entitlements.userId, userId)),
		db.select().from(playbackProgress).where(eq(playbackProgress.userId, userId))
	]);
	return {
		account: user,
		signedInSessions: signIns,
		ageChecks: checks,
		checkouts: orders,
		paymentEvents: payments,
		plans,
		listeningProgress: progress
	};
}

export type DeleteResult = 'deleted' | 'subscription_active';

/**
 * Deletes the account and everything tied to it. Payment events stay, without
 * the user, because financial records must be kept. Refused while a subscription
 * would still renew: deleting here can't stop the processor from charging.
 */
export async function deleteAccount(
	db: Db,
	userId: string,
	now: Date = new Date()
): Promise<DeleteResult> {
	return db.transaction(async (tx) => {
		const [user] = await tx.select().from(users).where(eq(users.id, userId)).for('update');
		if (!user) return 'deleted';
		const renewing = await tx.$count(
			entitlements,
			and(
				eq(entitlements.userId, userId),
				eq(entitlements.kind, 'subscription'),
				eq(entitlements.status, 'active'),
				gt(entitlements.currentPeriodEnd, now)
			)
		);
		if (renewing > 0) return 'subscription_active';
		await tx.delete(magicLinks).where(eq(magicLinks.email, user.email));
		await tx.delete(users).where(eq(users.id, userId));
		return 'deleted';
	});
}

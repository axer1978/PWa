import { and, eq, isNull, lt, notExists, sql } from 'drizzle-orm';
import { deriveKey, hmacSha256, sha256Hex } from '../crypto';
import type { Db } from '../db';
import { checkouts, entitlements, sessions, users, type User } from '../db/schema';

// Accounts without an email address. Saying "I'm 18 or older" makes one, and the
// browser's session cookie is all that ties it to a person. The access code is the
// way back in from another browser, so it is as good as a password: 80 random-looking
// bits, worked out from APP_SECRET when shown and stored only as a hash.

/** No I, L, O or U: they get mistaken for something else when copied by hand. */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const LENGTH = 16;
/** Accounts nobody can or will use again are deleted after this. */
const IDLE_MS = 90 * 86_400_000;

export const codeKey = (env: { APP_SECRET: string }) => deriveKey(env.APP_SECRET, 'access-code');

function codeFor(key: Buffer, userId: string): string {
	const bytes = hmacSha256(key, userId);
	// 256 is a multiple of 32, so every letter is equally likely.
	return Array.from({ length: LENGTH }, (_, i) => ALPHABET[bytes[i]! % 32]).join('');
}

/** What was typed, forgiving case, spaces, dashes and look-alikes; null if it can't be a code. */
export function readCode(input: unknown): string | null {
	if (typeof input !== 'string' || input.length > 64) return null;
	const code = input.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
	return code.length === LENGTH && [...code].every((c) => ALPHABET.includes(c)) ? code : null;
}

/** The account's access code, as people read it: XXXX-XXXX-XXXX-XXXX. */
export async function accessCode(db: Db, key: Buffer, userId: string): Promise<string> {
	const code = codeFor(key, userId);
	await db
		.update(users)
		.set({ codeHash: sha256Hex(code) })
		.where(eq(users.id, userId));
	return code.match(/.{4}/g)!.join('-');
}

/** The account a code opens, or null. */
export async function userForCode(db: Db, input: unknown): Promise<User | null> {
	const code = readCode(input);
	if (!code) return null;
	const [user] = await db
		.select()
		.from(users)
		.where(eq(users.codeHash, sha256Hex(code)));
	return user ?? null;
}

export async function createVisitor(db: Db, now = new Date()): Promise<User> {
	// Opportunistic cleanup: no way in, nothing bought, and old.
	await db.delete(users).where(
		and(
			isNull(users.email),
			lt(users.createdAt, new Date(now.getTime() - IDLE_MS)),
			notExists(
				db
					.select({ x: sql`1` })
					.from(sessions)
					.where(eq(sessions.userId, users.id))
			),
			notExists(
				db
					.select({ x: sql`1` })
					.from(checkouts)
					.where(eq(checkouts.userId, users.id))
			),
			notExists(
				db
					.select({ x: sql`1` })
					.from(entitlements)
					.where(eq(entitlements.userId, users.id))
			)
		)
	);
	const [user] = await db.insert(users).values({ createdAt: now }).returning();
	return user!;
}

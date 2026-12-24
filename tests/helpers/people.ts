import { eq } from 'drizzle-orm';
import { upsertUserByEmail, type SessionUser } from '../../src/lib/server/auth/session';
import type { Db } from '../../src/lib/server/db';
import { users } from '../../src/lib/server/db/schema';

export async function person(db: Db, email: string, verified = false): Promise<SessionUser> {
	const user = await upsertUserByEmail(db, email);
	if (verified) {
		await db
			.update(users)
			.set({ avVerified: true, avVerifiedAt: new Date(), avProvider: 'mock', avProviderRef: 'r' })
			.where(eq(users.id, user.id));
	}
	return { id: user.id, email, avVerified: verified };
}

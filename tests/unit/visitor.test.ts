import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { exportAccount } from '../../src/lib/server/account';
import { createSession } from '../../src/lib/server/auth/session';
import {
	accessCode,
	codeKey,
	createVisitor,
	readCode,
	userForCode
} from '../../src/lib/server/auth/visitor';
import type { Db } from '../../src/lib/server/db';
import { checkouts, users } from '../../src/lib/server/db/schema';
import { person } from '../helpers/people';
import { createTestDb } from '../helpers/test-db';

const key = codeKey({ APP_SECRET: 'x'.repeat(32) });
let db: Db;
let close: () => Promise<void>;
beforeAll(async () => ({ db, close } = await createTestDb()));
afterAll(() => close());
beforeEach(async () => void (await db.delete(users)));

it('an account needs no email, and its code opens it and nothing else', async () => {
	const [a, b] = [await createVisitor(db), await createVisitor(db)];
	expect(a.email).toBeNull();
	const code = await accessCode(db, key, a.id);
	expect(code).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){3}[0-9A-HJKMNP-TV-Z]{4}$/);
	expect(await accessCode(db, key, a.id)).toBe(code);
	expect(await accessCode(db, key, b.id)).not.toBe(code);

	expect((await userForCode(db, code))?.id).toBe(a.id);
	expect((await userForCode(db, ` ${code.toLowerCase().replaceAll('-', ' ')} `))?.id).toBe(a.id);
	const wrong = (code[0] === 'A' ? 'B' : 'A') + code.slice(1);
	for (const bad of [wrong, '', '0000', null, 'x'.repeat(100)]) {
		expect(await userForCode(db, bad)).toBeNull();
	}
});

it('forgives letters that look alike', () => {
	expect(readCode('oil0-1111-2222-3333')).toBe('0110111122223333');
	expect(readCode('UUUU-1111-2222-3333')).toBeNull();
});

it('keeps only a hash of the code, and leaves it out of the data export', async () => {
	const user = await createVisitor(db);
	const code = await accessCode(db, key, user.id);
	const [row] = await db.select().from(users).where(eq(users.id, user.id));
	expect(JSON.stringify(row)).not.toContain(code.replaceAll('-', ''));
	const copy = JSON.stringify(await exportAccount(db, user.id, key));
	expect(copy).not.toContain(row!.codeHash!);
});

it('clears out old accounts nobody can use, and no others', async () => {
	const old = new Date(Date.now() - 100 * 86_400_000);
	const idle = await createVisitor(db, old);
	const buyer = await createVisitor(db, old);
	await db.insert(checkouts).values({ userId: buyer.id, planId: 'monthly', provider: 'mock' });
	const active = await createVisitor(db, old);
	await createSession(db, active.id, { ttlDays: 1 });
	const byEmail = await person(db, 'a@example.com');
	await db.update(users).set({ createdAt: old }).where(eq(users.id, byEmail.id));

	const fresh = await createVisitor(db);
	const left = (await db.select({ id: users.id }).from(users)).map((u) => u.id);
	expect(left).not.toContain(idle.id);
	expect(left.sort()).toEqual([buyer.id, active.id, byEmail.id, fresh.id].sort());
});

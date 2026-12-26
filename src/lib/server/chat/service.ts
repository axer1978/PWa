import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { and, desc, eq, lt, notInArray, sql } from 'drizzle-orm';
import type { ChatAnswer, ChatLine } from '../../chat';
import type { Db } from '../db';
import { chatMessages, chatUsage, type ChatMessage } from '../db/schema';
import { liveEntitlements } from '../entitlements';
import { systemPrompt, type Character, type CharactersConfig } from './characters';
import type { ChatModel, ModelMessage } from './model';
import { review, screen } from './safety';
import { undash } from './style';

/** What the model gets to remember, and what is kept per character. */
const CONTEXT = 30;
const KEEP = 200;
/** After this many refused messages in a day, chat stays closed until tomorrow. */
export const MAX_REFUSED = 3;

export interface ChatDeps {
	db: Db;
	config: CharactersConfig;
	models: { character: ChatModel; guard: ChatModel };
	/** Encrypts messages at rest (derived from APP_SECRET). */
	key: Buffer;
	now?: () => Date;
}

// --- Encryption: AES-256-GCM, bound to the person and the character ----------

type Owner = { userId: string; characterId: string };
const aad = (o: Owner) => Buffer.from(`${o.userId}:${o.characterId}`);

export function seal(key: Buffer, owner: Owner, text: string): string {
	const iv = randomBytes(12);
	const c = createCipheriv('aes-256-gcm', key, iv).setAAD(aad(owner));
	const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
	return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
}

/** Null if it can't be read, e.g. after APP_SECRET changed. */
export function unseal(key: Buffer, owner: Owner, sealed: string): string | null {
	try {
		const b = Buffer.from(sealed, 'base64');
		const d = createDecipheriv('aes-256-gcm', key, b.subarray(0, 12)).setAAD(aad(owner));
		d.setAuthTag(b.subarray(12, 28));
		return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
	} catch {
		return null;
	}
}

function toLine(key: Buffer, row: ChatMessage): ChatLine | null {
	const text = unseal(key, row, row.body);
	return text === null ? null : { id: row.id, from: row.sender, text, at: row.createdAt.getTime() };
}

const own = (o: Owner) =>
	and(eq(chatMessages.userId, o.userId), eq(chatMessages.characterId, o.characterId));

/** The latest messages, oldest first. */
export async function history(
	{ db, key }: Pick<ChatDeps, 'db' | 'key'>,
	owner: Owner,
	limit = KEEP
): Promise<ChatLine[]> {
	const rows = await db
		.select()
		.from(chatMessages)
		.where(own(owner))
		.orderBy(desc(chatMessages.id))
		.limit(limit);
	return rows.reverse().flatMap((r) => toLine(key, r) ?? []);
}

export async function clearChat(db: Db, owner: Owner): Promise<void> {
	await db.delete(chatMessages).where(own(owner));
}

// --- Daily allowance ----------------------------------------------------------

const dayOf = (now: Date) => now.toISOString().slice(0, 10);

export async function allowance(deps: Pick<ChatDeps, 'db' | 'config'>, userId: string, now: Date) {
	const { db, config } = deps;
	const [live, [used]] = await Promise.all([
		liveEntitlements(db, userId, now),
		db
			.select()
			.from(chatUsage)
			.where(and(eq(chatUsage.userId, userId), eq(chatUsage.day, dayOf(now))))
	]);
	const subscribed = live.some((e) => e.kind === 'subscription');
	const limit = subscribed ? config.planPerDay : config.freePerDay;
	return {
		subscribed,
		limit,
		left: Math.max(0, limit - (used?.messages ?? 0)),
		locked: (used?.refused ?? 0) >= MAX_REFUSED
	};
}

/** Adds to today's counters. For messages, only while under `limit`; false when that's reached. */
async function bump(
	db: Db,
	userId: string,
	day: string,
	by: { messages: number; refused: number },
	limit = Number.MAX_SAFE_INTEGER
): Promise<boolean> {
	if (limit < by.messages) return false;
	const rows = await db
		.insert(chatUsage)
		.values({ userId, day, messages: Math.max(0, by.messages), refused: by.refused })
		.onConflictDoUpdate({
			target: [chatUsage.userId, chatUsage.day],
			set: {
				messages: sql`${chatUsage.messages} + ${by.messages}::int`,
				refused: sql`${chatUsage.refused} + ${by.refused}::int`
			},
			setWhere: sql`${chatUsage.messages} + ${by.messages}::int <= ${limit}::bigint`
		})
		.returning({ day: chatUsage.day });
	return rows.length > 0;
}

// --- One exchange -------------------------------------------------------------

/** People with a message on its way, so the order of a conversation stays intact. */
const busy = new Set<string>();

export async function sendMessage(
	deps: ChatDeps,
	userId: string,
	character: Character,
	text: string
): Promise<ChatAnswer | { kind: 'busy' }> {
	if (busy.has(userId)) return { kind: 'busy' };
	busy.add(userId);
	try {
		return await exchange(deps, userId, character, text);
	} finally {
		busy.delete(userId);
	}
}

async function exchange(
	deps: ChatDeps,
	userId: string,
	character: Character,
	text: string
): Promise<ChatAnswer> {
	const { db, key, models } = deps;
	const now = deps.now?.() ?? new Date();
	const day = dayOf(now);
	const owner = { userId, characterId: character.id };
	const refuse = async (): Promise<ChatAnswer> => {
		await bump(db, userId, day, { messages: 0, refused: 1 });
		return { kind: 'refused' };
	};

	const allowed = await allowance(deps, userId, now);
	if (allowed.locked) return { kind: 'locked' };
	// Help never depends on having messages left.
	const first = screen(text);
	if (first === 'crisis') return { kind: 'help' };
	if (first === 'minor') return refuse();
	if (!(await bump(db, userId, day, { messages: 1, refused: 0 }, allowed.limit))) {
		return { kind: 'limit', subscribed: allowed.subscribed };
	}

	const giveBack = () => bump(db, userId, day, { messages: -1, refused: 0 });
	try {
		const past = await history(deps, owner, CONTEXT);
		const talk: ModelMessage[] = [
			{ role: 'assistant', content: character.greeting },
			...past.map((l): ModelMessage => ({
				role: l.from === 'you' ? 'user' : 'assistant',
				content: l.text
			})),
			{ role: 'user', content: text }
		];
		const reply = undash(
			await models.character.complete([systemPrompt(character), ...talk], {
				maxTokens: 400,
				temperature: 0.9
			})
		);

		// Nothing is shown or stored until both checks have passed the whole exchange.
		// The character's words, not the listener's: this doesn't count against them.
		if (screen(reply) === 'minor') return { kind: 'refused' };
		const verdict = await review(models.guard, talk.slice(-6), reply);
		if (verdict === 'crisis') {
			await giveBack();
			return { kind: 'help' };
		}
		if (verdict === 'minor') return await refuse();
		if (verdict !== 'ok') return { kind: 'refused' };

		const rows = await db
			.insert(chatMessages)
			.values([
				{ ...owner, sender: 'you', body: seal(key, owner, text), createdAt: now },
				{ ...owner, sender: 'them', body: seal(key, owner, reply) }
			])
			.returning();
		const [you, them] = rows.sort((a, b) => a.id - b.id).map((r) => toLine(key, r)!);
		await prune(db, owner);
		return { kind: 'reply', you: you!, them: them!, left: Math.max(0, allowed.left - 1) };
	} catch (e) {
		await giveBack();
		throw e;
	}
}

async function prune(db: Db, owner: Owner) {
	const keep = db
		.select({ id: chatMessages.id })
		.from(chatMessages)
		.where(own(owner))
		.orderBy(desc(chatMessages.id))
		.limit(KEEP);
	await db.delete(chatMessages).where(and(own(owner), notInArray(chatMessages.id, keep)));
	// Counters are only needed for today.
	const old = new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10);
	await db.delete(chatUsage).where(and(eq(chatUsage.userId, owner.userId), lt(chatUsage.day, old)));
}

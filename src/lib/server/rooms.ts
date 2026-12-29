import { eq } from 'drizzle-orm';
import type { RoomCard } from '../rooms';
import { clipFile, getCharacters, portraitFile } from './chat/characters';
import { getCatalog } from './content/catalog';
import type { Db } from './db';
import { playbackProgress } from './db/schema';
import { accessMap } from './entitlements';

const byTitle = new Intl.Collator('en', { numeric: true });

/** Who is waiting in the room, if there is a picture of them. */
function hostOf(id: string | undefined): RoomCard['host'] {
	const who = getCharacters().characters.find((c) => c.id === id);
	return who && portraitFile(who) ? { id: who.id, moves: clipFile(who, 'idle') !== null } : null;
}

/** Every room as this listener sees it: free ones first, then by title. */
export async function roomCards(db: Db, userId: string): Promise<RoomCard[]> {
	const { entries } = getCatalog();
	const [access, progress] = await Promise.all([
		accessMap(db, userId, entries),
		db
			.select({
				sessionId: playbackProgress.sessionId,
				done: playbackProgress.done,
				endings: playbackProgress.endings,
				updatedAt: playbackProgress.updatedAt
			})
			.from(playbackProgress)
			.where(eq(playbackProgress.userId, userId))
	]);
	const played = new Map(progress.map((p) => [p.sessionId, p]));
	const statusOf = (id: string): RoomCard['status'] => {
		if (!access.get(id)) return 'locked';
		const p = played.get(id);
		if (!p) return 'new';
		return p.done ? 'finished' : 'started';
	};
	return entries
		.map((e) => {
			const ends = e.session.nodes.filter((n) => n.type === 'end').map((n) => n.id);
			const p = played.get(e.id);
			return {
				id: e.id,
				title: e.title,
				summary: e.summary ?? null,
				free: e.access === 'free',
				realm: e.realm,
				scene: e.scene,
				host: hostOf(e.session.character),
				tags: e.tags,
				choices: e.session.nodes.filter((n) => n.type === 'choice').length,
				status: statusOf(e.id),
				// Endings since removed from the session don't count.
				endings: { found: ends.filter((id) => p?.endings.includes(id)), total: ends.length },
				playedAt: p?.updatedAt.toISOString() ?? null
			};
		})
		.sort((a, b) => Number(b.free) - Number(a.free) || byTitle.compare(a.title, b.title));
}

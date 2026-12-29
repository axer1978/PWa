import type { RealmId } from './realms';

/** What a room tile shows. Built on the server, only for age-verified listeners. */
export interface RoomCard {
	id: string;
	title: string;
	summary: string | null;
	free: boolean;
	realm: RealmId;
	/** Its picture (static/scenes). */
	scene: string;
	/** The character who speaks, and whether there is a moving picture of them. */
	host: { id: string; moves: boolean } | null;
	tags: string[];
	/** How many times the listener gets to choose. */
	choices: number;
	status: 'locked' | 'new' | 'started' | 'finished';
	/** The endings this listener has reached (end node ids), and how many there are. */
	endings: { found: string[]; total: number };
	/** When they last played it (ISO), for "continue". */
	playedAt: string | null;
}

/** The room to pick up again: the one they left most recently. */
export function toContinue(rooms: RoomCard[]): RoomCard | null {
	return rooms
		.filter((r) => r.status === 'started')
		.reduce<RoomCard | null>((a, b) => (a && a.playedAt! >= b.playedAt! ? a : b), null);
}

/** One featured room a day (UTC), the same for everybody; never the one in `skip`. */
export function tonight(rooms: RoomCard[], now: Date, skip: string | null = null): RoomCard | null {
	if (!rooms.length) return null;
	const byId = [...rooms].sort((a, b) => (a.id < b.id ? -1 : 1));
	const day = Math.floor(now.getTime() / 86_400_000) % byId.length;
	const pick = byId[day]!;
	if (pick.id !== skip) return pick;
	return byId.length > 1 ? byId[(day + 1) % byId.length]! : null;
}

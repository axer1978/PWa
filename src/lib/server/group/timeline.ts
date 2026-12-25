import { sha256Hex } from '../../server/crypto';
import {
	getNode,
	start,
	step as advance,
	type Cursor,
	type Graph,
	type Action
} from '../../engine/graph';
import { MORE, MOVE_ON, type GroupStep } from '../../group';

// Where a group show is at a given moment. Nothing runs in the background and no
// position is stored: the show is replayed from its start time, the clip lengths
// and the votes, so every server and every restart agrees.

/** How often a part may repeat because the room asked for more. */
export const MAX_REPEATS = 2;

export interface TimelineInput {
	graph: Graph;
	/** Clip lengths in ms (config/clip-lengths.json). */
	lengths: Readonly<Record<string, number>>;
	voteMs: number;
	showId: string;
	startsAt: number;
	/** The next show starts here, so this one stops at the latest. */
	endsAt: number;
	/** Votes per option, by step number. */
	tallies: ReadonlyMap<number, readonly number[]>;
	now: number;
}

export interface Position {
	step: GroupStep | null;
	nodeId: string | null;
	/** The option the last closed vote settled on. */
	last: string | null;
}

/** The option with the most votes; a tie is drawn, the same way for everyone. Null without votes. */
export function winner(tally: readonly number[] | undefined, seed: string): number | null {
	const most = Math.max(0, ...(tally ?? []));
	if (!most) return null;
	const top = tally!.flatMap((n, i) => (n === most ? [i] : []));
	return top[parseInt(sha256Hex(seed).slice(0, 8), 16) % top.length]!;
}

export function positionAt(t: TimelineInput): Position {
	let cursor: Cursor = start(t.graph);
	let at = t.startsAt;
	let last: string | null = null;
	/** The latest part that was played, for "more like this". */
	let replay: Cursor | null = null;
	const repeats = new Map<string, number>();

	for (let seq = 0; at < t.endsAt; seq++) {
		const node = getNode(t.graph, cursor.nodeId);
		const again = (repeats.get(node.id) ?? 0) < MAX_REPEATS;
		let length = t.voteMs;
		let options: string[] | null = null;
		if (node.type === 'play' || node.type === 'end') length = t.lengths[node.clipId]!;
		else if (node.type === 'timer') length = node.timeoutMs;
		else if (node.type === 'loop') options = again ? [MORE, MOVE_ON] : null;
		else options = [...node.options.map((o) => o.label), ...(replay && again ? [MORE] : [])];

		const endsAt = Math.min(at + length, t.endsAt);
		if (t.now < endsAt) {
			const loop = node.type !== 'play' && node.type !== 'end';
			return {
				step: { seq, clipId: node.clipId, loop, startedAt: at, endsAt, options },
				nodeId: node.id,
				last
			};
		}
		at = endsAt;

		if (node.type === 'end' || (node.type === 'loop' && !node.next)) break;
		let action: Action = { type: node.type === 'timer' ? 'timeout' : 'clipEnded' };
		if (node.type === 'play') replay = cursor;
		if (node.type === 'loop') action = { type: 'tap' };
		if (options) {
			const won = winner(t.tallies.get(seq), `${t.showId}:${seq}`);
			last = won === null ? null : (options[won] ?? null);
			if (won === (node.type === 'choice' ? node.options.length : 0)) {
				repeats.set(node.id, (repeats.get(node.id) ?? 0) + 1);
				if (node.type === 'choice') cursor = replay!;
				continue;
			}
			if (node.type === 'choice') {
				if (won !== null) action = { type: 'choose', option: won };
				else if (node.defaultTarget) action = { type: 'timeout' };
				else action = { type: 'choose', option: 0 };
			}
		}
		cursor = advance(t.graph, cursor, action);
	}
	return { step: null, nodeId: null, last };
}

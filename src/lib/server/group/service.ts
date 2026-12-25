import { and, count, eq, lt } from 'drizzle-orm';
import type { GroupState } from '../../group';
import type { Db } from '../db';
import { groupVotes } from '../db/schema';
import { clipsAround, issueClipUrls } from '../play/clips';
import type { StorageAdapter } from '../storage/types';
import { showAt, type GroupConfig } from './config';
import { positionAt } from './timeline';

/** Votes close this long before the step ends, so a late one can't change what was already decided. */
export const CLOSE_MS = 1000;
/** Somebody who hasn't asked for this long has left. */
const GONE_MS = 10_000;
const KEEP_VOTES_MS = 24 * 60 * 60_000;

/** Who is in the room. In memory only: never stored, and only the number is shown. */
const seen = new Map<string, number>();

export function peopleHere(now: number): number {
	for (const [id, at] of seen) if (now - at > GONE_MS) seen.delete(id);
	return seen.size;
}

async function locate(db: Db, group: GroupConfig, now: number) {
	const show = showAt(group, now);
	const rows = await db
		.select({ step: groupVotes.step, option: groupVotes.option, n: count() })
		.from(groupVotes)
		.where(eq(groupVotes.show, show.info.id))
		.groupBy(groupVotes.step, groupVotes.option);
	const tallies = new Map<number, number[]>();
	for (const { step, option, n } of rows) {
		const tally = tallies.get(step) ?? [];
		while (tally.length <= option) tally.push(0);
		tally[option] = n;
		tallies.set(step, tally);
	}
	const position = positionAt({
		graph: show.entry.graph,
		lengths: group.lengths,
		voteMs: group.voteMs,
		showId: show.info.id,
		startsAt: show.info.startsAt,
		endsAt: show.endsAt,
		tallies,
		now
	});
	return { show, tallies, position };
}

export async function groupState(
	deps: { db: Db; group: GroupConfig; storage: StorageAdapter; ttlSeconds: number },
	input: { userId: string; have: string | null; now: number }
): Promise<GroupState> {
	const { db, group } = deps;
	const { now, userId } = input;
	seen.set(userId, now);
	const { show, tallies, position } = await locate(db, group, now);
	const { step, nodeId, last } = position;
	const [mine] = step?.options
		? await db
				.select({ option: groupVotes.option })
				.from(groupVotes)
				.where(
					and(
						eq(groupVotes.show, show.info.id),
						eq(groupVotes.step, step.seq),
						eq(groupVotes.userId, userId)
					)
				)
		: [];
	return {
		now,
		show: show.info,
		next: showAt(group, now, 1).info,
		here: peopleHere(now),
		step,
		votes: step?.options ? step.options.map((_, i) => tallies.get(step.seq)?.[i] ?? 0) : [],
		mine: mine?.option ?? null,
		last,
		clips:
			step && input.have !== `${show.info.id}:${step.seq}`
				? issueClipUrls(deps.storage, clipsAround(show.entry.graph, nodeId!), {
						userId,
						ttlSeconds: deps.ttlSeconds,
						now: new Date(now)
					})
				: null
	};
}

/** One vote per person and step; voting again changes it. False if that vote isn't open. */
export async function castVote(
	db: Db,
	group: GroupConfig,
	vote: { userId: string; show: string; step: number; option: number },
	now: number
): Promise<boolean> {
	const { show, position } = await locate(db, group, now);
	const step = position.step;
	if (show.info.id !== vote.show || step?.seq !== vote.step) return false;
	if (!step.options?.[vote.option] || now > step.endsAt - CLOSE_MS) return false;
	const votedAt = new Date(now);
	await db
		.insert(groupVotes)
		.values({ ...vote, votedAt })
		.onConflictDoUpdate({
			target: [groupVotes.show, groupVotes.step, groupVotes.userId],
			set: { option: vote.option, votedAt }
		});
	await db.delete(groupVotes).where(lt(groupVotes.votedAt, new Date(now - KEEP_VOTES_MS)));
	return true;
}

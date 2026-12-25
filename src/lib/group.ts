import type { ClipUrlsResponse } from './player/api-types';
import type { RealmId } from './realms';

// What a group room's page and API agree on. Types and labels only.

export const MORE = 'More like this';
export const MOVE_ON = 'Move on';

export interface ShowInfo {
	/** Its start time, in minutes since 1970. */
	id: string;
	title: string;
	realm: RealmId;
	/** Epoch ms. */
	startsAt: number;
}

export interface GroupStep {
	seq: number;
	clipId: string;
	/** The clip repeats until the step ends. */
	loop: boolean;
	startedAt: number;
	endsAt: number;
	/** Null when there is nothing to vote on. */
	options: string[] | null;
}

/** GET /api/group?have=<seq> */
export interface GroupState {
	/** The server's clock, which everybody in the room follows. */
	now: number;
	show: ShowInfo;
	next: ShowInfo;
	/** People in the room right now. Always the real number. */
	here: number;
	/** Null once the show is over. */
	step: GroupStep | null;
	votes: number[];
	mine: number | null;
	/** What the last vote decided. */
	last: string | null;
	/** Links for this step and the ones that can follow; left out if the client has this step. */
	clips: ClipUrlsResponse | null;
}

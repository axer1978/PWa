// JSON contracts between the player (client) and the play API (server).
// Shared types only: no runtime code, nothing server-only.

import type { Session, StateValue } from '../engine/schema';
import type { Look } from '../looks';

export type ClipFormat = 'opus' | 'm4a';
export const CLIP_FORMATS: readonly ClipFormat[] = ['opus', 'm4a'];

/** Signed, expiring URLs for one clip in both formats. */
export interface ClipUrls {
	opus: string;
	m4a: string;
}

/**
 * GET /api/play/[sessionId]/clips?node=<nodeId>
 * URLs for the node's clip and every clip one step away (structurally, so the
 * server never has to trust client state). All expire at `expiresAt`.
 */
export interface ClipUrlsResponse {
	/** Epoch seconds. Request a fresh set before this (the player refreshes at ~80%). */
	expiresAt: number;
	clips: Record<string, ClipUrls>;
	/** What is said in those clips, for the ones that have words. */
	words?: Record<string, Words>;
}

/** One line of speech: from and to, in milliseconds, and its text. */
export type WordsLine = [from: number, to: number, text: string];
export interface Words {
	/** The clip's length: a repeating clip starts its words again. */
	ms: number;
	lines: WordsLine[];
}

/** GET/PUT /api/play/[sessionId]/progress */
export interface ProgressDto {
	nodeId: string;
	state: Record<string, StateValue>;
	done: boolean;
	/** ISO 8601. The newer of local and server progress wins when resuming. */
	updatedAt: string;
}

/** Errors from the play API: { error: PlayErrorCode } with a matching HTTP status. */
export type PlayErrorCode =
	| 'unauthenticated' // 401
	| 'age_verification_required' // 403
	| 'payment_required' // 402
	| 'not_found' // 404
	| 'bad_request'; // 400

/** What /play/[sessionId]/+page.server.ts gives the player page when access is granted. */
export interface PlayPageSession {
	id: string;
	title: string;
	summary: string | null;
	/** The picture of the room's place (static/scenes). */
	scene: string;
	session: Session;
	/** Who speaks, when the room has a character with a portrait. */
	host: { id: string; name: string; looks: Look[]; clips: string[] } | null;
}

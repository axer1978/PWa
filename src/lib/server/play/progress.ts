import { json } from '@sveltejs/kit';
import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Graph } from '../../engine/graph';
import { Id, StateKey, StateValue, type State } from '../../engine/schema';
import type { ProgressDto } from '../../player/api-types';
import type { SessionUser } from '../auth/session';
import type { Catalog, CatalogEntry } from '../content/catalog';
import type { Db } from '../db';
import { playbackProgress } from '../db/schema';
import { readJsonBody } from './body';
import { NO_STORE, playError } from './errors';
import type { RateLimiter } from './limits';
import { authorizePlay } from './session-access';

// GET/PUT /api/play/[sessionId]/progress: where a listener is in a session, so
// they can resume on another device. Same access rules as the clip API. What
// the client sends is checked against the session graph, so the database only
// ever holds positions the engine could actually reach.

/** Plenty for a node id plus a handful of state keys (the engine caps both). */
export const PROGRESS_BODY_LIMIT = 8 * 1024;

export interface ProgressDeps {
	db: Db;
	catalog: Catalog;
	limiter: RateLimiter;
	now?: () => Date;
}

const ProgressBody = z.strictObject({
	nodeId: Id,
	state: z.record(StateKey, StateValue),
	done: z.boolean()
});

export interface ValidProgress {
	nodeId: string;
	state: State;
	done: boolean;
}

/**
 * Accepts progress only at a node of this session, with state keys the session
 * declares (each with its declared type), and `done` only at an end node.
 * Declared keys the client left out keep their initial values.
 */
export function validateProgress(graph: Graph, input: unknown): ValidProgress | null {
	const parsed = ProgressBody.safeParse(input);
	if (!parsed.success) return null;
	const { nodeId, state, done } = parsed.data;

	const node = graph.nodes.get(nodeId);
	if (!node) return null;
	if (done && node.type !== 'end') return null;

	const declared = graph.session.state;
	for (const [key, value] of Object.entries(state)) {
		if (!Object.hasOwn(declared, key) || typeof declared[key] !== typeof value) return null;
	}
	return { nodeId, state: { ...declared, ...state }, done };
}

function toDto(row: { nodeId: string; state: State; done: boolean; updatedAt: Date }): ProgressDto {
	return {
		nodeId: row.nodeId,
		state: row.state,
		done: row.done,
		updatedAt: row.updatedAt.toISOString()
	};
}

/**
 * Saved progress, re-checked against the current session file: progress saved
 * before the session was edited (a node removed, a state key retyped) is
 * treated as no progress rather than resuming somewhere that no longer exists.
 */
export async function loadProgress(
	db: Db,
	userId: string,
	entry: CatalogEntry
): Promise<ProgressDto | null> {
	const [row] = await db
		.select()
		.from(playbackProgress)
		.where(and(eq(playbackProgress.userId, userId), eq(playbackProgress.sessionId, entry.id)));
	if (!row) return null;
	const valid = validateProgress(entry.graph, {
		nodeId: row.nodeId,
		state: row.state,
		done: row.done
	});
	return valid ? toDto({ ...valid, updatedAt: row.updatedAt }) : null;
}

export async function saveProgress(
	db: Db,
	userId: string,
	sessionId: string,
	progress: ValidProgress,
	now: Date = new Date()
): Promise<ProgressDto> {
	const values = { ...progress, updatedAt: now };
	const ending = JSON.stringify([progress.nodeId]);
	const [row] = await db
		.insert(playbackProgress)
		.values({ userId, sessionId, ...values, endings: progress.done ? [progress.nodeId] : [] })
		.onConflictDoUpdate({
			target: [playbackProgress.userId, playbackProgress.sessionId],
			set: progress.done
				? {
						...values,
						endings: sql`case when ${playbackProgress.endings} @> ${ending}::jsonb
							then ${playbackProgress.endings}
							else ${playbackProgress.endings} || ${ending}::jsonb end`
					}
				: values
		})
		.returning();
	return toDto(row!);
}

export async function progressGetResponse(
	deps: ProgressDeps,
	input: { user: SessionUser | null; sessionId: string }
): Promise<Response> {
	const grant = await authorizePlay(deps, input.user, input.sessionId);
	if (!grant.ok) return grant.response;

	const progress = await loadProgress(deps.db, grant.user.id, grant.entry);
	if (!progress) return new Response(null, { status: 204, headers: NO_STORE });
	return json(progress, { headers: NO_STORE });
}

export async function progressPutResponse(
	deps: ProgressDeps,
	input: { user: SessionUser | null; sessionId: string; request: Request }
): Promise<Response> {
	const grant = await authorizePlay(deps, input.user, input.sessionId);
	if (!grant.ok) return grant.response;

	const body = await readJsonBody(input.request, PROGRESS_BODY_LIMIT);
	if (!body.ok) return playError('bad_request', { status: body.status });
	const progress = validateProgress(grant.entry.graph, body.value);
	if (!progress) return playError('bad_request');

	const saved = await saveProgress(
		deps.db,
		grant.user.id,
		grant.entry.id,
		progress,
		deps.now?.() ?? new Date()
	);
	return json(saved, { headers: NO_STORE });
}

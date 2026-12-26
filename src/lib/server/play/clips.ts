import { json } from '@sveltejs/kit';
import { adjacentNodeIds, getNode, type Graph } from '../../engine/graph';
import { Id } from '../../engine/schema';
import type { ClipFormat, ClipUrls, ClipUrlsResponse, Words } from '../../player/api-types';
import type { SessionUser } from '../auth/session';
import type { Catalog } from '../content/catalog';
import type { Db } from '../db';
import { expiresAt } from '../storage/local';
import type { StorageAdapter } from '../storage/types';
import { NO_STORE, playError } from './errors';
import type { RateLimiter } from './limits';
import { authorizePlay } from './session-access';

// GET /api/play/[sessionId]/clips?node=<nodeId>
// Signed URLs for the node's clip and for the clips one step away. "One step
// away" is structural (every branch, whatever the state), so the client's state
// is never trusted and never needed: a listener can only ever get URLs for the
// node they're at and its neighbours, never a whole session at once.

export interface ClipDeps {
	db: Db;
	catalog: Catalog;
	storage: StorageAdapter;
	ttlSeconds: number;
	limiter: RateLimiter;
	/** What is said in a clip, if anything. */
	words?: (clipId: string) => Promise<Words | null>;
	now?: () => Date;
}

/** Clip ids for `nodeId` and its structural neighbours, the node's own clip first. */
export function clipsAround(graph: Graph, nodeId: string): string[] {
	const nodeIds = [nodeId, ...adjacentNodeIds(graph, nodeId)];
	return [...new Set(nodeIds.map((id) => getNode(graph, id).clipId))];
}

export function issueClipUrls(
	storage: StorageAdapter,
	clipIds: readonly string[],
	opts: { userId: string; ttlSeconds: number; now: Date }
): ClipUrlsResponse {
	const clips: Record<string, ClipUrls> = {};
	for (const clipId of clipIds) {
		const sign = (format: ClipFormat) => storage.signedUrl({ clipId, format, ...opts });
		clips[clipId] = { opus: sign('opus'), m4a: sign('m4a') };
	}
	// Every adapter derives a URL's expiry from the same (now, ttl), so this is exact.
	return { expiresAt: expiresAt(opts.now, opts.ttlSeconds), clips };
}

export async function clipUrlsResponse(
	deps: ClipDeps,
	input: { user: SessionUser | null; sessionId: string; node: string | null }
): Promise<Response> {
	const grant = await authorizePlay(deps, input.user, input.sessionId);
	if (!grant.ok) return grant.response;

	const nodeId = input.node;
	if (nodeId === null || !Id.safeParse(nodeId).success) return playError('bad_request');
	// Checked after the entitlement, so a paid session's node ids can't be probed.
	if (!grant.entry.graph.nodes.has(nodeId)) return playError('not_found');

	const clipIds = clipsAround(grant.entry.graph, nodeId);
	const body = issueClipUrls(deps.storage, clipIds, {
		userId: grant.user.id,
		ttlSeconds: deps.ttlSeconds,
		now: deps.now?.() ?? new Date()
	});
	const words = await Promise.all(
		clipIds.map(async (id) => [id, (await deps.words?.(id)) ?? null] as const)
	);
	body.words = Object.fromEntries(words.filter((w): w is [string, Words] => w[1] !== null));
	return json(body, { headers: NO_STORE });
}

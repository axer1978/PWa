import { getCatalog } from '$lib/server/content/catalog';
import { getDb } from '$lib/server/db';
import { progressRequests } from '$lib/server/play/limits';
import {
	progressGetResponse,
	progressPutResponse,
	type ProgressDeps
} from '$lib/server/play/progress';
import type { RequestHandler } from './$types';

// Access level 'verified' (default-deny): the gate answers 401/403 before this runs.
const deps = (): ProgressDeps => ({
	db: getDb(),
	catalog: getCatalog(),
	limiter: progressRequests
});

export const GET: RequestHandler = ({ params, locals }) =>
	progressGetResponse(deps(), { user: locals.user, sessionId: params.sessionId });

export const PUT: RequestHandler = ({ params, locals, request }) =>
	progressPutResponse(deps(), { user: locals.user, sessionId: params.sessionId, request });

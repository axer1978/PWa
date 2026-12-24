import { json } from '@sveltejs/kit';
import type { PlayErrorCode } from '../../player/api-types';

/**
 * The play API's error codes: the shared PlayErrorCode, plus 'rate_limited'
 * (429), which the shared contract doesn't list yet.
 */
export type PlayApiError = PlayErrorCode | 'rate_limited';

const STATUS: Record<PlayApiError, number> = {
	unauthenticated: 401,
	age_verification_required: 403,
	payment_required: 402,
	not_found: 404,
	bad_request: 400,
	rate_limited: 429
};

/** Play API responses carry signed URLs or personal progress: never cache them anywhere. */
export const NO_STORE = { 'cache-control': 'no-store' } as const;

/** `{ error: code }` with the code's status (or an explicit one, e.g. 413 for bad_request). */
export function playError(
	code: PlayApiError,
	init: { status?: number; headers?: Record<string, string> } = {}
): Response {
	return json(
		{ error: code },
		{ status: init.status ?? STATUS[code], headers: { ...NO_STORE, ...init.headers } }
	);
}

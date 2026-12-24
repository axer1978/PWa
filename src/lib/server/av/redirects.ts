import { safeNext } from '../access';
import { callbackPath, isAttemptId, type CompleteStatus } from './service';

// Where the browser goes after the age-check flow. `next` (from the URL) is
// re-validated every time it's used, so it can only ever be a same-origin path.

/** After a pass: the page the listener was heading for, or the library. */
export function afterVerified(next: string | null | undefined): string {
	const safe = safeNext(next);
	// Pointing back into the age-check flow would only loop through it again.
	if (!safe || /^\/(av|verify-age)([/?]|$)/.test(safe)) return '/library';
	return safe;
}

/** The age-check page, showing `result` and keeping `next`. */
export function verifyAgePath(
	result: 'declined' | 'error' | 'expired' | 'pending' | null,
	opts: { next?: string | null; attemptId?: string } = {}
): string {
	const params = new URLSearchParams();
	if (result) params.set('result', result);
	if (result === 'pending' && isAttemptId(opts.attemptId)) params.set('attempt', opts.attemptId);
	const next = safeNext(opts.next);
	if (next) params.set('next', next);
	const query = params.toString();
	return query ? `/verify-age?${query}` : '/verify-age';
}

/** Maps a completed callback to the page the browser lands on. */
export function callbackRedirect(
	status: CompleteStatus,
	opts: { next?: string | null; attemptId?: string | null }
): string {
	const { next } = opts;
	switch (status) {
		case 'passed':
			return afterVerified(next);
		case 'failed':
			return verifyAgePath('declined', { next });
		case 'pending':
			return verifyAgePath('pending', { next, attemptId: opts.attemptId ?? undefined });
		case 'expired':
			return verifyAgePath('expired', { next });
		case 'error':
		case 'unavailable':
		case 'invalid':
			return verifyAgePath('error', { next });
	}
}

/** "Check again" for a pending result: the same callback, re-run. */
export function retryCallbackPath(
	providerId: string,
	attemptId: string | null,
	next: string | null | undefined
): string | null {
	return isAttemptId(attemptId) ? callbackPath(providerId, attemptId, next) : null;
}

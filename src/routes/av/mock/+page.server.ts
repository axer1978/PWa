import { error, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { mockKey } from '$lib/server/av';
import { parseMockReturnUrl, signedMockCallback, type MockOutcome } from '$lib/server/av/mock';
import { isAttemptId } from '$lib/server/av/service';
import { getDb } from '$lib/server/db';
import { avAttempts } from '$lib/server/db/schema';
import { getEnv } from '$lib/server/env';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

// Development stand-in for the provider's hosted page (AV_PROVIDER=mock only;
// 404 otherwise). Signed in, and only for the visitor's own open attempt: the
// signed outcome it hands back is bound to that attempt and user.

async function ownAttempt(event: Pick<RequestEvent, 'locals'>, attemptId: unknown) {
	const env = getEnv();
	if (env.AV_PROVIDER !== 'mock') error(404, 'Not found');
	if (!isAttemptId(attemptId)) error(404, 'Not found');
	const [attempt] = await getDb()
		.select({
			id: avAttempts.id,
			userId: avAttempts.userId,
			provider: avAttempts.provider,
			state: avAttempts.state
		})
		.from(avAttempts)
		.where(eq(avAttempts.id, attemptId));
	// Someone else's attempt looks exactly like a missing one.
	if (!attempt || attempt.provider !== 'mock' || attempt.userId !== event.locals.user!.id) {
		error(404, 'Not found');
	}
	return { env, attempt };
}

export const load: PageServerLoad = async (event) => {
	event.setHeaders({ 'cache-control': 'no-store' });
	const { url } = event;
	const { env, attempt } = await ownAttempt(event, url.searchParams.get('attempt'));
	const returnUrl = parseMockReturnUrl(url.searchParams.get('return'), env.ORIGIN, attempt.id);
	if (!returnUrl) error(400, 'Invalid return address');
	return { attemptId: attempt.id, returnUrl, open: attempt.state === 'started' };
};

/** Plays the provider's verdict: back to our callback with the outcome signed. */
async function decide(event: RequestEvent, outcome: MockOutcome) {
	const form = await event.request.formData();
	const { env, attempt } = await ownAttempt(event, form.get('attempt'));
	const returnUrl = parseMockReturnUrl(form.get('return'), env.ORIGIN, attempt.id);
	if (!returnUrl) error(400, 'Invalid return address');
	redirect(
		303,
		signedMockCallback(mockKey(env), returnUrl, {
			attemptId: attempt.id,
			userId: attempt.userId,
			outcome
		})
	);
}

export const actions: Actions = {
	approve: (event) => decide(event, 'approve'),
	decline: (event) => decide(event, 'decline')
};

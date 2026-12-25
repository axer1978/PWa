import { error, redirect } from '@sveltejs/kit';
import { safeNext } from '$lib/server/access';
import { getAvProvider } from '$lib/server/av';
import { callbackRedirect } from '$lib/server/av/redirects';
import { completeVerification } from '$lib/server/av/service';
import { getDb } from '$lib/server/db';
import { getEnv } from '$lib/server/env';
import type { RequestHandler } from './$types';

// Where the provider sends the browser back (signed in; see access.ts). The
// attempt id and `next` come from the URL we gave the provider; the outcome is
// decided by the provider (signature or server-to-server), never by the URL.
export const GET: RequestHandler = async ({ params, url, request, locals }) => {
	const env = getEnv();
	if (env.AV_PROVIDER === 'off' || params.provider !== env.AV_PROVIDER) error(404, 'Not found');

	const attemptId = url.searchParams.get('attempt');
	const { status } = await completeVerification(getDb(), {
		provider: getAvProvider(env),
		attemptId,
		// The gate guarantees a user here.
		user: locals.user!,
		url,
		request
	});
	redirect(
		303,
		callbackRedirect(status, { next: safeNext(url.searchParams.get('next')), attemptId })
	);
};

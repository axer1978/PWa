import { fail, redirect } from '@sveltejs/kit';
import { safeNext } from '$lib/server/access';
import { newVisitors } from '$lib/server/auth/limits';
import { createSession } from '$lib/server/auth/session';
import { createVisitor } from '$lib/server/auth/visitor';
import { setSessionCookie } from '$lib/server/hooks';
import { clientKey } from '$lib/server/rate-limit';
import { getAvProvider } from '$lib/server/av';
import { afterVerified, retryCallbackPath } from '$lib/server/av/redirects';
import { ATTEMPTS_PER_HOUR, beginVerification, confirmAdult } from '$lib/server/av/service';
import { needsAgeProvider } from '$lib/server/config/env-schema';
import { getDb } from '$lib/server/db';
import { getEnv } from '$lib/server/env';
import type { Actions, PageServerLoad } from './$types';

// Most visitors just confirm that they're adults. Only those in AGE_CHECK_COUNTRIES
// go to the outside provider.
//
// Public: this is the front door. Verified visitors are bounced on to where they
// were going.
// `next` travels through the provider's hosted page and back via the callback URL.

/** Outcomes the callback reports through ?result=… (anything else is ignored). */
const RESULTS = ['declined', 'error', 'expired', 'pending'] as const;

export const load: PageServerLoad = ({ locals, url, setHeaders }) => {
	setHeaders({ 'cache-control': 'no-store' });
	const user = locals.user;
	const next = safeNext(url.searchParams.get('next')) ?? null;
	if (user?.avVerified) redirect(303, afterVerified(next));

	const raw = url.searchParams.get('result');
	const result = RESULTS.find((r) => r === raw) ?? null;
	const env = getEnv();
	return {
		signedIn: user !== null,
		next,
		result,
		provider: needsAgeProvider(env, locals.country),
		// "Check again" re-runs the callback, which re-checks that the attempt is this user's.
		retryUrl:
			result === 'pending'
				? retryCallbackPath(env.AV_PROVIDER, url.searchParams.get('attempt'), next)
				: null,
		simulated: env.AV_PROVIDER === 'mock',
		attemptsPerHour: ATTEMPTS_PER_HOUR
	};
};

export const actions: Actions = {
	default: async ({ locals, request, cookies, getClientAddress }) => {
		const form = await request.formData();
		const next = safeNext(String(form.get('next') ?? '')) ?? null;
		if (locals.user?.avVerified) redirect(303, afterVerified(next));

		const env = getEnv();
		const db = getDb();
		let user: { id: string } | null = locals.user;
		if (!user) {
			// First visit: an account without a name, tied to this browser.
			if (!newVisitors().hit(clientKey(getClientAddress()))) {
				return fail(429, { error: 'rate_limited' as const });
			}
			user = await createVisitor(db);
			const session = await createSession(db, user.id, { ttlDays: env.SESSION_TTL_DAYS });
			setSessionCookie(cookies, session.token, session.expiresAt);
		}
		if (!needsAgeProvider(env, locals.country)) {
			await confirmAdult(db, user.id);
			redirect(303, afterVerified(next));
		}
		const started = await beginVerification(db, user, getAvProvider(env), {
			origin: env.ORIGIN,
			next
		});
		if (started.ok) redirect(303, started.redirectUrl);
		if (started.reason === 'already_verified') redirect(303, afterVerified(next));
		return fail(started.reason === 'rate_limited' ? 429 : 502, { error: started.reason });
	}
};

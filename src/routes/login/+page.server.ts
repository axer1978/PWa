import { error, fail, redirect } from '@sveltejs/kit';
import { safeNext } from '$lib/server/access';
import { maskEmail, normalizeEmail } from '$lib/server/auth/email-address';
import { createMagicLink, discardMagicLink } from '$lib/server/auth/magic-link';
import { getDb } from '$lib/server/db';
import { getEmailSender } from '$lib/server/email';
import { magicLinkEmail } from '$lib/server/email/templates';
import { getEnv } from '$lib/server/env';
import { describeMailError } from '$lib/server/log';
import { clientKey } from '$lib/server/rate-limit';
import { signInTries } from '$lib/server/auth/limits';
import { createSession, deleteSession, SESSION_COOKIE } from '$lib/server/auth/session';
import { userForCode } from '$lib/server/auth/visitor';
import { setSessionCookie } from '$lib/server/hooks';
import type { Actions, PageServerLoad } from './$types';

// The way back in, on another device or after clearing the browser. New visitors
// never need this page: they start at /verify-age.

export const load: PageServerLoad = ({ locals, url }) => ({
	next: safeNext(url.searchParams.get('next')) ?? null,
	/** Whether sign-in links by email are offered too. */
	email: getEnv().EMAIL_TRANSPORT !== 'off',
	signedIn: locals.user !== null
});

export const actions: Actions = {
	code: async ({ request, cookies, getClientAddress }) => {
		const form = await request.formData();
		if (!signInTries().hit(clientKey(getClientAddress()))) {
			return fail(429, { error: 'rate_limited' as const });
		}
		const db = getDb();
		const user = await userForCode(db, form.get('code'));
		if (!user) return fail(400, { error: 'code' as const });

		await deleteSession(db, cookies.get(SESSION_COOKIE));
		const session = await createSession(db, user.id, { ttlDays: getEnv().SESSION_TTL_DAYS });
		setSessionCookie(cookies, session.token, session.expiresAt);
		// The gate asks for the 18+ step on the way if it is still missing.
		redirect(303, safeNext(String(form.get('next') ?? '')) ?? '/library');
	},

	email: async ({ request, getClientAddress }) => {
		const env = getEnv();
		if (env.EMAIL_TRANSPORT === 'off') error(404, 'Not found');
		const form = await request.formData();
		const raw = String(form.get('email') ?? '').slice(0, 320);
		const next = safeNext(String(form.get('next') ?? ''));
		const email = normalizeEmail(raw);
		if (!email) return fail(400, { email: raw, error: 'invalid' as const });

		if (!signInTries().hit(clientKey(getClientAddress()))) {
			return fail(429, { email, error: 'rate_limited' as const });
		}

		const link = await createMagicLink(getDb(), email, { ttlMinutes: env.MAGIC_LINK_TTL_MINUTES });
		if (!link.ok) return fail(429, { email, error: 'rate_limited' as const });

		const url = new URL('/auth/verify', env.ORIGIN);
		url.searchParams.set('token', link.token);
		if (next) url.searchParams.set('next', next);

		try {
			await getEmailSender(env).send(magicLinkEmail(email, url.href, env.MAGIC_LINK_TTL_MINUTES));
		} catch (e) {
			console.error(`[auth] sign-in email to ${maskEmail(email)} failed: ${describeMailError(e)}`);
			await discardMagicLink(getDb(), link.token);
			return fail(502, { email, error: 'send_failed' as const });
		}
		return { sent: true as const, email, ttlMinutes: env.MAGIC_LINK_TTL_MINUTES };
	}
};

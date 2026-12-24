import { fail, redirect } from '@sveltejs/kit';
import { deleteAccount } from '$lib/server/account';
import { SESSION_COOKIE } from '$lib/server/auth/session';
import { getDb } from '$lib/server/db';
import type { Actions } from './$types';

export const actions: Actions = {
	default: async ({ locals, request, cookies }) => {
		const form = await request.formData();
		if (form.get('confirm') !== 'yes') return fail(400, { problem: 'unconfirmed' as const });
		const result = await deleteAccount(getDb(), locals.user!.id);
		if (result === 'subscription_active') {
			return fail(409, { problem: 'subscription_active' as const });
		}
		cookies.delete(SESSION_COOKIE, { path: '/' });
		redirect(303, '/');
	}
};

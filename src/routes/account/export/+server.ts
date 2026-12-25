import { error, json } from '@sveltejs/kit';
import { exportAccount } from '$lib/server/account';
import { chatKey } from '$lib/server/chat';
import { getDb } from '$lib/server/db';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals }) => {
	const data = await exportAccount(getDb(), locals.user!.id, chatKey());
	if (!data) error(404, 'Not found');
	return json(data, {
		headers: {
			'cache-control': 'private, no-store',
			'content-disposition': 'attachment; filename="account-data.json"'
		}
	});
};

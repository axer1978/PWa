import { error, json } from '@sveltejs/kit';
import { getAvProvider } from '$lib/server/av';
import { handleYotiNotification } from '$lib/server/av/notifications';
import { getDb } from '$lib/server/db';
import { getEnv } from '$lib/server/env';
import type { RequestHandler } from './$types';

// Server-to-server and unauthenticated by session: the notification's own
// signature is the authorisation (notifications.ts). Only Yoti sends them.
export const POST: RequestHandler = async ({ params, request, url }) => {
	const env = getEnv();
	if (params.provider !== 'yoti' || env.AV_PROVIDER !== 'yoti') error(404, 'Not found');
	const reply = await handleYotiNotification(getDb(), getAvProvider(env), request, { url });
	return json(reply.body, { status: reply.status, headers: { 'cache-control': 'no-store' } });
};

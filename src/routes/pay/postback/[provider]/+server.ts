import { error } from '@sveltejs/kit';
import { getDb } from '$lib/server/db';
import { getPaymentProvider } from '$lib/server/payments';
import { processPostback } from '$lib/server/payments/postback';
import type { RequestHandler } from './$types';

// Server-to-server: authorised by the processor's signature, never by a session.
const handler: RequestHandler = ({ params, request }) => {
	const provider = getPaymentProvider();
	if (params.provider !== provider.id) error(404, 'Not found');
	return processPostback(getDb(), provider, request);
};

export const GET = handler;
export const POST = handler;

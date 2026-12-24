import { json } from '@sveltejs/kit';
import type { Db } from '../db';
import { applyPaymentEvent, type ApplyOptions } from './apply';
import { PostbackFormatError } from './params';
import { PostbackSignatureError, type PaymentProvider, type PostbackResult } from './types';

// One pipeline for every postback, real or simulated: verify → apply each event
// (idempotent, transactional) → the processor's exact acknowledgement. Nothing
// is stored unless the signature checks out. If applying fails, the error
// propagates (500) and the processor retries later, which is safe because
// applying is idempotent.

const noStore = { 'cache-control': 'no-store' };

export async function processPostback(
	db: Db,
	provider: PaymentProvider,
	request: Request,
	opts: ApplyOptions = {}
): Promise<Response> {
	let result: PostbackResult;
	try {
		result = await provider.handlePostback(request);
	} catch (e) {
		if (e instanceof PostbackSignatureError) {
			console.warn(`[payments] ${provider.id} postback rejected: ${e.message}`);
			return json({ error: 'invalid_signature' }, { status: 403, headers: noStore });
		}
		if (e instanceof PostbackFormatError) {
			console.warn(`[payments] ${provider.id} postback malformed: ${e.message}`);
			return json({ error: 'bad_request' }, { status: 400, headers: noStore });
		}
		throw e;
	}
	for (const event of result.events) await applyPaymentEvent(db, event, opts);
	return result.ack();
}

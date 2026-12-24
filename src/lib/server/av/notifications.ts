import type { Db } from '../db';
import { completeFromNotification } from './service';
import type { AgeVerificationProvider } from './types';
import { verifyYotiNotification } from './yoti';

// Yoti POSTs a signed notification for each age-check attempt. It's a nudge,
// not a verdict: once its signature checks out, the attempt it names is
// completed exactly like a returning browser, with the outcome fetched from
// Yoti's API. That finishes checks for people who close the tab before Yoti
// sends them back. Yoti retries until it gets a 200, so anything we'll never
// act on is acknowledged too, and only transient failures ask for a retry.

/** Notifications are small JSON documents; refuse anything larger unread. */
export const MAX_NOTIFICATION_BYTES = 64 * 1024;

export interface NotificationReply {
	status: 200 | 400 | 401 | 413 | 503;
	body: { ok: true } | { error: string };
}

export async function handleYotiNotification(
	db: Db,
	provider: AgeVerificationProvider,
	request: Request,
	opts: { url: URL; publicKey?: string; now?: Date }
): Promise<NotificationReply> {
	const declared = Number(request.headers.get('content-length') ?? '0');
	if (declared > MAX_NOTIFICATION_BYTES) return { status: 413, body: { error: 'too_large' } };
	const text = await request.text();
	if (text.length > MAX_NOTIFICATION_BYTES) return { status: 413, body: { error: 'too_large' } };

	let body: unknown;
	try {
		body = JSON.parse(text);
	} catch {
		return { status: 400, body: { error: 'invalid_json' } };
	}
	const notice = verifyYotiNotification(body, opts.publicKey);
	if (!notice) return { status: 401, body: { error: 'invalid_signature' } };

	const { status } = await completeFromNotification(db, {
		provider,
		providerRef: notice.sessionId,
		url: opts.url,
		request,
		now: opts.now
	});
	// Unknown sessions, settled attempts and "not passed yet" are all final for
	// this notification; only a provider outage is worth a redelivery.
	if (status === 'unavailable') return { status: 503, body: { error: 'provider_unavailable' } };
	return { status: 200, body: { ok: true } };
}

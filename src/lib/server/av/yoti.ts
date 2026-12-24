import { constants, verify } from 'node:crypto';
import { z } from 'zod';
import { AvPendingError, AvProviderError, AvSessionExpiredError } from './errors';
import { AvCallbackError, type AgeVerificationProvider } from './types';

// Yoti Age Verification (hosted flow), per developers.yoti.com/age-verification
// (checked 2026-10-24; see ASSUMPTIONS.md V-02):
// - POST {base}/sessions creates a session (headers: Authorization: Bearer <API key>,
//   Yoti-SDK-Id, Content-Type: application/json) and answers { id, status, expires_at }.
// - The browser goes to {hosted}?sessionId=<id>&sdkId=<sdk id>; Yoti sends it back to
//   callback.url (auto: true), or to cancel_url when the person opts out.
// - GET {base}/sessions/<id>/result gives the outcome (status COMPLETE | FAIL | ERROR |
//   CANCELLED | EXPIRED | PENDING | IN_PROGRESS; more may be added).
// - Notifications are POSTed to notification_url, signed with RSA-PSS SHA-256.
// The outcome always comes from the result endpoint, server-to-server. Nothing
// the browser brings back (query parameters, Yoti's appended sessionId) is read.

export interface YotiConfig {
	sdkId: string;
	apiKey: string;
	/** e.g. https://age.yoti.com/api/v1 (sandbox: https://age.yoti.com/sandbox/api/v1). */
	baseUrl: string;
	/** The hosted page, e.g. https://age.yoti.com. */
	hostedUrl: string;
	/** Minimum age, applied to every method. */
	threshold: number;
	/** How long the Yoti session stays usable; matches our attempt lifetime. */
	ttlSeconds: number;
	/** Where Yoti POSTs signed notifications. Yoti requires HTTPS, so it's omitted on http origins. */
	notificationUrl?: string;
	fetch?: typeof fetch;
	timeoutMs?: number;
}

/** Marks the cancel_url, so a person who backs out isn't told their check is "still processing". */
const CANCELLED_PARAM = 'cancelled';

const CreatedSession = z.object({ id: z.string().min(1).max(128) });

const SessionResult = z.object({
	id: z.string().nullish(),
	status: z.string(),
	type: z.string().nullish(),
	age: z.number().nullish(),
	reference_id: z.string().nullish()
});
type SessionResult = z.infer<typeof SessionResult>;

function describe(e: unknown): string {
	if (e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError'))
		return 'timeout';
	return 'network error';
}

/** Pure: maps a result to verified true/false, or throws for "no outcome yet". */
export function yotiOutcome(
	result: SessionResult,
	opts: { threshold: number; cancelled: boolean }
) {
	switch (result.status) {
		case 'COMPLETE':
			// We only ever create OVER sessions at our threshold; anything else is not a pass.
			if (result.type != null && result.type !== 'OVER') return false;
			if (result.age != null && result.age < opts.threshold) return false;
			return true;
		case 'FAIL':
		case 'CANCELLED':
			return false;
		case 'ERROR':
			// No age could be established (e.g. a document judged not genuine): the
			// check didn't pass, and the person can try again.
			return false;
		case 'PENDING':
		case 'IN_PROGRESS':
			// Coming back through cancel_url before any result means they opted out.
			if (opts.cancelled) return false;
			throw new AvPendingError('Yoti result not ready');
		case 'EXPIRED':
			throw new AvSessionExpiredError('Yoti session expired');
		default:
			// Yoti may add statuses; an unknown one is never treated as a pass.
			throw new AvProviderError(`unknown Yoti session status ${JSON.stringify(result.status)}`);
	}
}

export function createYotiProvider(cfg: YotiConfig): AgeVerificationProvider {
	const doFetch = cfg.fetch ?? fetch;
	const timeoutMs = cfg.timeoutMs ?? 10_000;
	const base = cfg.baseUrl.replace(/\/+$/, '');
	const headers = {
		Authorization: `Bearer ${cfg.apiKey}`,
		'Yoti-SDK-Id': cfg.sdkId,
		'Content-Type': 'application/json'
	};

	/** `label` names the call in errors and logs, which never carry session ids. */
	async function call(
		label: string,
		path: string,
		init: { method: 'GET' | 'POST'; body?: string }
	) {
		let res: Response;
		try {
			res = await doFetch(`${base}${path}`, {
				...init,
				headers,
				signal: AbortSignal.timeout(timeoutMs)
			});
		} catch (e) {
			throw new AvProviderError(`Yoti ${label}: ${describe(e)}`, { cause: e });
		}
		if (!res.ok) throw new AvProviderError(`Yoti ${label}: HTTP ${res.status}`);
		try {
			return (await res.json()) as unknown;
		} catch (e) {
			throw new AvProviderError(`Yoti ${label}: invalid JSON`, { cause: e });
		}
	}

	return {
		id: 'yoti',
		formActionOrigins: [new URL(cfg.hostedUrl).origin],

		async startVerification({ attemptId, returnUrl }) {
			const cancelUrl = new URL(returnUrl);
			cancelUrl.searchParams.set(CANCELLED_PARAM, '1');
			const method = { allowed: true, threshold: cfg.threshold };
			const body = {
				type: 'OVER',
				ttl: cfg.ttlSeconds,
				// Ties Yoti's session to our attempt; no personal data (Yoti's advice).
				reference_id: attemptId,
				callback: { url: returnUrl, auto: true },
				cancel_url: cancelUrl.href,
				...(cfg.notificationUrl ? { notification_url: cfg.notificationUrl } : {}),
				// Holds the person on Yoti's page until every method has a result, so
				// async checks (documents) are usually final when they come back.
				synchronous_checks: true,
				age_estimation: { ...method, level: 'PASSIVE' },
				digital_id: method,
				doc_scan: { ...method, authenticity: 'AUTO', level: 'PASSIVE' }
			};
			const parsed = CreatedSession.safeParse(
				await call('create session', '/sessions', { method: 'POST', body: JSON.stringify(body) })
			);
			if (!parsed.success) throw new AvProviderError('Yoti session response has no id');

			const redirect = new URL(cfg.hostedUrl);
			redirect.searchParams.set('sessionId', parsed.data.id);
			redirect.searchParams.set('sdkId', cfg.sdkId);
			return { redirectUrl: redirect.href, providerRef: parsed.data.id };
		},

		async handleCallback({ url, attempt }) {
			// The session id comes from our own row, never from the returning URL.
			if (!attempt.providerRef) throw new AvCallbackError('attempt has no Yoti session');
			const parsed = SessionResult.safeParse(
				await call(
					'session result',
					`/sessions/${encodeURIComponent(attempt.providerRef)}/result`,
					{
						method: 'GET'
					}
				)
			);
			if (!parsed.success) throw new AvProviderError('Yoti result has an unexpected shape');
			const result = parsed.data;
			if (result.id != null && result.id !== attempt.providerRef) {
				throw new AvProviderError('Yoti returned a different session');
			}
			if (result.reference_id != null && result.reference_id !== attempt.id) {
				throw new AvCallbackError('Yoti session belongs to another attempt');
			}
			const verified = yotiOutcome(result, {
				threshold: cfg.threshold,
				cancelled: url.searchParams.get(CANCELLED_PARAM) === '1'
			});
			return { verified, providerRef: attempt.providerRef };
		}
	};
}

/**
 * Yoti's Age Verification notification public key (RSA 3072), as published at
 * developers.yoti.com/age-verification/notifications. A public key, not a secret.
 */
export const YOTI_NOTIFICATION_PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEAune8+8vPz/pQD6IzdWvX
Q66nh/RcywopCI01Wjo6i7vlH2iVOP1oCkgbObe12iMmVXKRiXgMNT6aXIGe6Ggw
dodzAmt3vT1fmrgub7Of6MgJ56ri2uH1O54DTjbnEbEcLXX13teOusZavntrkNpp
x1c8L0Ol41mRvImJeMHM6I16rLhqB/w1m7USMvof/K6GaP+VmmciZTPyZ6IsXxvB
k0ZoqWqrt2xENlg4O6LXMo7eHEiG+edm9uDpbZK1RhiCd6hyDZ/t4bBQNg4misFF
WezQSiUlPwBLRg1AJ3CNrtBzs49BZ30U7WSPUS0Gsq1lhhDtUtJUt4CdkDAfkVY6
2C6aaqKV940GcPFN7MjOeFus3VNJE3zyHVLT8DStuLMXHY+gQBGFOyxN6heZbm7a
Sl9fi7VXlDTlv1jpk4DFMQYF2fpAyomm95GavhllJnDxC2t8ebu0O23B88hPGI3K
kyLtPA8ie6UNmwNqLYpOEN/pwayYw75FcENBDxnWhoe9AgMBAAE=
-----END PUBLIC KEY-----
`;

/**
 * Verifies a notification body as Yoti documents it: drop `sequence_number`
 * and `signature`, JSON-serialise the rest in its original key order with all
 * whitespace removed, then check the base64 signature with RSA-PSS SHA-256.
 * Returns the Yoti session id (`session_key`) only for a genuine notification.
 */
export function verifyYotiNotification(
	body: unknown,
	publicKey: string = YOTI_NOTIFICATION_PUBLIC_KEY
): { sessionId: string } | null {
	if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
	const { sequence_number: _sequence, signature, ...payload } = body as Record<string, unknown>;
	if (typeof signature !== 'string' || signature.length === 0 || signature.length > 4096) {
		return null;
	}
	let genuine: boolean;
	try {
		genuine = verify(
			'sha256',
			Buffer.from(JSON.stringify(payload).replace(/\s/g, ''), 'utf8'),
			{ key: publicKey, padding: constants.RSA_PKCS1_PSS_PADDING },
			Buffer.from(signature, 'base64')
		);
	} catch {
		return null;
	}
	if (!genuine) return null;
	const sessionId = payload.session_key;
	if (typeof sessionId !== 'string' || sessionId.length === 0 || sessionId.length > 128) {
		return null;
	}
	return { sessionId };
}

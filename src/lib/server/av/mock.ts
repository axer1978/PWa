import { hmacBase64Url, safeEqual } from '../crypto';
import { AvCallbackError, type AgeVerificationProvider } from './types';

// Development stand-in for a hosted age-check page (refused at boot outside
// development/test; see env-schema.ts). /av/mock plays the provider: the
// developer picks an outcome, and the page sends the browser back to our
// callback with that outcome signed. The signature covers attempt, user,
// outcome and expiry, so a callback URL can't be edited, reused for another
// attempt or account, or replayed after it expires.

export const MOCK_OUTCOMES = ['approve', 'decline'] as const;
export type MockOutcome = (typeof MOCK_OUTCOMES)[number];

/** How long a signed outcome stays usable. */
export const MOCK_OUTCOME_TTL_MS = 5 * 60_000;

/** The mock's hosted page, and its callback, relative to the app origin. */
export const MOCK_PAGE_PATH = '/av/mock';
export const MOCK_CALLBACK_PATH = '/av/callback/mock';

export function isMockOutcome(value: unknown): value is MockOutcome {
	return MOCK_OUTCOMES.includes(value as MockOutcome);
}

function signature(
	key: Buffer,
	attemptId: string,
	userId: string,
	outcome: MockOutcome,
	exp: string
): string {
	return hmacBase64Url(key, `${attemptId}|${userId}|${outcome}|${exp}`);
}

/**
 * The callback URL the mock page sends the browser to: the return URL it was
 * given, plus the outcome, its expiry and the signature over both.
 */
export function signedMockCallback(
	key: Buffer,
	returnUrl: string,
	input: { attemptId: string; userId: string; outcome: MockOutcome; now?: number }
): string {
	const exp = String((input.now ?? Date.now()) + MOCK_OUTCOME_TTL_MS);
	const url = new URL(returnUrl);
	url.searchParams.set('outcome', input.outcome);
	url.searchParams.set('exp', exp);
	url.searchParams.set('sig', signature(key, input.attemptId, input.userId, input.outcome, exp));
	return url.href;
}

/**
 * Accepts only the return URL the service built for this attempt: our own
 * origin, the mock callback path, the same attempt id, and nothing but `next`
 * besides. Anything else would make the mock page an open redirect.
 */
export function parseMockReturnUrl(raw: unknown, origin: string, attemptId: string): string | null {
	if (typeof raw !== 'string' || raw.length > 2048) return null;
	let url: URL;
	try {
		url = new URL(raw);
	} catch {
		return null;
	}
	if (url.origin !== new URL(origin).origin || url.pathname !== MOCK_CALLBACK_PATH) return null;
	if (url.username || url.password || url.hash) return null;
	if (url.searchParams.get('attempt') !== attemptId) return null;
	for (const key of url.searchParams.keys()) {
		if (key !== 'attempt' && key !== 'next') return null;
	}
	return url.href;
}

export function createMockProvider(opts: {
	/** deriveKey(APP_SECRET, 'av-mock'): never the root secret itself. */
	key: Buffer;
	now?: () => number;
}): AgeVerificationProvider {
	const now = opts.now ?? Date.now;
	return {
		id: 'mock',
		// The mock page is on our own origin, which form-action already allows.
		formActionOrigins: [],

		async startVerification({ attemptId, returnUrl }) {
			const url = new URL(MOCK_PAGE_PATH, returnUrl);
			url.searchParams.set('attempt', attemptId);
			url.searchParams.set('return', returnUrl);
			return { redirectUrl: url.pathname + url.search, providerRef: `mock-${attemptId}` };
		},

		async handleCallback({ url, attempt }) {
			const outcome = url.searchParams.get('outcome');
			const exp = url.searchParams.get('exp');
			const sig = url.searchParams.get('sig');
			if (!isMockOutcome(outcome) || !exp || !/^\d{1,15}$/.test(exp) || !sig) {
				throw new AvCallbackError('malformed mock callback');
			}
			if (!safeEqual(sig, signature(opts.key, attempt.id, attempt.userId, outcome, exp))) {
				throw new AvCallbackError('mock callback signature mismatch');
			}
			const expiresAt = Number(exp);
			const t = now();
			if (expiresAt <= t) throw new AvCallbackError('mock callback expired');
			// Only reachable with a signature made for a longer lifetime than we issue.
			if (expiresAt > t + MOCK_OUTCOME_TTL_MS) {
				throw new AvCallbackError('mock callback expiry too far ahead');
			}
			return {
				verified: outcome === 'approve',
				providerRef: attempt.providerRef ?? `mock-${attempt.id}`
			};
		}
	};
}

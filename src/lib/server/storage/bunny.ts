import { createHmac } from 'node:crypto';
import { expiresAt } from './local';
import { clipFileName, type SignInput, type StorageAdapter } from './types';

// Bunny CDN token authentication (the pull zone's HMAC-SHA256 tokens), ported
// from Bunny's reference signer and checked against its published test vectors
// (tests/unit/delivery-bunny.test.ts; sources in the delivery assumptions):
//
//   token = "HS256-" + base64url(HMAC-SHA256(key, path + expires + signingData))
//   url   = origin + path + "?token=" + token + ["&" + urlData] + "&expires=" + expires
//
// signingData is the token parameters sorted by name as raw "k=v" pairs joined
// by "&"; urlData is the same with URL-encoded values. Tokens are never locked
// to an IP: the CDN sees IPv4 only (Bunny disables IPv6 with token auth) while
// the app may see the listener's IPv6, so IP-locked URLs would fail to play.

export interface BunnySignInput {
	/** Absolute CDN URL of the file, without a query string. */
	url: string;
	securityKey: string;
	/** Epoch seconds. */
	expires: number;
	/** Token parameters the CDN enforces, e.g. token_countries_blocked. */
	params?: Record<string, string>;
}

export function signBunnyUrl({ url, securityKey, expires, params = {} }: BunnySignInput): string {
	const parsed = new URL(url);
	if (parsed.search) throw new Error('signBunnyUrl: the URL must not have a query string');

	const sorted = Object.entries(params).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
	const signingData = sorted.map(([k, v]) => `${k}=${v}`).join('&');
	const urlData = sorted.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');

	const hmac = createHmac('sha256', securityKey);
	hmac.update(parsed.pathname);
	hmac.update(String(expires));
	hmac.update(signingData);
	const token = `HS256-${hmac.digest('base64url')}`;

	const extra = urlData ? `&${urlData}` : '';
	return `${parsed.origin}${parsed.pathname}?token=${token}${extra}&expires=${expires}`;
}

export function createBunnyStorage(opts: {
	/** BUNNY_PULL_ZONE_URL; only its origin is used. */
	pullZoneUrl: string;
	tokenKey: string;
	/** BUNNY_PATH_PREFIX, e.g. "/audio" ("" for the zone root). */
	pathPrefix: string;
	/**
	 * BLOCKED_COUNTRIES, enforced again at the edge (Bunny's own geo lookup), so a
	 * URL copied out of the app doesn't play in a blocked country either.
	 */
	countriesBlocked?: readonly string[];
}): StorageAdapter {
	const origin = new URL(opts.pullZoneUrl).origin;
	const params: Record<string, string> = opts.countriesBlocked?.length
		? { token_countries_blocked: opts.countriesBlocked.join(',') }
		: {};
	return {
		id: 'bunny',
		mediaOrigins: [origin],
		signedUrl({ clipId, format, ttlSeconds, now = new Date() }: SignInput): string {
			return signBunnyUrl({
				url: `${origin}${opts.pathPrefix}/${clipFileName(clipId, format)}`,
				securityKey: opts.tokenKey,
				expires: expiresAt(now, ttlSeconds),
				params
			});
		}
	};
}

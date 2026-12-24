import { describe, expect, it } from 'vitest';
import { parseEnv } from '../../src/lib/server/config/env-schema';
import { getStorage } from '../../src/lib/server/storage';
import { createBunnyStorage, signBunnyUrl } from '../../src/lib/server/storage/bunny';

// Official test vectors from Bunny's reference signers:
// github.com/BunnyWay/BunnyCDN.TokenAuthentication, e2e/inputs.json + e2e/vectors.json
// (key "SecurityKey", expires 1598024587, host https://token-tester.b-cdn.net).
const KEY = 'SecurityKey';
const EXPIRES = 1598024587;
const HOST = 'https://token-tester.b-cdn.net';

describe('Bunny token signer reproduces the official vectors', () => {
	it.each([
		[
			'plain',
			{},
			`${HOST}/300kb.jpg?token=HS256-o10JRWlsAItyAsdKS6jJKjabHN4FrFsplDHPV1idcX4&expires=1598024587`
		],
		[
			'countries_only',
			{ token_countries: 'CA,US' },
			`${HOST}/300kb.jpg?token=HS256-i5s3Uv7mnrFfN5nznwU2BxhILpnipYeE18TapV0WNFM&token_countries=CA%2CUS&expires=1598024587`
		],
		[
			'blocked_only',
			{ token_countries_blocked: 'RU,CN' },
			`${HOST}/300kb.jpg?token=HS256-JS8dSuBSjSH-W2-xhdkCPC36-2rlxfDCQJjlNMPqKZQ&token_countries_blocked=RU%2CCN&expires=1598024587`
		],
		[
			'limit_only',
			{ limit: '1000' },
			`${HOST}/300kb.jpg?token=HS256-DAVapqNNED3Z7JkjRTYX0UOIHNtbHEuuhRNEc4A7mMQ&limit=1000&expires=1598024587`
		],
		[
			'ignore_params',
			{ token_ignore_params: 'true' },
			`${HOST}/300kb.jpg?token=HS256-1lwWBD_c1IAGSj1UKPoxreu8ePDQ-Z9FoWLcRn_RRH0&token_ignore_params=true&expires=1598024587`
		]
	])('%s', (_name, params, expected) => {
		expect(
			signBunnyUrl({ url: `${HOST}/300kb.jpg`, securityKey: KEY, expires: EXPIRES, params })
		).toBe(expected);
	});

	it('refuses a URL that already has a query string (it would be signed wrongly)', () => {
		expect(() =>
			signBunnyUrl({ url: `${HOST}/a.opus?x=1`, securityKey: KEY, expires: EXPIRES })
		).toThrow();
	});
});

describe('Bunny storage adapter', () => {
	const now = new Date('2026-10-24T12:00:00Z');
	const exp = Math.floor(now.getTime() / 1000) + 600;

	it('signs <prefix>/<clipId>.<ext> on the pull zone with the TTL as expiry', () => {
		const storage = createBunnyStorage({
			pullZoneUrl: 'https://cdn.example.b-cdn.net/ignored/path',
			tokenKey: KEY,
			pathPrefix: '/audio'
		});
		expect(storage.id).toBe('bunny');
		expect(storage.mediaOrigins).toEqual(['https://cdn.example.b-cdn.net']);

		const url = storage.signedUrl({
			clipId: 'demo-free-intro',
			format: 'opus',
			userId: '00000000-0000-4000-8000-000000000000',
			ttlSeconds: 600,
			now
		});
		expect(url).toBe(
			signBunnyUrl({
				url: 'https://cdn.example.b-cdn.net/audio/demo-free-intro.opus',
				securityKey: KEY,
				expires: exp
			})
		);
		const parsed = new URL(url);
		expect(parsed.pathname).toBe('/audio/demo-free-intro.opus');
		expect(parsed.searchParams.get('expires')).toBe(String(exp));
		expect(parsed.searchParams.get('token')).toMatch(/^HS256-[A-Za-z0-9_-]{43}$/);
	});

	it('also blocks the configured countries at the edge', () => {
		const storage = createBunnyStorage({
			pullZoneUrl: 'https://cdn.example.b-cdn.net',
			tokenKey: KEY,
			pathPrefix: '',
			countriesBlocked: ['AA', 'BB']
		});
		const url = new URL(
			storage.signedUrl({ clipId: 'x', format: 'm4a', userId: 'u', ttlSeconds: 60, now })
		);
		expect(url.pathname).toBe('/x.m4a');
		expect(url.searchParams.get('token_countries_blocked')).toBe('AA,BB');
	});

	it('rejects clip ids that could form a path', () => {
		const storage = createBunnyStorage({
			pullZoneUrl: 'https://cdn.example.b-cdn.net',
			tokenKey: KEY,
			pathPrefix: '/audio'
		});
		for (const clipId of ['../secret', 'a/b', 'A', '']) {
			expect(() =>
				storage.signedUrl({ clipId, format: 'opus', userId: 'u', ttlSeconds: 60, now })
			).toThrow(/invalid clip id/);
		}
	});
});

describe('getStorage', () => {
	const base = {
		APP_ENV: 'test',
		ORIGIN: 'http://localhost:4173',
		DATABASE_URL: 'postgres://x@y/z',
		SMTP_URL: 'smtp://mailpit:1025',
		APP_SECRET: 'x'.repeat(32)
	};

	it('picks the driver from STORAGE_DRIVER and reuses one adapter per env', () => {
		const local = parseEnv(base);
		expect(getStorage(local).id).toBe('local');
		expect(getStorage(local)).toBe(getStorage(local));

		const bunny = parseEnv({
			...base,
			STORAGE_DRIVER: 'bunny',
			BUNNY_PULL_ZONE_URL: 'https://cdn.example.b-cdn.net',
			BUNNY_TOKEN_KEY: 'token-key-123'
		});
		const adapter = getStorage(bunny);
		expect(adapter.id).toBe('bunny');
		expect(adapter.mediaOrigins).toEqual(['https://cdn.example.b-cdn.net']);
	});
});

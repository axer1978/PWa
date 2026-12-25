import type { Env } from '../config/env-schema';
import { deriveKey } from '../crypto';
import { createMockProvider } from './mock';
import { ATTEMPT_TTL_MS } from './service';
import type { AgeVerificationProvider } from './types';
import { createYotiProvider } from './yoti';

/** The mock's signing key: derived per purpose, so it can't forge anything else. */
export function mockKey(env: Pick<Env, 'APP_SECRET'>): Buffer {
	return deriveKey(env.APP_SECRET, 'av-mock');
}

/**
 * The configured provider. Env validation already refuses the mock outside
 * development/test (or staging with ALLOW_MOCKS) and requires Yoti credentials
 * when AV_PROVIDER=yoti.
 */
export function getAvProvider(env: Env): AgeVerificationProvider {
	switch (env.AV_PROVIDER) {
		case 'off':
			throw new Error('no age-check provider is configured (AV_PROVIDER=off)');
		case 'mock':
			return createMockProvider({ key: mockKey(env) });
		case 'yoti':
			return createYotiProvider({
				sdkId: env.YOTI_SDK_ID!,
				apiKey: env.YOTI_API_KEY!,
				baseUrl: env.YOTI_BASE_URL,
				hostedUrl: env.YOTI_HOSTED_URL,
				threshold: env.YOTI_AGE_THRESHOLD,
				ttlSeconds: ATTEMPT_TTL_MS / 1000,
				// Yoti only delivers notifications over HTTPS.
				notificationUrl: env.ORIGIN.startsWith('https://')
					? new URL('/av/webhook/yoti', env.ORIGIN).href
					: undefined
			});
	}
}

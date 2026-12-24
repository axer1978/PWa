import type { Env } from '../config/env-schema';
import { getEnv } from '../env';
import { createMockProvider, type MockProvider } from './mock';
import type { PaymentProvider } from './types';
import { createVerotelProvider } from './verotel';

// The configured payment provider. env-schema.ts already refuses mock outside
// development/test (and requires the Verotel credentials when it's selected).

export function createPaymentProvider(env: Env): PaymentProvider {
	switch (env.PAYMENT_PROVIDER) {
		case 'mock':
			return createMockProvider({ origin: env.ORIGIN, appSecret: env.APP_SECRET });
		case 'verotel':
			return createVerotelProvider({
				shopId: env.VEROTEL_SHOP_ID!,
				signatureKey: env.VEROTEL_SIGNATURE_KEY!,
				baseUrl: env.VEROTEL_BASE_URL
			});
	}
}

let cached: PaymentProvider | undefined;

export function getPaymentProvider(): PaymentProvider {
	cached ??= createPaymentProvider(getEnv());
	return cached;
}

/** The simulated processor, or null when a real one is configured (its dev pages then 404). */
export function getMockProvider(): MockProvider | null {
	const provider = getPaymentProvider();
	return provider.id === 'mock' ? (provider as MockProvider) : null;
}

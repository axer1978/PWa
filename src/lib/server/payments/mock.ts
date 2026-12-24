import { deriveKey, hmacHex, safeEqual } from '../crypto';
import { PAYMENT_EVENT_TYPES } from '../db/schema';
import { PostbackFormatError, readPostbackParams, textResponse } from './params';
import {
	PostbackSignatureError,
	type CheckoutInput,
	type PaymentEvent,
	type PaymentEventType,
	type PaymentProvider
} from './types';

// Development/test stand-in for a payment processor (refused at boot in
// production, see env-schema.ts). It behaves like a real one: a signed link to
// its "hosted page" (/pay/mock/<checkoutId>), and HMAC-signed postbacks that go
// through exactly the same postback pipeline as a real processor's.

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SALE_PREFIX = 'mock_';
const EVENT_ID = /^[A-Za-z0-9:_-]{1,128}$/;
const SALE_REF = /^[A-Za-z0-9_-]{1,128}$/;
const PLAN_ID = /^[a-z0-9][a-z0-9_-]{0,63}$/;

/** The simulated processor has one sale per checkout. */
export function mockSaleRef(checkoutId: string): string {
	return `${SALE_PREFIX}${checkoutId}`;
}

export function checkoutIdOfSale(providerRef: string): string | null {
	if (!providerRef.startsWith(SALE_PREFIX)) return null;
	const id = providerRef.slice(SALE_PREFIX.length);
	return UUID.test(id) ? id : null;
}

/** What the signed "hosted page" link carries, like a real processor's order URL. */
export interface MockOrder {
	checkoutId: string;
	planId: string;
	amountMinor: number;
	currency: string;
	returnUrl: string;
	declineUrl: string;
}

export interface MockPostback {
	type: PaymentEventType;
	providerEventId: string;
	providerRef: string;
	checkoutId?: string | null;
	planId?: string | null;
	periodEnd?: Date | null;
	amountMinor?: number | null;
	currency?: string | null;
	occurredAt: Date;
}

export interface MockProvider extends PaymentProvider {
	readonly id: 'mock';
	/** The order behind a hosted-page link, or null if the link wasn't signed by us. */
	verifyOrder(checkoutId: string, fields: Record<string, string>): MockOrder | null;
	/** Whether a cancel link for this sale was signed by us. */
	verifyCancel(providerRef: string, sig: string | null): boolean;
	/** A signed postback request, exactly as the simulated processor would send it. */
	postbackRequest(postback: MockPostback): Request;
}

const ORDER_FIELDS = ['plan', 'amount', 'currency', 'return', 'decline'] as const;

function canonical(params: Record<string, string>): string {
	return Object.keys(params)
		.sort()
		.map((k) => `${k}=${encodeURIComponent(params[k]!)}`)
		.join('&');
}

function isoDate(value: string | undefined, name: string): Date | null {
	if (value === undefined) return null;
	const d = new Date(value);
	if (Number.isNaN(d.getTime())) throw new PostbackFormatError(`${name} is not a date`);
	return d;
}

export function createMockProvider(cfg: { origin: string; appSecret: string }): MockProvider {
	const key = deriveKey(cfg.appSecret, 'pay-mock');
	const origin = new URL(cfg.origin).origin;
	// Every signed message names its purpose, so a signed order or cancel link
	// can never be replayed as a postback (or the other way round).
	const sign = (purpose: 'order' | 'postback' | 'cancel', body: string) =>
		hmacHex(key, `${purpose}\n${body}`);
	const sameOrigin = (url: string) => {
		try {
			return new URL(url).origin === origin;
		} catch {
			return false;
		}
	};

	return {
		id: 'mock',
		formActionOrigins: [],

		async createCheckout(input: CheckoutInput) {
			const fields = {
				plan: input.plan.id,
				amount: String(input.plan.priceMinor),
				currency: input.currency,
				return: input.returnUrl,
				decline: input.cancelUrl
			};
			const url = new URL(`/pay/mock/${input.checkoutId}`, origin);
			for (const [k, v] of Object.entries(fields)) url.searchParams.set(k, v);
			url.searchParams.set('sig', sign('order', `${input.checkoutId}\n${canonical(fields)}`));
			return { hostedUrl: url.href };
		},

		verifyOrder(checkoutId, given) {
			if (!UUID.test(checkoutId)) return null;
			const fields: Record<string, string> = {};
			for (const name of ORDER_FIELDS) {
				const value = given[name];
				if (typeof value !== 'string') return null;
				fields[name] = value;
			}
			const expected = sign('order', `${checkoutId}\n${canonical(fields)}`);
			if (!safeEqual(given.sig ?? '', expected)) return null;
			const amountMinor = Number(fields.amount);
			// Signed by us, but checked anyway: the redirect targets must stay on this site.
			if (!Number.isSafeInteger(amountMinor) || !sameOrigin(fields.return!)) return null;
			if (!sameOrigin(fields.decline!)) return null;
			return {
				checkoutId,
				planId: fields.plan!,
				amountMinor,
				currency: fields.currency!,
				returnUrl: fields.return!,
				declineUrl: fields.decline!
			};
		},

		async handlePostback(request) {
			const params = await readPostbackParams(request);
			const { sig, ...signed } = params;
			if (!sig) throw new PostbackSignatureError('missing signature');
			if (!safeEqual(sig, sign('postback', canonical(signed)))) {
				throw new PostbackSignatureError('signature mismatch');
			}

			const type = signed.event as PaymentEventType;
			if (!PAYMENT_EVENT_TYPES.includes(type)) throw new PostbackFormatError('unknown event');
			if (!EVENT_ID.test(signed.id ?? '')) throw new PostbackFormatError('bad event id');
			if (!SALE_REF.test(signed.sale ?? '')) throw new PostbackFormatError('bad sale reference');
			if (signed.checkout !== undefined && !UUID.test(signed.checkout)) {
				throw new PostbackFormatError('bad checkout reference');
			}
			if (signed.plan !== undefined && !PLAN_ID.test(signed.plan)) {
				throw new PostbackFormatError('bad plan id');
			}
			const amount = signed.amount === undefined ? null : Number(signed.amount);
			if (amount !== null && !(Number.isSafeInteger(amount) && amount >= 0)) {
				throw new PostbackFormatError('bad amount');
			}
			if (signed.currency !== undefined && !/^[A-Z]{3}$/.test(signed.currency)) {
				throw new PostbackFormatError('bad currency');
			}
			const occurredAt = isoDate(signed.at, 'at');
			if (!occurredAt) throw new PostbackFormatError('missing at');

			const event: PaymentEvent = {
				provider: 'mock',
				providerEventId: signed.id!,
				type,
				checkoutId: signed.checkout ?? null,
				providerRef: signed.sale!,
				planId: signed.plan ?? null,
				periodEnd: isoDate(signed.periodEnd, 'periodEnd'),
				amountMinor: amount,
				currency: signed.currency ?? null,
				occurredAt,
				raw: signed
			};
			return { events: [event], ack: () => textResponse('OK') };
		},

		cancelUrl({ providerRef }) {
			const checkoutId = checkoutIdOfSale(providerRef);
			if (!checkoutId) return null;
			const url = new URL(`/pay/mock/${checkoutId}`, origin);
			url.searchParams.set('view', 'cancel');
			url.searchParams.set('sig', sign('cancel', providerRef));
			return url.href;
		},

		verifyCancel(providerRef, sig) {
			return !!sig && safeEqual(sig, sign('cancel', providerRef));
		},

		postbackRequest(pb) {
			const params: Record<string, string> = {
				event: pb.type,
				id: pb.providerEventId,
				sale: pb.providerRef,
				at: pb.occurredAt.toISOString()
			};
			if (pb.checkoutId) params.checkout = pb.checkoutId;
			if (pb.planId) params.plan = pb.planId;
			if (pb.periodEnd) params.periodEnd = pb.periodEnd.toISOString();
			if (pb.amountMinor !== null && pb.amountMinor !== undefined) {
				params.amount = String(pb.amountMinor);
			}
			if (pb.currency) params.currency = pb.currency;
			const url = new URL('/pay/postback/mock', origin);
			for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
			url.searchParams.set('sig', sign('postback', canonical(params)));
			return new Request(url, { method: 'GET' });
		}
	};
}

import { createHash } from 'node:crypto';
import { safeEqual, sha256Hex } from '../crypto';
import { PostbackFormatError, readPostbackParams, textResponse } from './params';
import { endOfUtcDay } from './period';
import {
	PostbackSignatureError,
	type CheckoutInput,
	type PaymentEvent,
	type PaymentEventType,
	type PaymentProvider
} from './types';

// Verotel FlexPay, protocol version 4. Sources (checked 2026-10-24):
// - https://controlcenter.verotel.com/flexpay-doc/purchase.html and subscription.html
// - the official client, github.com/verotel/flexpay-php-client (src/Verotel/FlexPay/Client.php)
//
// Signature: sha256_hex(signatureKey + ":" + "name=value" pairs sorted by name, joined
// with ":"), over UTF-8. Order URLs sign only the documented FlexPay parameters
// (email is never signed); postbacks sign every parameter they carry except
// `signature`. The official client still accepts the legacy SHA-1 form on
// postbacks, so this does too. Postbacks are GET requests and must be answered
// with HTTP 200 and the plain text "OK" within 30 s, or Verotel retries (and, for
// card payments, refunds the sale automatically).

export const FLEXPAY_VERSION = '4';

/** Currencies a FlexPay sale may use (both docs list the same set). */
export const SALE_CURRENCIES: ReadonlySet<string> = new Set([
	'USD',
	'EUR',
	'GBP',
	'AUD',
	'CAD',
	'CHF',
	'DKK',
	'NOK',
	'SEK'
]);

/** Request parameters covered by the order/cancel URL signature (the client's _filter_params). */
const SIGNED_REQUEST_PARAMS: ReadonlySet<string> = new Set([
	'version',
	'shopID',
	'priceAmount',
	'priceCurrency',
	'paymentMethod',
	'description',
	'referenceID',
	'saleID',
	'custom1',
	'custom2',
	'custom3',
	'subscriptionType',
	'period',
	'name',
	'trialAmount',
	'trialPeriod',
	'cancelDiscountPercentage',
	'type',
	'successURL',
	'declineURL',
	'precedingSaleID',
	'upgradeOption',
	'mcc',
	'subCreditorName',
	'subCreditorId',
	'subCreditorCountry'
]);

/**
 * Postback fields that are verified but never stored: the masked card number and
 * brand (initial/purchase postbacks carry them), plus anything identifying the buyer.
 */
const NOT_STORED: ReadonlySet<string> = new Set([
	'truncatedPAN',
	'CCBrand',
	'oneClickToken',
	'email',
	'name'
]);

const URL_MAX = 255;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PLAN_ID = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const NUMERIC_ID = /^\d{1,20}$/;

export interface VerotelConfig {
	shopId: string;
	signatureKey: string;
	/** Brand base URL, e.g. https://secure.verotel.com (CardBilling etc. use their own). */
	baseUrl: string;
	/** Clock for occurredAt (postbacks carry no timestamp). */
	now?: () => Date;
}

export function flexpaySignature(
	signatureKey: string,
	params: Record<string, string>,
	algorithm: 'sha256' | 'sha1' = 'sha256'
): string {
	const pairs = Object.keys(params)
		.sort()
		.map((name) => `${name}=${params[name]}`);
	return createHash(algorithm)
		.update([signatureKey, ...pairs].join(':'), 'utf8')
		.digest('hex');
}

/**
 * A signed FlexPay request URL (startorder, cancel-subscription). Empty values are
 * dropped before signing, as the official client does; unsigned extras (email)
 * still go in the query string.
 */
export function signedRequestUrl(
	endpoint: string,
	signatureKey: string,
	params: Record<string, string>
): string {
	const present = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '')) as Record<
		string,
		string
	>;
	const signed = Object.fromEntries(
		Object.entries(present).filter(([k]) => SIGNED_REQUEST_PARAMS.has(k))
	) as Record<string, string>;
	const query = new URLSearchParams();
	for (const name of Object.keys(present).sort()) query.set(name, present[name]!);
	query.set('signature', flexpaySignature(signatureKey, signed));
	return `${endpoint}?${query}`;
}

/** 999 → "9.99" (FlexPay amounts are nnn.nn). */
export function formatAmount(minor: number): string {
	return `${Math.floor(minor / 100)}.${String(minor % 100).padStart(2, '0')}`;
}

/** "9.99" → 999; null when absent, throws when malformed. */
function parseAmount(value: string | undefined): number | null {
	if (value === undefined || value === '') return null;
	const m = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(value);
	if (!m) throw new PostbackFormatError('malformed amount');
	return Number(m[1]) * 100 + Number((m[2] ?? '0').padEnd(2, '0'));
}

function parseDate(value: string | undefined, name: string): Date | null {
	if (value === undefined || value === '') return null;
	const end = endOfUtcDay(value);
	if (!end) throw new PostbackFormatError(`malformed ${name}`);
	return end;
}

function parseCurrency(value: string | undefined): string | null {
	if (value === undefined || value === '') return null;
	if (!/^[A-Z]{3}$/.test(value)) throw new PostbackFormatError('malformed currency');
	return value;
}

/**
 * Maps one verified postback to our normalised events. Unknown or irrelevant
 * kinds (downgrade, upgrade, partial credits) map to nothing: they're acknowledged
 * so Verotel stops retrying, and logged.
 */
export function verotelEvents(params: Record<string, string>, occurredAt: Date): PaymentEvent[] {
	const saleId = params.saleID;
	if (!saleId || !NUMERIC_ID.test(saleId)) throw new PostbackFormatError('saleID missing');
	const saleType = params.type;
	if (saleType !== 'purchase' && saleType !== 'subscription') {
		throw new PostbackFormatError('unexpected sale type');
	}
	const transactionId = params.transactionID;
	if (transactionId !== undefined && !NUMERIC_ID.test(transactionId)) {
		throw new PostbackFormatError('malformed transactionID');
	}

	const raw = Object.fromEntries(
		Object.entries(params).filter(([k]) => k !== 'signature' && !NOT_STORED.has(k))
	);
	// Postbacks have no event id of their own. Each id below is stable across
	// Verotel's retries of the same postback and distinct between real events;
	// the hash fallback covers a postback missing its usual discriminator.
	const fingerprint = sha256Hex(JSON.stringify(Object.entries(raw).sort())).slice(0, 24);
	const make = (
		type: PaymentEventType,
		idParts: (string | undefined)[],
		extra: Partial<PaymentEvent> = {}
	): PaymentEvent[] => [
		{
			provider: 'verotel',
			providerEventId: [type, saleId, ...idParts.map((p) => p || fingerprint)].join(':'),
			type,
			checkoutId: UUID.test(params.referenceID ?? '') ? params.referenceID! : null,
			providerRef: saleId,
			planId: PLAN_ID.test(params.custom1 ?? '') ? params.custom1! : null,
			periodEnd: null,
			amountMinor: null,
			currency: null,
			occurredAt,
			raw,
			...extra
		}
	];
	const price = () => ({
		amountMinor: parseAmount(params.priceAmount),
		currency: parseCurrency(params.priceCurrency)
	});

	if (saleType === 'purchase') {
		switch (params.event) {
			case undefined: // the success postback carries no event name
				return make('pack_purchased', [], price());
			case 'credit':
				return make('refunded', [transactionId], price());
			case 'chargeback':
				return make('chargeback', [transactionId], price());
			default:
				return [];
		}
	}

	const nextChargeOn = parseDate(params.nextChargeOn, 'nextChargeOn');
	const expiresOn = parseDate(params.expiresOn, 'expiresOn');
	switch (params.event) {
		case 'initial':
			return make('subscription_started', [], {
				periodEnd: nextChargeOn ?? expiresOn,
				// A trial's first charge is the trial amount.
				amountMinor: parseAmount(params.trialAmount) ?? parseAmount(params.priceAmount),
				currency: parseCurrency(params.priceCurrency)
			});
		case 'rebill':
			return make('renewed', [transactionId ?? params.nextChargeOn], {
				periodEnd: nextChargeOn,
				amountMinor: parseAmount(params.amount),
				currency: parseCurrency(params.currency)
			});
		case 'extend':
			// Extra days (or a rebill retry pending). nextChargeOn means it will still
			// renew; expiresOn means it won't (cancelled or one-time), so it ends then.
			if (nextChargeOn)
				return make('renewed', [`extend-${params.nextChargeOn}`], { periodEnd: nextChargeOn });
			if (expiresOn)
				return make('cancelled', [`extend-${params.expiresOn}`], { periodEnd: expiresOn });
			throw new PostbackFormatError('extend without a date');
		case 'cancel':
			return make('cancelled', [params.expiresOn], { periodEnd: expiresOn });
		case 'uncancel':
			return make('reactivated', [params.nextChargeOn], { periodEnd: nextChargeOn });
		case 'expiry':
			return make('expired', []);
		case 'credit':
			// "normal" = a partial credit that leaves the subscription running.
			if (params.subscriptionPhase === 'normal') return [];
			return make('refunded', [transactionId], price());
		case 'chargeback':
			return make('chargeback', [transactionId], price());
		default:
			return [];
	}
}

export function createVerotelProvider(cfg: VerotelConfig): PaymentProvider {
	const base = cfg.baseUrl.replace(/\/+$/, '');
	const now = cfg.now ?? (() => new Date());

	return {
		id: 'verotel',
		formActionOrigins: [new URL(base).origin],

		async createCheckout(input: CheckoutInput) {
			const { plan } = input;
			if (!SALE_CURRENCIES.has(input.currency)) {
				throw new Error(`Verotel can't sell in ${input.currency}`);
			}
			if (input.returnUrl.length > URL_MAX || input.cancelUrl.length > URL_MAX) {
				throw new Error('Verotel redirect URLs are limited to 255 characters');
			}
			const params: Record<string, string> = {
				version: FLEXPAY_VERSION,
				shopID: cfg.shopId,
				priceAmount: formatAmount(plan.priceMinor),
				priceCurrency: input.currency,
				referenceID: input.checkoutId,
				custom1: plan.id,
				successURL: input.returnUrl,
				declineURL: input.cancelUrl,
				// Not signed; Verotel ignores it beyond 100 characters and asks instead.
				email: input.user.email && input.user.email.length <= 100 ? input.user.email : '',
				...(plan.kind === 'subscription'
					? {
							type: 'subscription',
							subscriptionType: 'recurring',
							period: plan.interval === 'month' ? 'P1M' : 'P1Y',
							name: plan.name
						}
					: { type: 'purchase', description: plan.name })
			};
			return { hostedUrl: signedRequestUrl(`${base}/startorder`, cfg.signatureKey, params) };
		},

		async handlePostback(request) {
			const params = await readPostbackParams(request);
			const { signature, ...signed } = params;
			if (!signature) throw new PostbackSignatureError('missing signature');
			// As the official client does: shopID is part of the signature even if absent.
			signed.shopID ??= cfg.shopId;
			const given = signature.toLowerCase();
			const valid =
				safeEqual(given, flexpaySignature(cfg.signatureKey, signed)) ||
				safeEqual(given, flexpaySignature(cfg.signatureKey, signed, 'sha1'));
			if (!valid) throw new PostbackSignatureError('signature mismatch');

			const ack = () => textResponse('OK');
			if (signed.shopID !== cfg.shopId) {
				console.warn(`[payments] verotel postback for another shop (${signed.shopID}); ignored`);
				return { events: [], ack };
			}
			const events = verotelEvents(params, now());
			if (!events.length) {
				console.info(
					`[payments] verotel postback ${params.type}/${params.event ?? '-'} for sale ${params.saleID} has no effect`
				);
			}
			return { events, ack };
		},

		cancelUrl({ providerRef }) {
			if (!NUMERIC_ID.test(providerRef)) return null;
			return signedRequestUrl(`${base}/cancel-subscription`, cfg.signatureKey, {
				version: FLEXPAY_VERSION,
				shopID: cfg.shopId,
				saleID: providerRef
			});
		}
	};
}

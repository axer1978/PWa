import { error, redirect } from '@sveltejs/kit';
import { formatPrice, getPlans } from '$lib/server/config/plans';
import { getDb } from '$lib/server/db';
import { getMockProvider } from '$lib/server/payments';
import { entitlementForSale, findPlan } from '$lib/server/payments/checkout';
import { mockSaleRef, UUID, type MockPostback } from '$lib/server/payments/mock';
import { processPostback } from '$lib/server/payments/postback';
import type { PaymentEventType } from '$lib/server/payments/types';
import type { Actions, PageServerLoad } from './$types';

// Development stand-in for the processor's site (PAYMENT_PROVIDER=mock only; 404
// otherwise). Two signed views: the order page, and the sale's management page
// behind the cancel link. Every button sends a signed postback through the same
// pipeline a real processor's postbacks use.

function mock(checkoutId: string) {
	const provider = getMockProvider();
	if (!provider || !UUID.test(checkoutId)) error(404, 'Not found');
	return provider;
}

async function send(
	checkoutId: string,
	postback: Omit<MockPostback, 'providerRef' | 'occurredAt'>
) {
	const provider = mock(checkoutId);
	const request = provider.postbackRequest({
		...postback,
		providerRef: mockSaleRef(checkoutId),
		occurredAt: new Date()
	});
	const res = await processPostback(getDb(), provider, request);
	if (!res.ok) error(500, 'The simulated postback was refused');
}

export const load: PageServerLoad = async ({ params, url, setHeaders }) => {
	setHeaders({ 'cache-control': 'no-store' });
	const provider = mock(params.checkoutId);
	const given = Object.fromEntries(url.searchParams);

	if (given.view === 'cancel') {
		const ref = mockSaleRef(params.checkoutId);
		if (!provider.verifyCancel(ref, given.sig ?? null)) error(403, 'Invalid link');
		const sale = await entitlementForSale(getDb(), 'mock', ref);
		if (!sale) error(404, 'Not found');
		return { view: 'sale' as const, kind: sale.kind, status: sale.status, sig: given.sig! };
	}

	const order = provider.verifyOrder(params.checkoutId, given);
	if (!order) error(403, 'Invalid link');
	return {
		view: 'order' as const,
		price: formatPrice(order.amountMinor, order.currency),
		declineUrl: order.declineUrl,
		fields: given
	};
};

const SALE_ACTIONS = {
	cancel: 'cancelled',
	reactivate: 'reactivated',
	renew: 'renewed',
	refund: 'refunded',
	chargeback: 'chargeback',
	expire: 'expired'
} as const satisfies Record<string, PaymentEventType>;

export const actions: Actions = {
	pay: async ({ params, request }) => {
		const provider = mock(params.checkoutId);
		const fields: Record<string, string> = {};
		for (const [k, v] of await request.formData()) if (typeof v === 'string') fields[k] = v;
		const order = provider.verifyOrder(params.checkoutId, fields);
		if (!order) error(403, 'Invalid link');
		const plan = findPlan(getPlans(), order.planId);
		if (!plan) error(400, 'Unknown plan');
		await send(params.checkoutId, {
			type: plan.kind === 'subscription' ? 'subscription_started' : 'pack_purchased',
			// One sale per checkout: paying twice is the same event, delivered twice.
			providerEventId: `sale:${params.checkoutId}`,
			checkoutId: params.checkoutId,
			planId: plan.id,
			amountMinor: order.amountMinor,
			currency: order.currency
		});
		redirect(303, order.returnUrl);
	},
	sale: async ({ params, request }) => {
		const provider = mock(params.checkoutId);
		const form = await request.formData();
		const sig = String(form.get('sig') ?? '');
		if (!provider.verifyCancel(mockSaleRef(params.checkoutId), sig)) error(403, 'Invalid link');
		const name = String(form.get('do') ?? '');
		if (!Object.hasOwn(SALE_ACTIONS, name)) error(400, 'Unknown action');
		await send(params.checkoutId, {
			type: SALE_ACTIONS[name as keyof typeof SALE_ACTIONS],
			providerEventId: `${name}:${crypto.randomUUID()}`
		});
		redirect(303, `/pay/mock/${params.checkoutId}?view=cancel&sig=${sig}`);
	}
};

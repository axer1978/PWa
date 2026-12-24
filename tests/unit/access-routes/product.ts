import type { RouteExpectations } from './types';

const ID = '00000000-0000-4000-8000-000000000000';

export const routes: RouteExpectations = {
	'/offline': { access: 'public' },
	'/av/mock': { access: 'auth' },
	'/av/callback/[provider]': { access: 'auth', paths: ['/av/callback/mock', '/av/callback/yoti'] },
	'/av/webhook/[provider]': { access: 'public', paths: ['/av/webhook/yoti'] },
	'/checkout': { access: 'verified' },
	'/pay/return': { access: 'auth' },
	'/pay/postback/[provider]': {
		access: 'public',
		paths: ['/pay/postback/mock', '/pay/postback/verotel']
	},
	'/pay/mock/[checkoutId]': { access: 'public', paths: [`/pay/mock/${ID}`] },
	'/account/export': { access: 'auth' },
	'/account/delete': { access: 'auth' },
	'/play/[sessionId]': { access: 'verified', paths: ['/play/demo-free', '/play/demo-sub'] }
};

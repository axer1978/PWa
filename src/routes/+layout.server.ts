import { getEnv } from '$lib/server/env';
import type { LayoutServerLoad } from './$types';

// Only what the page frame needs. No content data ever goes through the root layout.
export const load: LayoutServerLoad = ({ locals, route }) => {
	const { UMAMI_WEBSITE_ID: websiteId, UMAMI_SCRIPT_PATH: src, CHAT_PROVIDER } = getEnv();
	return {
		signedIn: locals.user !== null,
		/** Whether AI characters are switched on. */
		chat: CHAT_PROVIDER !== 'off',
		// Never on /auth: its URLs carry sign-in tokens.
		analytics: websiteId && !route.id?.startsWith('/auth') ? { websiteId, src } : null
	};
};

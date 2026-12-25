import { error } from '@sveltejs/kit';
import { getChat } from '$lib/server/chat';
import { allowance } from '$lib/server/chat/service';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const chat = getChat();
	if (!chat) error(404, 'Not found');
	const { left, subscribed } = await allowance(chat, locals.user!.id, new Date());
	return {
		left,
		subscribed,
		perDay: chat.config.planPerDay,
		characters: chat.config.characters.map(({ id, name, age, realm, tagline }) => ({
			id,
			name,
			age,
			realm,
			tagline
		}))
	};
};

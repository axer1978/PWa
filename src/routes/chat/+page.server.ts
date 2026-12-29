import { error } from '@sveltejs/kit';
import { getChat } from '$lib/server/chat';
import { clipFile, portraitFile } from '$lib/server/chat/characters';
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
		characters: chat.config.characters.map((c) => ({
			id: c.id,
			name: c.name,
			age: c.age,
			realm: c.realm,
			tagline: c.tagline,
			portrait: portraitFile(c) !== null,
			moves: clipFile(c, 'idle') !== null
		}))
	};
};

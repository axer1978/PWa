import { error } from '@sveltejs/kit';
import { getChat } from '$lib/server/chat';
import { portraitFile } from '$lib/server/chat/characters';
import { allowance, history } from '$lib/server/chat/service';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	const chat = getChat();
	const character = chat?.config.characters.find((c) => c.id === params.characterId);
	if (!chat || !character) error(404, 'Not found');
	const userId = locals.user!.id;
	const [lines, { left, locked, subscribed }] = await Promise.all([
		history(chat, { userId, characterId: character.id }),
		allowance(chat, userId, new Date())
	]);
	const { id, name, realm, greeting } = character;
	return {
		character: { id, name, realm, greeting, portrait: portraitFile(character) !== null },
		lines,
		left,
		locked,
		subscribed
	};
};

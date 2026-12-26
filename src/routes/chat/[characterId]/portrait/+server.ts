import { readFile } from 'node:fs/promises';
import { error } from '@sveltejs/kit';
import { getChat } from '$lib/server/chat';
import { portraitFile } from '$lib/server/chat/characters';
import type { RequestHandler } from './$types';

// Access level 'verified' (default-deny), like everything about the characters.

export const GET: RequestHandler = async ({ params }) => {
	const character = getChat()?.config.characters.find((c) => c.id === params.characterId);
	const file = character && portraitFile(character);
	if (!file) error(404, 'Not found');
	return new Response(new Uint8Array(await readFile(file)), {
		headers: { 'content-type': 'image/webp', 'cache-control': 'private, max-age=3600' }
	});
};

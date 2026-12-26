import { readFile } from 'node:fs/promises';
import { error } from '@sveltejs/kit';
import { getCharacters, portraitFile } from '$lib/server/chat/characters';
import type { RequestHandler } from './$types';

// Access level 'verified' (default-deny), like everything about the characters.
// Rooms show these too, so it answers even when chat is switched off.

export const GET: RequestHandler = async ({ params }) => {
	const character = getCharacters().characters.find((c) => c.id === params.characterId);
	const file = character && portraitFile(character);
	if (!file) error(404, 'Not found');
	return new Response(new Uint8Array(await readFile(file)), {
		headers: { 'content-type': 'image/webp', 'cache-control': 'private, max-age=3600' }
	});
};

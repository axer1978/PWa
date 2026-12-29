import { readFile } from 'node:fs/promises';
import { error } from '@sveltejs/kit';
import { CLIP_NAMES, isLook } from '$lib/looks';
import { clipFile, getCharacters, portraitFile } from '$lib/server/chat/characters';
import type { RequestHandler } from './$types';

// Access level 'verified' (default-deny), like everything about the characters.
// Rooms show these too, so it answers even when chat is switched off.

export const GET: RequestHandler = async ({ params, url }) => {
	const look = url.searchParams.get('look');
	if (look !== null && !isLook(look)) error(404, 'Not found');
	const character = getCharacters().characters.find((c) => c.id === params.characterId);
	const clip = url.searchParams.get('clip');
	if (clip !== null && !CLIP_NAMES.includes(clip)) error(404, 'Not found');
	const file =
		character &&
		(clip === null ? portraitFile(character, look ?? undefined) : clipFile(character, clip));
	if (!file) error(404, 'Not found');
	return new Response(new Uint8Array(await readFile(file)), {
		headers: {
			'content-type': clip === null ? 'image/webp' : 'video/mp4',
			'cache-control': 'private, max-age=3600'
		}
	});
};

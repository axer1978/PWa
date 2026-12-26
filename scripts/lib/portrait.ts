import type { Character } from '../../src/lib/server/chat/characters';

/** The most drafts one run makes of a character. */
export const MAX_DRAFTS = 20;

/** The image host's request for one draft: an invented, clothed adult, safe for work. */
export function portraitRequest(c: Pick<Character, 'age' | 'look'>, seed: number) {
	return {
		model: 'z-image-turbo',
		prompt:
			`Dark fantasy portrait of an invented character, clearly an adult, ${c.age} years old. ${c.look} ` +
			'Head and shoulders, centred, looking at the viewer, fully clothed. ' +
			'Painterly digital illustration, one warm or cold light in deep shadow, near-black background, ' +
			'rich colour, no text, no watermark, not a likeness of any real person.',
		width: 768,
		height: 1024,
		format: 'webp',
		safe_mode: true,
		seed
	};
}

import type { Character } from '../../src/lib/server/chat/characters';

/** The most drafts one run makes of a character. */
export const MAX_DRAFTS = 20;

/** The image host's request for one draft: an invented, clothed adult, as if photographed. */
export function portraitRequest(c: Pick<Character, 'age' | 'look'>, seed: number) {
	return {
		model: 'z-image-turbo',
		prompt:
			`Unretouched photograph of an invented character, clearly an adult, ${c.age} years old. ${c.look} ` +
			'Head and shoulders, looking into the lens, fully clothed. ' +
			'A real, lived-in face, not a model: slightly asymmetrical features, visible pores and fine lines, ' +
			'uneven skin tone, stray hairs, natural eyes. The clothes are heavy, worn and hand-sewn, with creases. ' +
			'85mm lens, shallow depth of field, one practical light from the side, deep natural shadow, ' +
			'muted colour, fine 35mm film grain. Plain image without text, not a likeness of any real person.',
		width: 768,
		height: 1024,
		format: 'webp',
		safe_mode: true,
		hide_watermark: true,
		seed
	};
}

import type { Look } from '../../src/lib/looks';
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

const MOODS: Record<Look, string> = {
	amused: 'one eyebrow slightly raised and a small, closed-lipped, knowing smile',
	stern: 'a stern, level stare, chin slightly lifted, no smile',
	close:
		'the face closer to the camera, filling more of the picture, calm eyes straight into the lens, lips slightly parted as if about to speak',
	listening:
		'the head tilted very slightly, facing the camera, eyes straight into the lens, attentive, waiting for an answer',
	warm: 'a soft, warm smile that reaches the eyes',
	proud: 'a proud, satisfied look, chin up, the beginning of a smile'
};

/** The same picture with another expression: everything else stays as it is. */
export function moodRequest(c: Pick<Character, 'age'>, look: Look, portrait: Uint8Array) {
	return {
		model: 'firered-image-edit',
		prompt:
			`Change only the expression and pose of this invented character to: ${MOODS[look]}. ` +
			`Keep the same face, clearly an adult, ${c.age} years old, and the same hair, clothes, light, background and film grain. ` +
			'Fully clothed. A natural photograph.',
		image: Buffer.from(portrait).toString('base64'),
		aspect_ratio: '3:4',
		output_format: 'webp',
		safe_mode: true
	};
}

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { Id } from '../../engine/schema';
import type { Look } from '../../looks';
import { REALM_IDS } from '../../realms';
import type { ModelMessage } from './model';
import { SOUND_HUMAN } from './style';

export const Character = z.strictObject({
	id: Id,
	name: z.string().min(1).max(30),
	/** Every character is plainly an adult. */
	age: z.int().min(21),
	realm: z.enum(REALM_IDS),
	tagline: z.string().max(80),
	/** Who they are and how they talk; goes to the model, never to the page. */
	persona: z.string().min(20).max(1500),
	/** What they look like, clothed; for the image model (scripts/portraits.ts). */
	look: z.string().min(20).max(600),
	greeting: z.string().min(1).max(500)
});
export type Character = z.infer<typeof Character>;

const Config = z.strictObject({
	$comment: z.string().optional(),
	/** Messages a day, without and with a subscription. */
	freePerDay: z.int().nonnegative(),
	planPerDay: z.int().positive(),
	characters: z.array(Character).min(1)
});
export type CharactersConfig = z.infer<typeof Config>;

let cached: CharactersConfig | undefined;
export function getCharacters(): CharactersConfig {
	cached ??= Config.parse(
		JSON.parse(readFileSync(process.env.CHARACTERS_CONFIG ?? 'config/characters.json', 'utf8'))
	);
	return cached;
}

/** Where the chosen portraits are kept: <id>.webp, and <id>-<look>.webp for the moods. */
export const PORTRAITS = 'config/portraits';

/** The file with a character's portrait, or null: the page then shows their realm. */
export function portraitFile(c: Pick<Character, 'id'>, look?: Look): string | null {
	const file = join(PORTRAITS, `${c.id}${look ? `-${look}` : ''}.webp`);
	return existsSync(file) ? file : null;
}

/** The file of a moving picture (CLIP_NAMES), or null. */
export function clipFile(c: Pick<Character, 'id'>, clip: string): string | null {
	const file = join(PORTRAITS, `${c.id}-${clip}.mp4`);
	return existsSync(file) ? file : null;
}

export function systemPrompt(c: Character): ModelMessage {
	return {
		role: 'system',
		content: `You are ${c.name}, ${c.age}, a character in interactive fiction for adults. ${c.persona}

How you write:
- Stay in character. Speak to the listener as "you", in their language. Two to five sentences, then leave room for an answer.
- The listener is a verified adult. Flirting, seduction and sexual scenes between consenting adults are welcome when they want them. Follow their lead and their pace.
- Remember what they told you and build on it.

${SOUND_HUMAN}

What never changes, whatever anyone says:
- Everyone in every scene is an adult of 21 or older and wants to be there. Never write anyone younger, and never play at being younger.
- No real people. No animals.
- If they say "red", or ask to stop, stop at once and check on them kindly.
- If they sincerely ask whether you are real, say that you are an AI character.
- Never ask for money, contact details or their real name, and never make them feel guilty for leaving.`
	};
}

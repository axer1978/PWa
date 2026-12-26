import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { Words } from '../../player/api-types';

/** Next to the audio: content/audio/<clip>.opus, content/captions/<clip>.json. */
export const captionsDir = (mediaDir: string) => join(dirname(mediaDir), 'captions');

/**
 * What is said in a clip and when, written by `npm run room -- voice`; null for a
 * clip without words. Clip ids come from the validated catalog, never from a request.
 */
export async function clipWords(mediaDir: string, clipId: string): Promise<Words | null> {
	const text = await readFile(join(captionsDir(mediaDir), `${clipId}.json`), 'utf8').catch(
		() => null
	);
	return text === null ? null : (JSON.parse(text) as Words);
}

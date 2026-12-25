import { deriveKey } from '../crypto';
import { getDb } from '../db';
import { getEnv } from '../env';
import { createRateLimiter } from '../rate-limit';
import { getCharacters } from './characters';
import { chatModels } from './model';
import type { ChatDeps } from './service';

/** Ten messages a minute is faster than anyone reads the answers. */
export const chatRequests = createRateLimiter({ limit: 10, windowMs: 60_000 });

export const chatKey = () => deriveKey(getEnv().APP_SECRET, 'chat');

/** Null when AI characters are switched off. */
export function getChat(): ChatDeps | null {
	const models = chatModels(getEnv());
	return models && { db: getDb(), config: getCharacters(), models, key: chatKey() };
}

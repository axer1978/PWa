import { createRateLimiter } from '../rate-limit';

// Per-user limits for the play API, in memory (single process). Generous enough
// for a listener skipping through nodes quickly, low enough to make bulk
// scraping of signed URLs slow and visible.

export type RateLimiter = ReturnType<typeof createRateLimiter>;

export const PLAY_WINDOW_MS = 60_000;

/** Clip URL requests: one per node change plus a refresh every ~8 minutes. */
export const clipRequests: RateLimiter = createRateLimiter({
	limit: 120,
	windowMs: PLAY_WINDOW_MS
});

/** Progress reads and writes: one write per node change. */
export const progressRequests: RateLimiter = createRateLimiter({
	limit: 120,
	windowMs: PLAY_WINDOW_MS
});

import { getEnv } from '../env';
import { createRateLimiter } from '../rate-limit';

// Per-IP limits, in memory only (IPs are never stored). Made on first use: env isn't
// available while SvelteKit analyses the routes at build time.

const WINDOW_MS = 15 * 60_000;
type Limiter = ReturnType<typeof createRateLimiter>;

let signIns: Limiter | undefined;
/** Sign-in links requested and access codes tried. */
export const signInTries = () =>
	(signIns ??= createRateLimiter({ limit: getEnv().AUTH_LINKS_PER_IP, windowMs: WINDOW_MS }));

let visitors: Limiter | undefined;
/** New visitors: more, because a phone network can put many people behind one address. */
export const newVisitors = () =>
	(visitors ??= createRateLimiter({ limit: getEnv().AUTH_LINKS_PER_IP * 5, windowMs: WINDOW_MS }));

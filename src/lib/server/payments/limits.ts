import { createRateLimiter } from '../rate-limit';

/** Checkouts one user may start per 10 minutes; each creates a row and a processor order. */
export const checkoutStarts = createRateLimiter({ limit: 10, windowMs: 10 * 60_000 });

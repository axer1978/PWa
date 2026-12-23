import { isIPv6 } from 'node:net';

/**
 * The rate-limit key for a client address. IPv6 is grouped by /64, the smallest
 * block a customer gets: per-address limits would let one person use 2^64 keys.
 */
export function clientKey(ip: string): string {
	const address = ip.split('%')[0]!; // drop a zone id (fe80::1%eth0)
	if (!isIPv6(address)) return address;
	// The URL parser gives the canonical form: lower-case hex, no embedded IPv4.
	const canonical = new URL(`http://[${address}]`).hostname.slice(1, -1);
	const [head = '', tail] = canonical.split('::');
	const left = head ? head.split(':') : [];
	const right = tail ? tail.split(':') : [];
	const groups =
		tail === undefined
			? left
			: [...left, ...Array<string>(8 - left.length - right.length).fill('0'), ...right];
	if (groups.slice(0, 5).every((g) => g === '0') && groups[5] === 'ffff') {
		// IPv4-mapped (::ffff:a.b.c.d): the same client as the plain IPv4 address.
		return groups
			.slice(6)
			.flatMap((g) => [parseInt(g, 16) >> 8, parseInt(g, 16) & 255])
			.join('.');
	}
	return `${groups.slice(0, 4).join(':')}::/64`;
}

/**
 * Fixed-window, in-memory rate limiter. Per process: fine for a single-VPS app.
 * Used for per-IP limits, so IP addresses are never written to the database.
 */
export function createRateLimiter(opts: { limit: number; windowMs: number; maxKeys?: number }) {
	const windows = new Map<string, { count: number; resetAt: number }>();
	const maxKeys = opts.maxKeys ?? 10_000;

	return {
		/** Records a hit; returns false if the key is over its limit. */
		hit(key: string, now = Date.now()): boolean {
			let w = windows.get(key);
			if (!w || w.resetAt <= now) {
				// Re-insert, so the map stays ordered by window start (oldest first).
				windows.delete(key);
				if (windows.size >= maxKeys) {
					for (const [k, v] of windows) {
						if (v.resetAt > now) break;
						windows.delete(k);
					}
					// Still full: drop the oldest entry rather than grow without bound.
					if (windows.size >= maxKeys) windows.delete(windows.keys().next().value!);
				}
				w = { count: 0, resetAt: now + opts.windowMs };
				windows.set(key, w);
			}
			w.count++;
			return w.count <= opts.limit;
		},
		reset() {
			windows.clear();
		}
	};
}

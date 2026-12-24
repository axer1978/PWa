// Date arithmetic for billing periods. Everything is UTC, so a period never
// shifts with the server's time zone or with daylight saving.

const DAY_MS = 86_400_000;

/** `from` plus one calendar month or year; the 31st clamps to the month's last day. */
export function addInterval(from: Date, interval: 'month' | 'year'): Date {
	const months = interval === 'month' ? 1 : 12;
	const y = from.getUTCFullYear();
	const m = from.getUTCMonth() + months;
	const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
	return new Date(
		Date.UTC(
			y,
			m,
			Math.min(from.getUTCDate(), lastDay),
			from.getUTCHours(),
			from.getUTCMinutes(),
			from.getUTCSeconds(),
			from.getUTCMilliseconds()
		)
	);
}

/**
 * The instant a calendar date ("2026-11-24") ends in UTC, i.e. the next midnight.
 * Processors that bill by date charge during that day, so access runs through it.
 */
export function endOfUtcDay(ymd: string): Date | null {
	const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
	if (!m) return null;
	const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
	const start = new Date(Date.UTC(y, mo - 1, d));
	// Rejects impossible dates like 2026-02-30, which Date.UTC would roll over.
	if (start.getUTCFullYear() !== y || start.getUTCMonth() !== mo - 1 || start.getUTCDate() !== d) {
		return null;
	}
	return new Date(start.getTime() + DAY_MS);
}

/** The later of two optional dates. */
export function laterOf(a: Date | null, b: Date | null): Date | null {
	if (!a) return b;
	if (!b) return a;
	return a.getTime() >= b.getTime() ? a : b;
}

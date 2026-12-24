// HTTP byte ranges (RFC 9110 §14) for media responses. iOS media elements
// refuse to play audio from a server that doesn't answer Range requests.

export type ByteRange =
	{ kind: 'full' } | { kind: 'partial'; start: number; end: number } | { kind: 'unsatisfiable' };

/**
 * Parses a Range header against a file of `size` bytes. Supports one range
 * ("bytes=0-99", "bytes=100-", "bytes=-500"). Other units and multi-range
 * requests are ignored (a full 200, which RFC 9110 allows); a malformed or
 * out-of-bounds byte range is unsatisfiable (416).
 */
export function parseRange(header: string | null, size: number): ByteRange {
	if (!header) return { kind: 'full' };
	const m = /^\s*bytes\s*=\s*(.*)$/i.exec(header);
	if (!m) return { kind: 'full' };
	const spec = m[1]!.trim();
	if (spec.includes(',')) return { kind: 'full' };

	const parts = /^(\d*)-(\d*)$/.exec(spec);
	if (!parts || (parts[1] === '' && parts[2] === '') || size === 0)
		return { kind: 'unsatisfiable' };
	const first = parts[1] === '' ? null : Number(parts[1]);
	const last = parts[2] === '' ? null : Number(parts[2]);
	if (
		(first !== null && !Number.isSafeInteger(first)) ||
		(last !== null && !Number.isSafeInteger(last))
	) {
		return { kind: 'unsatisfiable' };
	}

	if (first === null) {
		// Suffix range: the last N bytes.
		if (last === 0) return { kind: 'unsatisfiable' };
		return { kind: 'partial', start: Math.max(0, size - last!), end: size - 1 };
	}
	if (first >= size || (last !== null && last < first)) return { kind: 'unsatisfiable' };
	return {
		kind: 'partial',
		start: first,
		end: last === null ? size - 1 : Math.min(last, size - 1)
	};
}

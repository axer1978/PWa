// Reads postback parameters the way processors send them: a query string (GET,
// as Verotel does) or, for POSTs, an urlencoded body. Strict on purpose: a
// repeated or oddly named key makes "which value was signed?" ambiguous, so the
// request is refused before any signature or business logic sees it.

export class PostbackFormatError extends Error {
	override name = 'PostbackFormatError';
}

const KEY = /^[A-Za-z0-9_]{1,64}$/;
const MAX_PARAMS = 64;
const MAX_VALUE = 2048;

export async function readPostbackParams(request: Request): Promise<Record<string, string>> {
	const sources = [new URL(request.url).searchParams];
	if (request.method === 'POST') {
		const type = request.headers.get('content-type') ?? '';
		if (type.startsWith('application/x-www-form-urlencoded')) {
			sources.push(new URLSearchParams(await request.text()));
		}
	}

	const params = new Map<string, string>();
	for (const source of sources) {
		for (const [key, value] of source) {
			if (!KEY.test(key)) throw new PostbackFormatError('unexpected parameter name');
			if (params.has(key)) throw new PostbackFormatError(`repeated parameter ${key}`);
			if (value.length > MAX_VALUE) throw new PostbackFormatError(`parameter ${key} is too long`);
			params.set(key, value);
		}
	}
	if (params.size > MAX_PARAMS) throw new PostbackFormatError('too many parameters');
	// fromEntries defines own properties, so a key like "__proto__" can't touch the prototype.
	return Object.fromEntries(params);
}

/** Plain-text acknowledgement, the shape both providers expect. */
export function textResponse(body: string, status = 200): Response {
	return new Response(body, {
		status,
		headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' }
	});
}

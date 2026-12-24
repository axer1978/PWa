export type JsonBody = { ok: true; value: unknown } | { ok: false; status: 400 | 413 | 415 };

/**
 * Reads a JSON request body of at most `limit` bytes, without ever buffering
 * more than that. Requiring application/json also keeps the endpoint out of
 * reach of cross-site forms: browsers can't send that type cross-origin
 * without a CORS preflight, which this app never grants.
 */
export async function readJsonBody(request: Request, limit: number): Promise<JsonBody> {
	const type = request.headers.get('content-type') ?? '';
	if (!/^application\/json\s*(;|$)/i.test(type)) return { ok: false, status: 415 };
	const declared = Number(request.headers.get('content-length'));
	if (declared > limit) return { ok: false, status: 413 };
	if (!request.body) return { ok: false, status: 400 };

	const reader = request.body.getReader();
	const chunks: Uint8Array[] = [];
	let size = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		size += value.byteLength;
		if (size > limit) {
			await reader.cancel();
			return { ok: false, status: 413 };
		}
		chunks.push(value);
	}

	try {
		const text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
		return { ok: true, value: JSON.parse(text) };
	} catch {
		return { ok: false, status: 400 };
	}
}

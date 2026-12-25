import type { Cursor } from '../engine/graph';
import type { ClipUrls, ClipUrlsResponse, PlayErrorCode } from './api-types';

// The player's side of the play API (contracts in api-types.ts).

export class PlayApiError extends Error {
	override name = 'PlayApiError';
	constructor(
		readonly status: number,
		readonly code: PlayErrorCode | 'rate_limited' | 'unknown'
	) {
		super(`play API answered ${status} (${code})`);
	}

	/** Access changed under the player: only the server can say what the page should show now. */
	get accessLost(): boolean {
		return this.status === 401 || this.status === 402 || this.status === 403;
	}
}

export interface PlayApi {
	clipUrls(nodeId: string): Promise<ClipUrlsResponse>;
	download(url: string): Promise<ArrayBuffer>;
	saveProgress(cursor: Cursor): Promise<void>;
}

async function check(res: Response): Promise<Response> {
	if (res.ok) return res;
	const body = (await res.json().catch(() => null)) as { error?: PlayErrorCode } | null;
	throw new PlayApiError(res.status, body?.error ?? 'unknown');
}

export async function downloadClip(url: string, doFetch: typeof fetch = fetch) {
	const res = await doFetch(url);
	// A plain error, not PlayApiError: an expired link means "get a new one".
	if (!res.ok) throw new Error(`clip download failed (${res.status})`);
	return res.arrayBuffer();
}

export function createPlayApi(sessionId: string, doFetch: typeof fetch = fetch): PlayApi {
	const base = `/api/play/${encodeURIComponent(sessionId)}`;
	return {
		async clipUrls(nodeId) {
			const res = await check(await doFetch(`${base}/clips?node=${encodeURIComponent(nodeId)}`));
			return (await res.json()) as ClipUrlsResponse;
		},
		download: (url) => downloadClip(url, doFetch),
		async saveProgress({ nodeId, state, done }) {
			await check(
				await doFetch(`${base}/progress`, {
					method: 'PUT',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({ nodeId, state, done }),
					// Lets the last save finish when the tab closes.
					keepalive: true
				})
			);
		}
	};
}

const MIME = { opus: 'audio/ogg; codecs=opus', m4a: 'audio/mp4; codecs=mp4a.40.2' } as const;

/** Opus first when the browser says it can play it; the other format is the second try. */
export function formatOrder(canPlay: (mime: string) => string): (keyof ClipUrls)[] {
	return canPlay(MIME.opus) ? ['opus', 'm4a'] : ['m4a', 'opus'];
}

export function mimeOf(format: keyof ClipUrls): string {
	return MIME[format];
}

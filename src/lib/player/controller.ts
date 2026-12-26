import {
	clipsToPreload,
	compile,
	getNode,
	start,
	step,
	type Action,
	type Cursor,
	type Graph
} from '../engine/graph';
import type { Session, SessionNode } from '../engine/schema';
import { mimeOf, PlayApiError, type PlayApi } from './api';
import type { ClipUrls, ClipUrlsResponse, Words } from './api-types';
import type { AudioOutput } from './output';

// Runs a session: engine state + audio output + clip loading. No DOM and no
// Svelte, so unit tests drive it with a fake output. The page renders `view`.

export type PlayerStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'done' | 'error';

export interface PlayerView {
	status: PlayerStatus;
	node: SessionNode;
	/** Total time before the node moves on by itself; null when it waits for ever. */
	timeoutMs: number | null;
}

export interface ControllerOptions {
	session: Session;
	api: PlayApi;
	/** Outputs to try, best first. Created on the first tap, never before. */
	outputs: (() => AudioOutput)[];
	formats: readonly (keyof ClipUrls)[];
	onChange: (view: PlayerView) => void;
	/** The listener may no longer play this session (signed out, plan ended). */
	onAccessLost: () => void;
	clock?: () => number;
}

/** Downloaded fine, but this output can't play either format. */
class UndecodableError extends Error {
	override name = 'UndecodableError';
}

/** URLs are dropped this long before they expire, so a download never starts on a dying link. */
const EXPIRY_MARGIN_MS = 15_000;
const LOOPING = new Set<SessionNode['type']>(['choice', 'timer', 'loop']);

function timeoutOf(node: SessionNode): number | null {
	if (node.type === 'timer') return node.timeoutMs;
	return node.type === 'choice' ? (node.timeoutMs ?? null) : null;
}

export class PlayerController {
	readonly #opts: ControllerOptions;
	readonly #graph: Graph;
	readonly #clock: () => number;
	#cursor: Cursor;
	#status: PlayerStatus = 'idle';
	#output: AudioOutput | null = null;
	#nextOutput = 0;
	#urlRequest: { nodeId: string; response: Promise<ClipUrlsResponse> } | null = null;
	#urls = new Map<string, { urls: ClipUrls; expiresAt: number }>();
	#words = new Map<string, Words>();
	/** The output's clock when the current clip began. */
	#began = 0;
	#loading = new Map<string, Promise<void>>();
	/** Changes on every node, so work started for an earlier node can tell it's stale. */
	#visit = 0;
	#deadline: number | null = null;
	#cancelTimeout: () => void = () => {};
	#disposed = false;

	constructor(opts: ControllerOptions, resumeFrom?: Cursor) {
		this.#opts = opts;
		this.#graph = compile(opts.session);
		this.#clock = opts.clock ?? Date.now;
		this.#cursor = resumeFrom ?? start(this.#graph);
	}

	get view(): PlayerView {
		const node = getNode(this.#graph, this.#cursor.nodeId);
		return { status: this.#status, node, timeoutMs: timeoutOf(node) };
	}

	/** Playing time left before the node moves on by itself. */
	remainingMs(): number | null {
		if (this.#deadline === null || !this.#output) return null;
		return Math.max(0, this.#deadline - this.#output.now());
	}

	/** Loudness right now, 0 to 1; 0 while nothing plays or it can't be measured. */
	level(): number {
		return this.#status === 'playing' ? (this.#output?.level?.() ?? 0) : 0;
	}

	/** What is being said right now, or null in a pause or a clip without words. */
	line(): string | null {
		const words = this.#words.get(this.view.node.clipId);
		if (!words || !this.#output || (this.#status !== 'playing' && this.#status !== 'paused')) {
			return null;
		}
		const at = (this.#output.now() - this.#began) % words.ms;
		return words.lines.find(([from, to]) => at >= from && at < to)?.[2] ?? null;
	}

	/** Starts from the current position, or from the beginning. Call from a tap. */
	async begin({ restart = false } = {}): Promise<void> {
		if (restart || this.#cursor.done) this.#cursor = start(this.#graph);
		this.#setStatus('loading');
		if (await this.#unlock()) await this.#enter();
		else this.#setStatus('error');
	}

	/** After an error: the same node again. Call from a tap. */
	retry(): Promise<void> {
		return this.begin();
	}

	dispatch(action: Action): void {
		if (this.#status !== 'playing') return;
		this.#cursor = step(this.#graph, this.#cursor, action);
		if (this.#cursor.done) {
			this.#leave();
			this.#setStatus('done');
			this.#save();
			return;
		}
		void this.#enter();
	}

	async togglePause(): Promise<void> {
		if (!this.#output) return;
		if (this.#status === 'playing') {
			this.#setStatus('paused');
			await this.#output.pause();
		} else if (this.#status === 'paused') {
			await this.#output.resume();
			if (this.#status === 'paused') this.#setStatus('playing');
		}
	}

	dispose(): void {
		this.#disposed = true;
		this.#leave();
		this.#output?.dispose();
		this.#output = null;
	}

	/** Gets an output that's allowed to play, falling back to the next kind if one refuses. */
	async #unlock(): Promise<boolean> {
		while (this.#output || this.#openOutput()) {
			try {
				await this.#output!.unlock();
				return true;
			} catch {
				this.#dropOutput();
			}
		}
		// Every kind failed. Start over on the next tap.
		this.#nextOutput = 0;
		return false;
	}

	#dropOutput() {
		this.#output?.dispose();
		this.#output = null;
	}

	#openOutput(): boolean {
		while (this.#nextOutput < this.#opts.outputs.length) {
			try {
				const output = this.#opts.outputs[this.#nextOutput++]!();
				output.onInterrupt((playing) => {
					if (!playing && this.#status === 'playing') void this.togglePause();
					else if (playing && this.#status === 'paused') this.#setStatus('playing');
				});
				this.#output = output;
				return true;
			} catch {
				// This browser doesn't have it; try the next one.
			}
		}
		return false;
	}

	#setStatus(status: PlayerStatus) {
		if (this.#disposed) return;
		this.#status = status;
		this.#opts.onChange(this.view);
	}

	#leave() {
		this.#visit++;
		this.#cancelTimeout();
		this.#cancelTimeout = () => {};
		this.#deadline = null;
	}

	async #enter(): Promise<void> {
		this.#leave();
		const visit = this.#visit;
		const node = getNode(this.#graph, this.#cursor.nodeId);
		if (!this.#output!.has(node.clipId)) this.#setStatus('loading');
		try {
			await this.#ensure(node.clipId);
		} catch (e) {
			if (visit !== this.#visit || this.#disposed) return;
			if (e instanceof PlayApiError && e.accessLost) return this.#opts.onAccessLost();
			if (e instanceof UndecodableError && this.#nextOutput < this.#opts.outputs.length) {
				this.#dropOutput();
				if (await this.#unlock()) return this.#enter();
			}
			return this.#setStatus('error');
		}
		if (visit !== this.#visit || this.#disposed) return;

		const output = this.#output!;
		this.#began = output.now();
		output.play(node.clipId, {
			loop: LOOPING.has(node.type),
			onEnded: () => {
				if (visit === this.#visit) this.dispatch({ type: 'clipEnded' });
			}
		});
		const timeout = timeoutOf(node);
		if (timeout !== null) {
			this.#deadline = output.now() + timeout;
			this.#cancelTimeout = output.schedule(timeout, () => {
				if (visit === this.#visit) this.dispatch({ type: 'timeout' });
			});
		}
		this.#setStatus('playing');
		this.#save();
		this.#preload(node.clipId);
	}

	#save() {
		// A failed save isn't worth interrupting anyone for: the next node saves again.
		this.#opts.api.saveProgress(this.#cursor).catch(() => {});
	}

	#preload(current: string) {
		const next = clipsToPreload(this.#graph, this.#cursor);
		this.#output!.retain(new Set([current, ...next]));
		// If one fails, entering its node tries again and reports the problem then.
		for (const clipId of next) this.#ensure(clipId).catch(() => {});
	}

	/** Loads a clip once, however many callers want it. */
	#ensure(clipId: string): Promise<void> {
		if (this.#output!.has(clipId)) return Promise.resolve();
		let loading = this.#loading.get(clipId);
		if (!loading) {
			loading = this.#load(clipId).finally(() => this.#loading.delete(clipId));
			this.#loading.set(clipId, loading);
		}
		return loading;
	}

	async #load(clipId: string): Promise<void> {
		let lastError: unknown;
		for (const fresh of [false, true]) {
			const urls = await this.#urlsFor(clipId, fresh);
			let downloaded = 0;
			for (const format of this.#opts.formats) {
				let data: ArrayBuffer;
				try {
					data = await this.#opts.api.download(urls[format]);
				} catch (e) {
					lastError = e;
					break; // Probably the link or the network: get new links and try once more.
				}
				downloaded++;
				if (this.#disposed || !this.#output) return;
				try {
					return await this.#output.prepare(clipId, data, mimeOf(format));
				} catch (e) {
					lastError = e; // Can't decode it: try the other format.
				}
			}
			if (downloaded === this.#opts.formats.length) {
				throw new UndecodableError('no playable format', { cause: lastError });
			}
		}
		throw lastError;
	}

	async #urlsFor(clipId: string, fresh: boolean): Promise<ClipUrls> {
		const known = this.#urls.get(clipId);
		if (!fresh && known && known.expiresAt - EXPIRY_MARGIN_MS > this.#clock()) return known.urls;
		// The answer covers this node and everything one step away.
		// Several clips load at once, so callers for the same node share one request.
		const { nodeId } = this.#cursor;
		if (this.#urlRequest?.nodeId !== nodeId) {
			const request = { nodeId, response: this.#opts.api.clipUrls(nodeId) };
			this.#urlRequest = request;
			const clear = () => {
				if (this.#urlRequest === request) this.#urlRequest = null;
			};
			request.response.then(clear, clear);
		}
		const res = await this.#urlRequest!.response;
		for (const [id, urls] of Object.entries(res.clips)) {
			this.#urls.set(id, { urls, expiresAt: res.expiresAt * 1000 });
		}
		for (const [id, words] of Object.entries(res.words ?? {})) this.#words.set(id, words);
		const urls = res.clips[clipId];
		if (!urls) throw new Error('no link issued for this clip');
		return urls;
	}
}

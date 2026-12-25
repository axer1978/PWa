import type { GroupState } from '../group';
import { downloadClip, mimeOf } from './api';
import type { ClipUrls } from './api-types';
import type { AudioOutput } from './output';

// Plays what the room is hearing, from the point the room has reached. The
// server decides what plays and when; this only follows. No DOM, no Svelte.

export class GroupPlayer {
	readonly #outputs: (() => AudioOutput)[];
	readonly #formats: readonly (keyof ClipUrls)[];
	readonly #onStopped: () => void;
	#output: AudioOutput | null = null;
	#urls: Record<string, ClipUrls> = {};
	#loading = new Map<string, Promise<void>>();
	#playing: string | null = null;
	/** The step whose links we already have, as the API wants to hear it. */
	have = '';

	constructor(opts: {
		outputs: (() => AudioOutput)[];
		formats: readonly (keyof ClipUrls)[];
		/** The system stopped the sound (a phone call): joining again needs a tap. */
		onStopped: () => void;
	}) {
		this.#outputs = opts.outputs;
		this.#formats = opts.formats;
		this.#onStopped = opts.onStopped;
	}

	/** Call from a tap. False when this browser can't play sound. */
	async join(): Promise<boolean> {
		for (const open of this.#outputs) {
			let output: AudioOutput | null = null;
			try {
				output = open();
				await output.unlock();
				output.onInterrupt((playing) => {
					if (!playing) this.#onStopped();
				});
				this.#output = output;
				return true;
			} catch {
				output?.dispose();
			}
		}
		return false;
	}

	/** `clock` tells the server's time. */
	async follow(state: GroupState, clock: () => number): Promise<void> {
		const { step, clips, show } = state;
		if (!step) {
			this.have = '';
			return;
		}
		const key = `${show.id}:${step.seq}`;
		if (clips) this.#urls = clips.clips;
		if (this.#playing === key) return;
		this.#playing = key;
		try {
			await this.#ensure(step.clipId);
		} catch (e) {
			// Ask for fresh links and try again on the next update.
			if (this.#playing === key) this.#playing = null;
			this.have = '';
			throw e;
		}
		this.have = key;
		if (this.#playing !== key || !this.#output) return;
		this.#output.play(step.clipId, {
			loop: step.loop,
			offsetMs: Math.max(0, clock() - step.startedAt),
			onEnded: () => {}
		});
		const near = Object.keys(this.#urls);
		this.#output.retain(new Set([step.clipId, ...near]));
		for (const id of near) this.#ensure(id).catch(() => {});
	}

	level(): number {
		return this.#output?.level?.() ?? 0;
	}

	leave(): void {
		this.#output?.dispose();
		this.#output = null;
		this.#playing = null;
		this.have = '';
	}

	#ensure(clipId: string): Promise<void> {
		if (this.#output?.has(clipId)) return Promise.resolve();
		let loading = this.#loading.get(clipId);
		if (!loading) {
			loading = this.#load(clipId).finally(() => this.#loading.delete(clipId));
			this.#loading.set(clipId, loading);
		}
		return loading;
	}

	async #load(clipId: string): Promise<void> {
		const urls = this.#urls[clipId];
		if (!urls) throw new Error('no link for this clip');
		let last: unknown;
		for (const format of this.#formats) {
			try {
				const data = await downloadClip(urls[format]);
				return await this.#output?.prepare(clipId, data, mimeOf(format));
			} catch (e) {
				last = e;
			}
		}
		throw last;
	}
}

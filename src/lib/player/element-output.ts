import type { AudioOutput, PlayOptions } from './output';

interface Timer {
	due: number;
	fire: () => void;
}

/** 10 ms of silence: 80 samples, mono, 8 kHz, 8-bit PCM. */
function silentWav(): Blob {
	const samples = 80;
	const view = new DataView(new ArrayBuffer(44 + samples));
	const text = (at: number, s: string) => {
		for (let i = 0; i < s.length; i++) view.setUint8(at + i, s.charCodeAt(i));
	};
	text(0, 'RIFF');
	view.setUint32(4, 36 + samples, true);
	text(8, 'WAVEfmt ');
	view.setUint32(16, 16, true);
	view.setUint16(20, 1, true); // PCM
	view.setUint16(22, 1, true); // channels
	view.setUint32(24, 8000, true); // sample rate
	view.setUint32(28, 8000, true); // bytes per second
	view.setUint16(32, 1, true); // bytes per frame
	view.setUint16(34, 8, true); // bits per sample
	text(36, 'data');
	view.setUint32(40, samples, true);
	new Uint8Array(view.buffer, 44).fill(128); // the zero level of unsigned 8-bit
	return new Blob([view], { type: 'audio/wav' });
}

/**
 * Fallback output: one <audio> element fed from memory (blob URLs, so a clip
 * never outlives its signed URL mid-play). Loops may have a small gap.
 * One element, reused, because phones only allow the one that was tapped to play.
 */
export class ElementOutput implements AudioOutput {
	#element = new Audio();
	#urls = new Map<string, string>();
	#timers = new Set<Timer>();
	#ticker: ReturnType<typeof setInterval> | undefined;
	#elapsed = 0;
	#runningSince: number | null = null;
	#onEnded: (() => void) | null = null;
	#interrupt: (playing: boolean) => void = () => {};

	constructor() {
		this.#element.addEventListener('ended', () => {
			const ended = this.#onEnded;
			this.#onEnded = null;
			ended?.();
		});
		this.#element.addEventListener('error', () => {
			// Removing the source also reports an "error"; that one is ours.
			if (this.#element.hasAttribute('src')) this.#interrupt(false);
		});
		this.#element.addEventListener('pause', () => {
			if (this.#runningSince !== null && !this.#element.ended) this.#interrupt(false);
		});
	}

	async unlock() {
		this.#start();
		// Playing anything inside the tap marks the element as allowed from then on.
		// Not awaited: some browsers never settle a play() that gets replaced.
		if (this.#element.hasAttribute('src')) return;
		const silence = URL.createObjectURL(silentWav());
		this.#element.src = silence;
		this.#element.play().catch(() => {});
		setTimeout(() => URL.revokeObjectURL(silence), 5000);
	}

	async prepare(clipId: string, data: ArrayBuffer, mimeType: string) {
		if (this.#urls.has(clipId)) return;
		// Asking is the only check that works everywhere: phones may not load even the
		// metadata of an element that hasn't been played yet.
		if (!this.#element.canPlayType(mimeType)) throw new Error(`cannot play ${mimeType}`);
		const url = URL.createObjectURL(new Blob([data], { type: mimeType }));
		this.#urls.set(clipId, url);
	}

	has(clipId: string) {
		return this.#urls.has(clipId);
	}

	play(clipId: string, { loop, onEnded, offsetMs = 0 }: PlayOptions) {
		const url = this.#urls.get(clipId);
		if (!url) throw new Error('clip is not prepared');
		this.#onEnded = onEnded;
		this.#element.loop = loop;
		this.#element.src = url;
		if (offsetMs) {
			const element = this.#element;
			element.addEventListener(
				'loadedmetadata',
				() => {
					const [at, length] = [offsetMs / 1000, element.duration];
					if (element.src === url && length > 0) {
						element.currentTime = loop ? at % length : Math.min(at, length);
					}
				},
				{ once: true }
			);
		}
		if (this.#runningSince !== null) this.#playElement();
	}

	#playElement() {
		this.#element.play().catch((e: unknown) => {
			// AbortError only means a newer clip replaced this one.
			if (!(e instanceof DOMException && e.name === 'AbortError')) this.#interrupt(false);
		});
	}

	schedule(ms: number, fire: () => void) {
		const timer = { due: this.now() + ms, fire };
		this.#timers.add(timer);
		return () => void this.#timers.delete(timer);
	}

	#start() {
		this.#runningSince ??= performance.now();
		this.#ticker ??= setInterval(() => {
			for (const timer of [...this.#timers]) {
				if (timer.due <= this.now() && this.#timers.delete(timer)) timer.fire();
			}
		}, 100);
	}

	now() {
		const running = this.#runningSince === null ? 0 : performance.now() - this.#runningSince;
		return this.#elapsed + running;
	}

	async pause() {
		this.#elapsed = this.now();
		this.#runningSince = null;
		clearInterval(this.#ticker);
		this.#ticker = undefined;
		this.#element.pause();
	}

	async resume() {
		this.#start();
		if (this.#element.src && !this.#element.ended) this.#playElement();
	}

	onInterrupt(listener: (playing: boolean) => void) {
		this.#interrupt = listener;
	}

	retain(clipIds: ReadonlySet<string>) {
		for (const [id, url] of this.#urls) {
			if (clipIds.has(id)) continue;
			URL.revokeObjectURL(url);
			this.#urls.delete(id);
		}
	}

	dispose() {
		this.#interrupt = () => {};
		this.#onEnded = null;
		this.#timers.clear();
		void this.pause();
		this.#element.removeAttribute('src');
		this.retain(new Set());
	}
}

import { FADE_SECONDS, type AudioOutput, type PlayOptions } from './output';

interface Voice {
	source: AudioBufferSourceNode;
	gain: GainNode;
}

const UNLOCK_TIMEOUT_MS = 2000;

/** Some browsers leave resume()/play() pending for ever instead of refusing. */
function inTime<T>(work: Promise<T>): Promise<T> {
	return Promise.race([
		work,
		new Promise<never>((_, reject) => {
			setTimeout(() => reject(new Error('audio did not start')), UNLOCK_TIMEOUT_MS);
		})
	]);
}

/**
 * Web Audio output. Sound goes through a MediaStream into an <audio> element,
 * because phones keep an element playing (and show lock-screen controls) when
 * the screen locks, but stop a bare AudioContext. If the element can't play the
 * stream, sound goes straight to the speakers instead.
 */
export class WebAudioOutput implements AudioOutput {
	#ctx: AudioContext;
	#master: GainNode;
	#analyser: AnalyserNode;
	#samples: Float32Array<ArrayBuffer>;
	#element: HTMLAudioElement | null = null;
	#buffers = new Map<string, AudioBuffer>();
	#voice: Voice | null = null;
	#timers = new Set<ConstantSourceNode>();
	#wantPlaying = false;
	#interrupt: (playing: boolean) => void = () => {};

	constructor() {
		this.#ctx = new AudioContext({ latencyHint: 'playback', sampleRate: 48_000 });
		this.#master = this.#ctx.createGain();
		this.#analyser = this.#ctx.createAnalyser();
		this.#analyser.fftSize = 1024;
		this.#samples = new Float32Array(this.#analyser.fftSize);
		this.#master.connect(this.#analyser);
		this.#ctx.addEventListener('statechange', () => {
			// iOS reports 'interrupted' for calls and alarms; elsewhere it's 'suspended'.
			const running = this.#ctx.state === 'running';
			if (running === this.#wantPlaying || this.#ctx.state === 'closed') return;
			this.#wantPlaying = running;
			this.#interrupt(running);
		});
	}

	async unlock() {
		this.#wantPlaying = true;
		if (!this.#element) {
			const element = new Audio();
			this.#element = element;
			try {
				const stream = this.#ctx.createMediaStreamDestination();
				element.srcObject = stream.stream;
				this.#master.connect(stream);
				// Both calls start inside the tap; awaiting first would lose the gesture.
				await inTime(Promise.all([this.#ctx.resume(), element.play()]));
			} catch {
				element.srcObject = null;
				this.#master.disconnect();
				this.#master.connect(this.#analyser);
				this.#master.connect(this.#ctx.destination);
			}
		}
		await inTime(this.#ctx.resume());
	}

	async prepare(clipId: string, data: ArrayBuffer) {
		if (this.#buffers.has(clipId)) return;
		this.#buffers.set(clipId, await this.#ctx.decodeAudioData(data));
	}

	has(clipId: string) {
		return this.#buffers.has(clipId);
	}

	play(clipId: string, { loop, onEnded, offsetMs = 0 }: PlayOptions) {
		const buffer = this.#buffers.get(clipId);
		if (!buffer) throw new Error('clip is not prepared');
		const t = this.#ctx.currentTime;
		this.#stopVoice(t);

		const source = this.#ctx.createBufferSource();
		source.buffer = buffer;
		source.loop = loop;
		const gain = this.#ctx.createGain();
		gain.gain.setValueAtTime(0, t);
		gain.gain.linearRampToValueAtTime(1, t + FADE_SECONDS);
		source.connect(gain).connect(this.#master);
		const voice = { source, gain };
		source.onended = () => {
			gain.disconnect();
			if (this.#voice === voice) onEnded();
		};
		const offset = offsetMs / 1000;
		source.start(t, loop ? offset % buffer.duration : Math.min(offset, buffer.duration));
		this.#voice = voice;
	}

	#stopVoice(t: number) {
		const voice = this.#voice;
		this.#voice = null;
		if (!voice) return;
		voice.gain.gain.cancelScheduledValues(t);
		voice.gain.gain.setValueAtTime(1, t);
		voice.gain.gain.linearRampToValueAtTime(0, t + FADE_SECONDS);
		voice.source.stop(t + FADE_SECONDS);
	}

	schedule(ms: number, fire: () => void) {
		// A silent source that ends on time: unlike setTimeout it follows the audio
		// clock, pauses with it, and isn't throttled in a background tab.
		const node = this.#ctx.createConstantSource();
		node.offset.value = 0;
		node.connect(this.#master);
		const cancel = () => {
			if (!this.#timers.delete(node)) return;
			node.onended = null;
			node.stop();
			node.disconnect();
		};
		node.onended = () => {
			if (!this.#timers.delete(node)) return;
			node.disconnect();
			fire();
		};
		this.#timers.add(node);
		node.start();
		node.stop(this.#ctx.currentTime + ms / 1000);
		return cancel;
	}

	now() {
		return this.#ctx.currentTime * 1000;
	}

	level() {
		this.#analyser.getFloatTimeDomainData(this.#samples);
		let sum = 0;
		for (const v of this.#samples) sum += v * v;
		return Math.min(1, Math.sqrt(sum / this.#samples.length) * 3);
	}

	async pause() {
		this.#wantPlaying = false;
		await this.#ctx.suspend();
	}

	async resume() {
		this.#wantPlaying = true;
		// A system interruption also pauses the element carrying the stream.
		if (this.#element?.srcObject) await this.#element.play().catch(() => {});
		await this.#ctx.resume();
	}

	onInterrupt(listener: (playing: boolean) => void) {
		this.#interrupt = listener;
	}

	retain(clipIds: ReadonlySet<string>) {
		for (const id of this.#buffers.keys()) if (!clipIds.has(id)) this.#buffers.delete(id);
	}

	dispose() {
		this.#interrupt = () => {};
		this.#voice = null;
		this.#timers.clear();
		this.#buffers.clear();
		if (this.#element) {
			this.#element.pause();
			this.#element.srcObject = null;
		}
		void this.#ctx.close().catch(() => {});
	}
}

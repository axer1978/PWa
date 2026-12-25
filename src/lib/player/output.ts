// What the player needs from an audio output. Two implementations:
// - WebAudioOutput: gapless, sample-accurate loops, timers on the audio clock.
// - ElementOutput: plain <audio> elements, when Web Audio is missing or can't decode.

export interface PlayOptions {
	loop: boolean;
	/** Start this far into the clip (a loop wraps round). */
	offsetMs?: number;
	/** Called once if the clip plays to its end; never after another clip replaced it. */
	onEnded: () => void;
}

export interface AudioOutput {
	/** Must be called from a tap: browsers only allow sound after a gesture. */
	unlock(): Promise<void>;
	/** Makes a clip ready to start instantly. Rejects if this output can't decode it. */
	prepare(clipId: string, data: ArrayBuffer, mimeType: string): Promise<void>;
	has(clipId: string): boolean;
	/** Starts a prepared clip and fades out whatever was playing. */
	play(clipId: string, opts: PlayOptions): void;
	/** Runs `fire` after `ms` of *playing* time (paused time doesn't count). Returns a cancel function. */
	schedule(ms: number, fire: () => void): () => void;
	/** Milliseconds of playing time; stands still while paused. */
	now(): number;
	pause(): Promise<void>;
	resume(): Promise<void>;
	/** How loud it is right now, 0 to 1, for the picture. Missing when the output can't tell. */
	level?(): number;
	/** Told when the system stops or restarts playback (a phone call, a headset button). */
	onInterrupt(listener: (playing: boolean) => void): void;
	/** Frees every prepared clip not listed. */
	retain(clipIds: ReadonlySet<string>): void;
	dispose(): void;
}

/** Long enough to avoid clicks, short enough to feel like a cut. */
export const FADE_SECONDS = 0.04;

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { adjacentNodeIds, compile, getNode, type Cursor } from '../../src/lib/engine/graph';
import { Session } from '../../src/lib/engine/schema';
import { formatOrder, PlayApiError, type PlayApi } from '../../src/lib/player/api';
import { PlayerController, type PlayerView } from '../../src/lib/player/controller';
import type { AudioOutput, PlayOptions } from '../../src/lib/player/output';

const session = Session.parse(
	JSON.parse(readFileSync(resolve(import.meta.dirname, '../../sessions/demo-free.json'), 'utf8'))
);
const graph = compile(session);

class FakeOutput implements AudioOutput {
	clips = new Set<string>();
	current: ({ clipId: string } & PlayOptions) | null = null;
	timers = new Map<symbol, { at: number; fire: () => void }>();
	time = 0;
	disposed = false;
	interrupt: (playing: boolean) => void = () => {};
	constructor(readonly opts: { decodes?: boolean; unlocks?: boolean } = {}) {}
	async unlock() {
		if (this.opts.unlocks === false) throw new Error('refused');
	}
	async prepare(clipId: string) {
		if (this.opts.decodes === false) throw new Error('cannot decode');
		this.clips.add(clipId);
	}
	has(id: string) {
		return this.clips.has(id);
	}
	play(clipId: string, opts: PlayOptions) {
		this.current = { clipId, ...opts };
	}
	schedule(ms: number, fire: () => void) {
		const key = Symbol();
		this.timers.set(key, { at: this.time + ms, fire });
		return () => void this.timers.delete(key);
	}
	now() {
		return this.time;
	}
	advance(ms: number) {
		this.time += ms;
		for (const [key, t] of [...this.timers]) {
			if (t.at <= this.time && this.timers.delete(key)) t.fire();
		}
	}
	async pause() {}
	async resume() {}
	onInterrupt(l: (playing: boolean) => void) {
		this.interrupt = l;
	}
	retain(ids: ReadonlySet<string>) {
		for (const id of this.clips) if (!ids.has(id)) this.clips.delete(id);
	}
	dispose() {
		this.disposed = true;
	}
}

function setup(opts: { outputs?: FakeOutput[]; api?: Partial<PlayApi>; from?: Cursor } = {}) {
	const outputs = opts.outputs ?? [new FakeOutput()];
	const saved: Cursor[] = [];
	const api: PlayApi = {
		clipUrls: vi.fn(async (nodeId: string) => {
			const ids = [nodeId, ...adjacentNodeIds(graph, nodeId)].map((n) => getNode(graph, n).clipId);
			return {
				expiresAt: Date.now() / 1000 + 600,
				clips: Object.fromEntries(ids.map((id) => [id, { opus: `${id}.opus`, m4a: `${id}.m4a` }]))
			};
		}),
		download: vi.fn(async () => new ArrayBuffer(1)),
		saveProgress: async (c) => void saved.push(c),
		...opts.api
	};
	const views: PlayerView[] = [];
	const onAccessLost = vi.fn();
	const player = new PlayerController(
		{
			session,
			api,
			outputs: outputs.map((o) => () => o),
			formats: ['opus', 'm4a'],
			onChange: (v) => views.push(v),
			onAccessLost
		},
		opts.from
	);
	return { player, api, outputs, out: outputs[0]!, saved, views, onAccessLost };
}
/** Lets every pending promise settle. */
const settle = () => new Promise((r) => setTimeout(r, 0));
const at = (p: PlayerController) => [p.view.node.id, p.view.status];

describe('player', () => {
	it('knows what is being said, and starts over when a clip repeats', async () => {
		const { player, out, api } = setup();
		const links = await api.clipUrls('intro');
		vi.mocked(api.clipUrls).mockResolvedValue({
			...links,
			words: {
				'demo-free-intro': {
					ms: 5000,
					lines: [
						[0, 1000, 'One.'],
						[2000, 3000, 'Two.']
					]
				},
				'demo-free-hub': { ms: 4000, lines: [[0, 1000, 'Well?']] }
			}
		});
		expect(player.line()).toBeNull();
		out.time = 700; // the output's clock doesn't start with the clip
		await player.begin();
		expect(player.line()).toBe('One.');
		out.advance(1500);
		expect(player.line()).toBeNull();
		out.advance(600);
		expect(player.line()).toBe('Two.');
		out.current!.onEnded();
		await settle();
		expect(player.line()).toBe('Well?');
		out.advance(4500);
		expect(player.line()).toBe('Well?');
	});

	it('plays through: clip end → choice → timer tap', async () => {
		const { player, out, saved } = setup();
		await player.begin();
		expect(at(player)).toEqual(['intro', 'playing']);
		expect(out.current).toMatchObject({ clipId: 'demo-free-intro', loop: false });
		out.current!.onEnded();
		await settle();
		expect(at(player)).toEqual(['hub', 'playing']);
		expect(out.current!.loop).toBe(true);
		expect(player.remainingMs()).toBe(30_000);
		player.dispatch({ type: 'choose', option: 0 });
		await settle();
		player.dispatch({ type: 'tap' });
		await settle();
		expect(player.view.node.id).toBe('a-tapped');
		expect(saved.map((c) => c.nodeId)).toEqual(['intro', 'hub', 'a-timer', 'a-tapped']);
	});

	it('has the next clips ready before they are needed, with one link request per node', async () => {
		const { player, api, out } = setup({
			from: { nodeId: 'hub', state: { pace: 'slow', intensity: 1 }, done: false }
		});
		await player.begin();
		await settle();
		expect([...out.clips].sort()).toEqual([
			'demo-free-a-timer',
			'demo-free-b-loop',
			'demo-free-hub',
			'demo-free-wrap'
		]);
		expect(api.clipUrls).toHaveBeenCalledTimes(1);
	});

	it('moves on by itself when time runs out, and a tap cancels that', async () => {
		const { player, out } = setup();
		await player.begin();
		out.current!.onEnded();
		await settle();
		player.dispatch({ type: 'choose', option: 0 });
		await settle();
		out.advance(7999);
		expect(player.view.node.id).toBe('a-timer');
		out.advance(1);
		await settle();
		expect(player.view.node.id).toBe('a-waited');
		out.advance(60_000);
		await settle();
		expect(player.view.node.id).toBe('a-waited');
	});

	it('ignores taps while paused, and pauses when the system interrupts', async () => {
		const { player, out } = setup({ from: { nodeId: 'hub', state: {}, done: false } });
		await player.begin();
		await player.togglePause();
		player.dispatch({ type: 'choose', option: 0 });
		expect(at(player)).toEqual(['hub', 'paused']);
		await player.togglePause();
		out.interrupt(false);
		expect(player.view.status).toBe('paused');
	});

	it('finishes, saves that, and can start again', async () => {
		const { player, out, saved } = setup({ from: { nodeId: 'outro', state: {}, done: false } });
		await player.begin();
		out.current!.onEnded();
		expect(at(player)).toEqual(['outro', 'done']);
		expect(saved.at(-1)!.done).toBe(true);
		await player.begin({ restart: true });
		expect(at(player)).toEqual(['intro', 'playing']);
	});

	it('falls back to the next output when one refuses to start or can’t decode', async () => {
		for (const broken of [new FakeOutput({ unlocks: false }), new FakeOutput({ decodes: false })]) {
			const good = new FakeOutput();
			const { player } = setup({ outputs: [broken, good] });
			await player.begin();
			expect(player.view.status).toBe('playing');
			expect(broken.disposed).toBe(true);
			expect(good.current!.clipId).toBe('demo-free-intro');
		}
	});

	it('gets a new link when a download fails, then reports an error and can retry', async () => {
		let failures = 1;
		const download = vi.fn(async () => {
			if (failures-- > 0) throw new Error('403');
			return new ArrayBuffer(1);
		});
		const first = setup({ api: { download } });
		await first.player.begin();
		expect(first.player.view.status).toBe('playing');
		expect(first.api.clipUrls).toHaveBeenCalledTimes(2);

		failures = 2;
		const second = setup({ api: { download } });
		await second.player.begin();
		expect(second.player.view.status).toBe('error');
		await second.player.retry();
		expect(at(second.player)).toEqual(['intro', 'playing']);
	});

	it('hands over to the server when access is lost', async () => {
		const clipUrls = async () => {
			throw new PlayApiError(402, 'payment_required');
		};
		const { player, onAccessLost } = setup({ api: { clipUrls } });
		await player.begin();
		expect(onAccessLost).toHaveBeenCalledOnce();
	});

	it('prefers Opus only where the browser plays it', () => {
		expect(formatOrder(() => 'probably')).toEqual(['opus', 'm4a']);
		expect(formatOrder((m) => (m.includes('ogg') ? '' : 'maybe'))).toEqual(['m4a', 'opus']);
	});
});

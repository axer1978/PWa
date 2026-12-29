<!-- A group room: one recording, everybody at the same point, and a vote at every turn. -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import type { GroupState, ShowInfo } from '$lib/group';
	import { formatOrder } from '$lib/player/api';
	import { ElementOutput } from '$lib/player/element-output';
	import { GroupPlayer } from '$lib/player/group-player';
	import { WebAudioOutput } from '$lib/player/web-audio-output';
	import Button from './Button.svelte';
	import Leader from './Leader.svelte';
	import Notice from './Notice.svelte';
	import RoomScene from './RoomScene.svelte';

	interface Props {
		show: ShowInfo;
		next: ShowInfo;
		here: number;
	}

	let props: Props = $props();

	const POLL_MS = 2000;

	let phase = $state<'outside' | 'joining' | 'inside' | 'stopped' | 'silent'>('outside');
	let room = $state.raw<GroupState | null>(null);
	let trouble = $state(false);
	/** The server's clock minus this device's. */
	let skew = 0;
	let now = $state(0);
	let player: GroupPlayer | null = null;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let screen: HTMLElement;
	let ready = $state(false);

	let show = $derived(room?.show ?? props.show);
	let next = $derived(room?.next ?? props.next);
	let here = $derived(room?.here ?? props.here);
	let step = $derived(phase === 'inside' ? (room?.step ?? null) : null);
	let left = $derived(step ? Math.max(0, step.endsAt - now) : 0);
	let total = $derived(room?.votes.reduce((a, b) => a + b, 0) ?? 0);
	let untilNext = $derived(Math.max(0, Math.ceil((next.startsAt - now) / 1000)));

	const clock = () => Date.now() + skew;

	onMount(() => {
		ready = true;
		return leave;
	});

	async function join() {
		phase = 'joining';
		player?.leave();
		player = new GroupPlayer({
			outputs: [() => new WebAudioOutput(), () => new ElementOutput()],
			formats: formatOrder((mime) => new Audio().canPlayType(mime)),
			onStopped: () => {
				leave();
				phase = 'stopped';
			}
		});
		if (!(await player.join())) {
			phase = 'silent';
			return;
		}
		phase = 'inside';
		await update();
	}

	function leave() {
		clearTimeout(timer);
		player?.leave();
		player = null;
		phase = 'outside';
	}

	async function update() {
		clearTimeout(timer);
		const mine = player;
		if (!mine) return;
		let wait = POLL_MS;
		try {
			const asked = Date.now();
			const res = await fetch(`/api/group?have=${encodeURIComponent(mine.have)}`);
			// Signed out, or the pass ran out: the page then shows the door again.
			if ([401, 402, 403].includes(res.status)) {
				leave();
				return void invalidateAll();
			}
			if (!res.ok) throw new Error(String(res.status));
			const state = (await res.json()) as GroupState;
			if (player !== mine) return;
			skew = state.now - (asked + Date.now()) / 2;
			now = clock();
			room = state;
			trouble = false;
			// Ask again right when this part ends, so the next one starts on time.
			const until = (state.step?.endsAt ?? state.next.startsAt) - now;
			wait = Math.min(POLL_MS, Math.max(50, until + 30));
			mine.follow(state, clock).catch(() => void (trouble = player === mine));
		} catch {
			trouble = true;
		}
		if (player === mine) timer = setTimeout(update, wait);
	}

	async function vote(option: number) {
		if (!room?.step) return;
		const body = JSON.stringify({ show: room.show.id, step: room.step.seq, option });
		room = { ...room, mine: option };
		await fetch('/api/group/vote', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body
		}).catch(() => null);
		await update();
	}

	// One loop for the countdown and the picture's light.
	$effect(() => {
		if (phase !== 'inside') return;
		const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
		let shown = 0;
		let frame = requestAnimationFrame(function draw() {
			const t = clock();
			if (!calm || Math.abs(t - now) >= 1000) now = t;
			if (!calm) {
				shown += ((player?.level() ?? 0) - shown) * 0.2;
				screen?.style.setProperty('--level', shown.toFixed(3));
			}
			frame = requestAnimationFrame(draw);
		});
		return () => cancelAnimationFrame(frame);
	});
</script>

<section class="room" data-group={phase} data-step={step?.seq}>
	<div class="stage">
		<div class="screen" bind:this={screen}>
			<RoomScene scene={show.scene} sizes="(min-width: 1000px) 70vw, 100vw" eager />
			<p class="here">{here} {here === 1 ? 'person' : 'people'} here</p>
			{#if step?.options}
				<span class="corner">
					<Leader remainingMs={left} totalMs={step.endsAt - step.startedAt} />
				</span>
			{/if}
		</div>
		<h1>{show.title}</h1>
		<p class="muted">A recording that everyone hears together. The votes are live.</p>
	</div>

	<div class="panel" aria-live="polite">
		{#if phase === 'outside' || phase === 'joining'}
			<p>Put your headphones on. You'll come in where the room is now.</p>
			<Button full loading={phase === 'joining'} disabled={!ready} onclick={join}>
				Join the room
			</Button>
		{:else if phase === 'stopped'}
			<Notice tone="info" title="The sound stopped">
				<p>Something else on your device took over. The room went on without you.</p>
			</Notice>
			<Button full onclick={join}>Join again</Button>
		{:else if phase === 'silent'}
			<Notice tone="error" title="This browser can't play the sound">
				<p>Try again, or open this page in another browser.</p>
			</Notice>
			<Button full onclick={join}>Try again</Button>
		{:else}
			{#if room?.last}<p class="last">The room chose: {room.last}</p>{/if}
			{#if trouble}
				<p class="muted">The connection is slow. Catching up…</p>
			{/if}
			{#if step?.options}
				<h2>What next?</h2>
				{#each step.options as label, i (i)}
					{@const n = room?.votes[i] ?? 0}
					<button
						type="button"
						class="vote"
						aria-pressed={room?.mine === i}
						style:--share={total ? n / total : 0}
						onclick={() => vote(i)}
					>
						<span>{label}</span>
						<span class="count">{n} {n === 1 ? 'vote' : 'votes'}</span>
					</button>
				{/each}
				<p class="muted">Most votes wins. You can change yours until time runs out.</p>
			{:else if step}
				<p class="muted">Listen. The next vote opens after this part.</p>
			{:else if room}
				<h2>That was {show.title}</h2>
				<p class="muted">
					Next: {next.title}, in {Math.floor(untilNext / 60)}:{String(untilNext % 60).padStart(
						2,
						'0'
					)}
				</p>
			{/if}
			<Button full variant="secondary" onclick={leave}>Leave the room</Button>
		{/if}
	</div>
</section>

<style>
	.room,
	.stage {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		align-content: start;
		gap: var(--space-2);
	}

	.screen {
		position: relative;
		overflow: hidden;
		aspect-ratio: 16 / 9;
		border-radius: var(--radius-lg);
	}

	.here,
	.corner {
		position: absolute;
		inset-block-start: var(--space-2);
		background: var(--color-glass);
	}

	.here {
		inset-inline-start: var(--space-2);
		padding-inline: var(--space-2);
		border-radius: var(--radius-pill);
		font-size: var(--text-sm);
		line-height: var(--lh-sm);
		font-weight: var(--weight-strong);
	}

	.corner {
		inset-inline-end: var(--space-2);
		display: grid;
		padding: var(--space-1);
		border-radius: 50%;
	}

	h1 {
		font-size: var(--text-xl);
		line-height: var(--lh-xl);
	}

	h2 {
		font-size: var(--text-lg);
		line-height: var(--lh-lg);
	}

	.muted {
		color: var(--color-fg-muted);
		font-size: var(--text-sm);
		line-height: var(--lh-sm);
	}

	.last {
		color: var(--color-gold);
	}

	.panel {
		display: grid;
		align-content: start;
		gap: var(--space-2);
		padding: var(--space-3);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-lg);
		background: var(--color-surface);
	}

	.vote {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		isolation: isolate;
		overflow: hidden;
		min-block-size: var(--tap-player);
		padding-inline: var(--space-2);
		border: 1px solid var(--color-border-strong);
		border-radius: var(--radius-lg);
		background: none;
		color: var(--color-fg);
		font: inherit;
		font-size: var(--text-lg);
		text-align: start;
		cursor: pointer;
	}

	/* How much of the room is behind this option. */
	.vote::before {
		content: '';
		position: absolute;
		inset: 0;
		z-index: -1;
		background: var(--color-border);
		transform: scaleX(var(--share));
		transform-origin: left;
		transition: transform var(--dur-base) var(--ease);
	}

	.vote:hover,
	.vote[aria-pressed='true'] {
		border-color: var(--color-accent);
	}

	.vote[aria-pressed='true'] {
		box-shadow: inset 4px 0 0 var(--color-accent);
	}

	.count {
		flex: none;
		color: var(--color-fg-muted);
		font-size: var(--text-sm);
		font-variant-numeric: tabular-nums;
	}

	@media (min-width: 1000px) {
		.room {
			grid-template-columns: minmax(0, 1fr) 376px;
			gap: var(--space-3);
		}

		.screen {
			max-block-size: calc(100dvh - 240px);
			inline-size: 100%;
		}
	}
</style>

<!-- A room: the screen with the sound's picture, and a side panel that logs what
     happens and holds the controls. On phones the panel sits under the screen. -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { BRAND_NAME } from '$lib/brand';
	import { createPlayApi, formatOrder } from '$lib/player/api';
	import type { PlayPageSession, ProgressDto } from '$lib/player/api-types';
	import { PlayerController, type PlayerView } from '$lib/player/controller';
	import { ElementOutput } from '$lib/player/element-output';
	import { WebAudioOutput } from '$lib/player/web-audio-output';
	import Button from './Button.svelte';
	import ChoiceButton from './ChoiceButton.svelte';
	import Leader from './Leader.svelte';
	import Notice from './Notice.svelte';
	import RoomCards from './RoomCards.svelte';
	import RoomScene from './RoomScene.svelte';
	import type { RoomCard } from '$lib/rooms';

	interface Props {
		play: PlayPageSession;
		progress: ProgressDto | null;
		/** Endings this listener reached before (end node ids). */
		endings: string[];
		/** Other rooms to try next. */
		more: RoomCard[];
	}

	let { play, progress, endings, more }: Props = $props();

	let controller: PlayerController | null = null;
	let view = $state.raw<PlayerView | null>(null);
	let remaining = $state<number | null>(null);
	let dim = $state(false);
	/** What the character is saying, shown on the picture while `reading` is on. */
	let line = $state<string | null>(null);
	let reading = $state(true);
	// svelte-ignore state_referenced_locally
	let found = $state(endings);
	let screen: HTMLElement;
	let logBox: HTMLElement;

	interface Line {
		id: number;
		who: 'Room' | 'You';
		text: string;
	}
	let log = $state<Line[]>([]);
	/** The node the listener last acted on, to tell a choice from a timeout. */
	let acted: string | null = null;
	let lastNode: { id: string; type: string } | null = null;

	const PROMPT = {
		play: null,
		choice: 'Pick a path.',
		timer: "Tap when you're ready, or wait.",
		loop: 'This part repeats until you move on.',
		end: 'The last part is playing.'
	} as const;

	function say(who: Line['who'], text: string) {
		log = [...log.slice(-40), { id: (log.at(-1)?.id ?? 0) + 1, who, text }];
	}

	/** Adds a line whenever a new part starts. */
	function narrate(v: PlayerView) {
		if (v.status === 'done') {
			lastNode = null;
			if (!found.includes(v.node.id)) found = [...found, v.node.id];
			return say('Room', "That's the end. Thanks for listening.");
		}
		if (v.status !== 'playing' || v.node.id === lastNode?.id) return;
		if (lastNode && acted !== lastNode.id) {
			if (lastNode.type === 'choice') say('Room', 'Time ran out, so the room moved on.');
			if (lastNode.type === 'timer') say('Room', 'You waited.');
		}
		acted = null;
		lastNode = v.node;
		const prompt = PROMPT[v.node.type];
		if (prompt) say('Room', prompt);
	}

	function act(text: string, action: Parameters<PlayerController['dispatch']>[0]) {
		acted = node.id;
		say('You', text);
		controller?.dispatch(action);
	}

	$effect(() => {
		if (log.length) logBox.scrollTop = logBox.scrollHeight;
	});

	// The page passes a new session through {#key}, so the first values are the only ones.
	// svelte-ignore state_referenced_locally
	const resumable = progress && !progress.done && progress.nodeId !== play.session.start;

	let status = $derived(view?.status ?? 'idle');
	let node = $derived(view?.node ?? play.session.nodes.find((n) => n.id === play.session.start)!);
	let look = $derived(play.host?.looks.find((l) => l === node.look));
	let active = $derived(status === 'playing' || status === 'paused');
	let allEndings = $derived(play.session.nodes.filter((n) => n.type === 'end').length);
	let hidden = $derived(allEndings - found.length);
	let counting = $derived(active && view?.timeoutMs !== null && remaining !== null);

	const MESSAGE = {
		idle: '',
		loading: 'Loading',
		playing: 'Playing',
		paused: 'Paused',
		done: 'Completed',
		error: 'Stopped'
	} as const;

	onMount(() => {
		const canPlay = (mime: string) => new Audio().canPlayType(mime);
		const c = new PlayerController(
			{
				session: play.session,
				api: createPlayApi(play.id),
				outputs: [() => new WebAudioOutput(), () => new ElementOutput()],
				formats: formatOrder(canPlay),
				onChange: (v) => {
					view = v;
					remaining = c.remainingMs();
					narrate(v);
					updateMediaSession(v);
				},
				// Reload: the server then shows sign-in, the age check or the paywall.
				onAccessLost: () => void invalidateAll()
			},
			resumable ? { nodeId: progress!.nodeId, state: progress!.state, done: false } : undefined
		);
		controller = c;
		view = c.view;

		if ('mediaSession' in navigator) {
			const toggle = () => void c.togglePause();
			// The lock screen shows the neutral brand name, never the session's title.
			navigator.mediaSession.metadata = new MediaMetadata({ title: BRAND_NAME });
			navigator.mediaSession.setActionHandler('play', toggle);
			navigator.mediaSession.setActionHandler('pause', toggle);
		}
		return () => {
			c.dispose();
			if ('mediaSession' in navigator) {
				navigator.mediaSession.metadata = null;
				navigator.mediaSession.playbackState = 'none';
				navigator.mediaSession.setActionHandler('play', null);
				navigator.mediaSession.setActionHandler('pause', null);
			}
		};
	});

	// The picture breathes with the sound; it holds still with reduced motion.
	$effect(() => {
		if (status !== 'playing' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
		let shown = 0;
		let frame = requestAnimationFrame(function tick() {
			shown += ((controller?.level() ?? 0) - shown) * 0.2;
			screen.style.setProperty('--level', shown.toFixed(3));
			frame = requestAnimationFrame(tick);
		});
		return () => {
			cancelAnimationFrame(frame);
			screen.style.setProperty('--level', '0');
		};
	});

	$effect(() => {
		if (status !== 'playing') return;
		line = controller?.line() ?? null;
		const timer = setInterval(() => (line = controller?.line() ?? null), 100);
		return () => clearInterval(timer);
	});

	/** Uneven bars look like a meter, not a loading animation. */
	const BARS = Array.from({ length: 32 }, (_, i) => 0.35 + 0.65 * Math.abs(Math.sin(i * 2.4)));

	function updateMediaSession(v: PlayerView) {
		if (!('mediaSession' in navigator)) return;
		navigator.mediaSession.playbackState =
			v.status === 'playing' ? 'playing' : v.status === 'paused' ? 'paused' : 'none';
	}

	// The countdown follows the audio clock. Reduced motion: whole seconds only.
	$effect(() => {
		if (status !== 'playing' || view?.timeoutMs == null) return;
		const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
		let frame = requestAnimationFrame(function tick() {
			const left = controller?.remainingMs() ?? null;
			remaining = calm && left !== null ? Math.ceil(left / 1000) * 1000 : left;
			frame = requestAnimationFrame(tick);
		});
		return () => cancelAnimationFrame(frame);
	});
</script>

<svelte:head>
	<title>{BRAND_NAME}</title>
</svelte:head>

<main
	class="player"
	class:dim
	data-player-state={status}
	data-node-id={node.id}
	data-node-type={node.type}
>
	<header>
		<a class="back" href={resolve('/library')}>
			<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M15 5l-7 7 7 7" /></svg
			>
			All rooms
		</a>
		<div class="toggles">
			{#if play.host}
				<button
					type="button"
					class="toggle"
					aria-pressed={reading}
					onclick={() => (reading = !reading)}
				>
					Words
				</button>
			{/if}
			<button type="button" class="toggle" aria-pressed={dim} onclick={() => (dim = !dim)}>
				Dim screen
			</button>
		</div>
	</header>

	<div class="room">
		<section class="stage" aria-label="Screen">
			<div class="screen" class:cam={play.host} bind:this={screen}>
				{#if play.host}
					{@const src = resolve('/chat/[characterId]/portrait', { characterId: play.host.id })}
					<img class="behind" {src} alt="" width="768" height="1024" />
					<img class="host" {src} alt="" width="768" height="1024" />
					<!-- All there from the start, so a change of mood is a fade and not a wait. -->
					{#each play.host.looks as l (l)}
						<img
							class="host mood"
							class:shown={l === look}
							src="{src}?look={l}"
							alt=""
							width="768"
							height="1024"
						/>
					{/each}
					{#if line && reading && active}<p class="words">{line}</p>{/if}
					<p class="name">{play.host.name} <span>AI character</span></p>
				{:else}
					<RoomScene realm={play.session.realm} seed={play.id} />
				{/if}
				<p class="status" class:on={status === 'playing'} role="status">{MESSAGE[status]}</p>
				{#if status === 'loading'}
					<span class="center"><Leader /></span>
				{:else if counting && node.type === 'choice'}
					<span class="corner"><Leader remainingMs={remaining!} totalMs={view!.timeoutMs!} /></span>
				{/if}
				<div class="bars" aria-hidden="true">
					{#each BARS as weight, i (i)}<span style:--weight={weight}></span>{/each}
				</div>
			</div>
			<div class="about" class:idle={status === 'idle'}>
				<h1>{play.title}</h1>
				{#if play.session.tags?.length}<p class="tags">{play.session.tags.join(' · ')}</p>{/if}
				{#if play.summary}<p class="summary">{play.summary}</p>{/if}
			</div>
		</section>

		<section class="panel" aria-label="Room">
			<!-- Focusable, because it scrolls. -->
			<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
			<div class="log" role="log" aria-label="What happened" tabindex="0" bind:this={logBox}>
				<p class="line"><b>Room</b> Put your headphones on. Your choices show up here.</p>
				{#each log as line (line.id)}
					<p class="line" class:you={line.who === 'You'}><b>{line.who}</b> {line.text}</p>
				{/each}
			</div>

			<div class="controls">
				{#if status === 'idle'}
					<Button full disabled={!view} onclick={() => void controller?.begin()}>
						{resumable ? 'Continue' : 'Begin'}
					</Button>
					{#if resumable}
						<Button
							full
							variant="secondary"
							disabled={!view}
							onclick={() => void controller?.begin({ restart: true })}
						>
							Play from the top
						</Button>
					{/if}
				{:else if status === 'error'}
					<Notice tone="error" title="The sound couldn't be loaded">
						<p>Check your connection, then try again. Your place is kept.</p>
					</Notice>
					<Button full onclick={() => void controller?.retry()}>Try again</Button>
				{:else if status === 'done'}
					{#if allEndings > 1}
						<div class="ending">
							<p class="found">{found.length} of {allEndings} endings found</p>
							<p>
								{hidden === 0
									? "You've seen every way out of this room."
									: hidden === 1
										? 'One is still hidden. Choose differently to find it.'
										: `${hidden} are still hidden. Choose differently to find them.`}
							</p>
						</div>
					{/if}
					<Button full onclick={() => void controller?.begin({ restart: true })}>
						{hidden > 0 ? 'Go back in' : 'Play again'}
					</Button>
					<Button full variant="secondary" href="/library">Back to all rooms</Button>
				{:else if active && node.type === 'choice'}
					{#each node.options as option, i (i)}
						<ChoiceButton
							index={i}
							label={option.label}
							disabled={status !== 'playing'}
							onclick={() => act(option.label, { type: 'choose', option: i })}
						/>
					{/each}
				{:else if active && node.type === 'timer' && remaining !== null}
					<button
						type="button"
						class="timer"
						aria-label="Tap to move on"
						disabled={status !== 'playing'}
						onclick={() => act('Ready', { type: 'tap' })}
					>
						<Leader size="timer" decorative remainingMs={remaining} totalMs={node.timeoutMs} />
					</button>
				{:else if active && node.type === 'loop'}
					<Button
						full
						disabled={status !== 'playing'}
						onclick={() => act('Move on', { type: 'tap' })}
					>
						Move on
					</Button>
				{/if}
				{#if active}
					<Button full variant="secondary" onclick={() => void controller?.togglePause()}>
						{status === 'paused' ? 'Resume' : 'Pause'}
					</Button>
				{/if}
			</div>
		</section>
	</div>

	{#if more.length && !dim}
		<section class="more" aria-labelledby="more">
			<h2 id="more">More rooms</h2>
			<RoomCards rooms={more} />
		</section>
	{/if}
</main>

<style>
	.player {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-2);
		max-inline-size: 1680px;
		margin-inline: auto;
		padding: max(0px, env(safe-area-inset-top)) var(--gutter)
			max(var(--space-4), env(safe-area-inset-bottom));
	}

	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	.back,
	.toggle {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		min-block-size: var(--tap-min);
		color: var(--color-fg-muted);
		font: inherit;
		font-weight: var(--weight-strong);
		text-decoration: none;
	}

	.back svg {
		inline-size: var(--space-3);
		fill: none;
		stroke: currentcolor;
		stroke-width: 2;
	}

	.toggle {
		padding-inline: var(--space-1);
		white-space: nowrap;
		border: 1px solid transparent;
		border-radius: var(--radius);
		background: none;
		cursor: pointer;
	}

	.toggles {
		display: flex;
		gap: var(--space-1);
	}

	.toggle[aria-pressed='true'] {
		border-color: var(--color-border-strong);
		color: var(--color-fg);
	}

	/* Phone: one screenful, with the controls at the bottom, near the thumb. */
	.room {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		grid-template-rows: auto 1fr;
		gap: var(--space-2);
		min-block-size: calc(100dvh - var(--tap-min) - var(--space-3));
	}

	.stage {
		display: grid;
		align-content: start;
		gap: var(--space-2);
	}

	.screen {
		position: relative;
		overflow: hidden;
		aspect-ratio: 16 / 9;
		margin-inline: calc(-1 * var(--gutter));
		background: var(--color-surface);
	}

	/* Someone is there: a taller picture, as on a call. */
	.screen.cam {
		aspect-ratio: auto;
		/* What is left after the title, the log and the buttons. */
		block-size: clamp(200px, 100dvh - 480px, 640px);
	}

	.host,
	.behind {
		position: absolute;
		inset: 0;
		inline-size: 100%;
		block-size: 100%;
		object-fit: cover;
		object-position: 50% 12%;
	}

	/* The light on them follows the voice. */
	.host {
		filter: brightness(calc(0.86 + var(--level, 0) * 0.5));
	}

	.behind {
		display: none;
		filter: blur(24px) brightness(0.45);
		transform: scale(1.1);
	}

	.mood {
		opacity: 0;
		transition: opacity var(--dur-slow) var(--ease);
	}

	.mood.shown {
		opacity: 1;
	}

	.words {
		position: absolute;
		inset-inline: var(--space-2);
		inset-block-end: calc(12% + var(--space-3));
		inline-size: fit-content;
		max-inline-size: 48ch;
		margin-inline: auto;
		padding: var(--space-1) var(--space-2);
		border-radius: var(--radius);
		background: var(--color-dominant);
		text-align: center;
		text-wrap: balance;
	}

	.name {
		position: absolute;
		inset-block-start: var(--space-2);
		inset-inline-start: var(--space-2);
		padding-inline: var(--space-1);
		border-radius: var(--radius);
		background: var(--color-dominant);
		font-size: var(--text-sm);
		line-height: var(--lh-sm);
		font-weight: var(--weight-strong);
	}

	.name span {
		color: var(--color-fg-muted);
		font-weight: var(--weight-body);
	}

	/* Under the name. */
	.cam .status {
		inset-block-start: calc(var(--space-2) + var(--space-4));
	}

	.cam .bars {
		block-size: 12%;
	}

	@media (prefers-reduced-motion: no-preference) {
		.host {
			animation: breathe 7s ease-in-out infinite alternate;
		}
	}

	@keyframes breathe {
		to {
			transform: scale(1.03) translateY(-0.6%);
		}
	}

	.status {
		position: absolute;
		inset-block-start: var(--space-2);
		inset-inline-start: var(--space-2);
		display: flex;
		align-items: center;
		gap: var(--space-1);
		padding-inline: var(--space-1);
		border-radius: var(--radius);
		background: var(--color-dominant);
		color: var(--color-fg);
		font-size: var(--text-sm);
		line-height: var(--lh-sm);
		font-weight: var(--weight-strong);
	}

	.status:empty {
		visibility: hidden;
	}

	.status.on::before {
		content: '';
		inline-size: var(--space-1);
		block-size: var(--space-1);
		border-radius: 50%;
		background: var(--color-accent);
	}

	.center,
	.corner {
		position: absolute;
		display: grid;
		padding: var(--space-1);
		border-radius: 50%;
		background: var(--color-dominant);
	}

	.center {
		inset: 0;
		place-self: center;
		margin: auto;
		inline-size: max-content;
		block-size: max-content;
	}

	.corner {
		inset-block-start: var(--space-2);
		inset-inline-end: var(--space-2);
	}

	.bars {
		position: absolute;
		inset-inline: var(--space-2);
		inset-block-end: var(--space-2);
		display: flex;
		align-items: end;
		gap: 3px;
		block-size: 28%;
	}

	.bars span {
		flex: 1;
		block-size: 100%;
		background: var(--color-fg);
		opacity: 0.75;
		transform: scaleY(calc(0.03 + var(--level, 0) * var(--weight)));
		transform-origin: bottom;
	}

	.about {
		display: grid;
	}

	h1 {
		font-size: var(--text-xl);
		line-height: var(--lh-xl);
	}

	.ending {
		padding: var(--space-2);
		border: 1px solid var(--color-gold);
		border-radius: var(--radius);
		color: var(--color-fg-muted);
		font-size: var(--text-sm);
		line-height: var(--lh-sm);
	}

	.found {
		color: var(--color-gold);
		font-family: var(--font-display);
		font-size: var(--text-lg);
		line-height: var(--lh-lg);
	}

	.tags,
	.summary {
		color: var(--color-fg-muted);
		font-size: var(--text-sm);
		line-height: var(--lh-sm);
	}

	/* On a phone the story's opening lines make room once it starts. */
	.about:not(.idle) .summary {
		display: none;
	}

	.panel {
		display: grid;
		grid-template-rows: minmax(var(--space-10), 1fr) auto;
		gap: var(--space-2);
		min-block-size: 0;
	}

	.log {
		overflow-y: auto;
		max-block-size: 88px;
		overscroll-behavior: contain;
	}

	.line {
		padding-block: 2px;
		font-size: var(--text-sm);
		line-height: var(--lh-sm);
		color: var(--color-fg-muted);
	}

	.line b {
		margin-inline-end: 4px;
		color: var(--color-fg);
	}

	.line.you,
	.line.you b {
		color: var(--color-accent);
	}

	.controls {
		display: grid;
		align-content: end;
		gap: var(--space-1);
	}

	.timer {
		justify-self: center;
		padding: 0;
		border: 0;
		border-radius: 50%;
		background: none;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.more {
		display: grid;
		gap: var(--space-2);
		padding-block-start: var(--space-3);
		border-block-start: 1px solid var(--color-border);
	}

	/* A short phone: the words take the meter's place, below the face. */
	@media (max-width: 999px) and (max-height: 740px) {
		.cam .bars {
			display: none;
		}

		.words {
			inset-block-end: var(--space-1);
			padding-block: 0;
		}
	}

	@media (min-width: 1000px) {
		.room {
			grid-template-columns: minmax(0, 1fr) 376px;
			grid-template-rows: auto;
			min-block-size: 0;
		}

		.screen {
			max-block-size: calc(100dvh - 176px);
			inline-size: 100%;
			margin-inline: 0;
			border-radius: var(--radius);
		}

		.about:not(.idle) .summary {
			display: block;
		}

		.screen.cam {
			aspect-ratio: 16 / 9;
			block-size: auto;
		}

		.behind {
			display: block;
		}

		.host {
			object-fit: contain;
		}

		.panel {
			grid-template-rows: minmax(0, 1fr) auto;
			max-block-size: calc(100dvh - 88px);
			min-block-size: 480px;
			border: 1px solid var(--color-border);
			border-radius: var(--radius);
			background: var(--color-surface);
		}

		.log {
			max-block-size: none;
			padding: var(--space-2);
		}

		.controls {
			padding: var(--space-2);
			border-block-start: 1px solid var(--color-border);
		}
	}

	/* House lights further down. The colours change here; the page behind follows. */
	.dim {
		--color-fg: var(--dim-fg);
		--color-fg-muted: var(--dim-fg);
		--color-fg-subtle: var(--dim-fg);
		--color-accent: var(--dim-accent);
		--color-accent-hover: var(--dim-accent);
		--color-gold: var(--dim-fg);
		--color-surface: var(--dim-bg);
		--color-dominant: var(--dim-bg);
		color: var(--color-fg);
	}

	.dim :global(.scene),
	.dim .host,
	.dim .behind {
		opacity: 0.3;
	}

	:global(body:has(.player.dim)) {
		background: var(--dim-bg);
	}
</style>

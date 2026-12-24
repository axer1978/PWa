<!-- The player: full screen, controls in the thumb zone (DESIGN.md, Layout). -->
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

	interface Props {
		play: PlayPageSession;
		progress: ProgressDto | null;
	}

	let { play, progress }: Props = $props();

	let controller: PlayerController | null = null;
	let view = $state.raw<PlayerView | null>(null);
	let remaining = $state<number | null>(null);
	let dim = $state(false);

	// The page passes a new session through {#key}, so the first values are the only ones.
	// svelte-ignore state_referenced_locally
	const resumable = progress && !progress.done && progress.nodeId !== play.session.start;

	let status = $derived(view?.status ?? 'idle');
	let node = $derived(view?.node ?? play.session.nodes.find((n) => n.id === play.session.start)!);
	let active = $derived(status === 'playing' || status === 'paused');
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
		<a class="back" href={resolve('/library')}>Library</a>
	</header>

	<section class="stage">
		<h1>{play.title}</h1>
		<p class="status" role="status">{MESSAGE[status]}</p>
		{#if status === 'loading'}
			<Leader />
		{:else if counting && node.type === 'choice'}
			<Leader remainingMs={remaining!} totalMs={view!.timeoutMs!} />
		{/if}
	</section>

	<section class="controls" aria-label="Controls">
		{#if status === 'idle'}
			{#if play.summary}<p class="summary">{play.summary}</p>{/if}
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
			<Button full onclick={() => void controller?.begin({ restart: true })}>Play again</Button>
			<Button full variant="secondary" href="/library">Back to your library</Button>
		{:else if active && node.type === 'choice'}
			{#each node.options as option, i (i)}
				<ChoiceButton
					index={i}
					label={option.label}
					disabled={status !== 'playing'}
					onclick={() => controller?.dispatch({ type: 'choose', option: i })}
				/>
			{/each}
		{:else if active && node.type === 'timer' && remaining !== null}
			<button
				type="button"
				class="timer"
				aria-label="Tap to move on"
				disabled={status !== 'playing'}
				onclick={() => controller?.dispatch({ type: 'tap' })}
			>
				<Leader size="timer" decorative remainingMs={remaining} totalMs={node.timeoutMs} />
			</button>
			<p class="hint">Tap when you're ready, or wait.</p>
		{:else if active && node.type === 'loop'}
			<Button
				full
				disabled={status !== 'playing'}
				onclick={() => controller?.dispatch({ type: 'tap' })}
			>
				Move on
			</Button>
			<p class="hint">This part repeats until you do.</p>
		{/if}
	</section>

	<footer>
		{#if active}
			<Button variant="secondary" onclick={() => void controller?.togglePause()}>
				{status === 'paused' ? 'Resume' : 'Pause'}
			</Button>
		{/if}
		<button type="button" class="toggle" aria-pressed={dim} onclick={() => (dim = !dim)}>
			Dim screen
		</button>
	</footer>
</main>

<style>
	.player {
		display: grid;
		grid-template-rows: auto 1fr auto auto;
		gap: var(--space-2);
		inline-size: 100%;
		max-inline-size: calc(var(--content-max) + 2 * var(--gutter));
		min-block-size: 100dvh;
		margin-inline: auto;
		padding: max(var(--space-1), env(safe-area-inset-top)) var(--gutter)
			max(var(--space-2), env(safe-area-inset-bottom));
	}

	.back,
	.toggle {
		display: inline-flex;
		align-items: center;
		min-block-size: var(--tap-min);
		color: var(--color-fg-muted);
		font: inherit;
		font-weight: var(--weight-strong);
		text-decoration: none;
	}

	.toggle {
		padding-inline: var(--space-2);
		border: 1px solid transparent;
		border-radius: var(--radius);
		background: none;
		cursor: pointer;
	}

	.toggle[aria-pressed='true'] {
		border-color: var(--color-border-strong);
		color: var(--color-fg);
	}

	.stage {
		display: grid;
		align-content: center;
		justify-items: center;
		gap: var(--space-2);
		text-align: center;
	}

	.status {
		min-block-size: var(--lh-sm);
		color: var(--color-fg-muted);
		font-size: var(--text-sm);
		line-height: var(--lh-sm);
	}

	.controls {
		display: grid;
		align-content: end;
		gap: var(--space-2);
		min-block-size: 38dvh;
	}

	.summary,
	.hint {
		color: var(--color-fg-muted);
		text-align: center;
		justify-self: center;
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

	footer {
		display: flex;
		align-items: center;
		justify-content: space-between;
		min-block-size: var(--space-8);
	}

	/* House lights further down. The colours change here; the page behind follows. */
	.dim {
		--color-fg: var(--dim-fg);
		--color-fg-muted: var(--dim-fg);
		--color-fg-subtle: var(--dim-fg);
		--color-accent: var(--dim-accent);
		--color-accent-hover: var(--dim-accent);
		color: var(--color-fg);
	}

	:global(body:has(.player.dim)) {
		background: var(--dim-bg);
	}
</style>

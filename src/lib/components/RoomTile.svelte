<!-- One room or character in a grid: a picture, and its name under it. The whole tile is the link. -->
<script lang="ts">
	import { onMount } from 'svelte';
	import RoomScene from './RoomScene.svelte';
	import TileClip from './TileClip.svelte';

	interface Props {
		href: string;
		scene: string;
		/** A character's portrait, to show instead of the place. */
		picture?: string | null;
		/** Their moving picture: plays under the pointer, or in view on a touch screen. */
		clip?: string | null;
		title: string;
		badge?: string | null;
		locked?: boolean;
		/** Small lines under the name. */
		meta?: string | null;
		note?: string | null;
		/** Steps back while another tile is the answer. */
		faded?: boolean;
	}

	let {
		href,
		scene,
		picture = null,
		clip = null,
		title,
		badge = null,
		locked = false,
		meta = null,
		note = null,
		faded = false
	}: Props = $props();

	let tile: HTMLAnchorElement;
	let pointed = $state(false);
	let inView = $state(false);
	let still = $state(true);

	onMount(() => {
		if (!clip) return;
		const { saveData } = (navigator as { connection?: { saveData?: boolean } }).connection ?? {};
		still = saveData || matchMedia('(prefers-reduced-motion: reduce)').matches;
		if (still || matchMedia('(hover: hover)').matches) return;
		const seen = new IntersectionObserver(([e]) => (inView = e!.isIntersecting), {
			threshold: 0.7
		});
		seen.observe(tile);
		return () => seen.disconnect();
	});
</script>

<!-- Callers build the address with resolve(). -->
<!-- eslint-disable svelte/no-navigation-without-resolve -->
<a
	class="tile"
	class:faded
	{href}
	bind:this={tile}
	onpointerenter={(e) => (pointed = e.pointerType === 'mouse')}
	onpointerleave={() => (pointed = false)}
	onfocus={() => (pointed = true)}
	onblur={() => (pointed = false)}
>
	<!-- eslint-enable svelte/no-navigation-without-resolve -->
	<span class="card">
		<span class="picture">
			{#if picture}
				<!-- The name is right below. -->
				<img src={picture} alt="" width="768" height="1024" loading="lazy" decoding="async" />
				{#if clip && !still}<TileClip src={clip} active={pointed || inView} />{/if}
			{:else}
				<RoomScene {scene} />
			{/if}
		</span>
		{#if badge}<span class="badge">{badge}</span>{/if}
		{#if locked}
			<svg class="lock" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
				<rect x="6" y="11" width="12" height="8" rx="2" />
				<path d="M9 11V8.5a3 3 0 0 1 6 0V11" />
			</svg>
		{/if}
	</span>
	<span class="name">{title}</span>
	{#if meta}<span class="meta">{meta}</span>{/if}
	{#if note}<span class="note">{note}</span>{/if}
</a>

<style>
	.tile {
		display: grid;
		align-content: start;
		color: var(--color-fg);
		text-decoration: none;
	}

	.tile:hover {
		color: var(--color-fg);
	}

	.card {
		position: relative;
		display: block;
		overflow: hidden;
		aspect-ratio: 3 / 4;
		margin-block-end: var(--space-2);
		border-radius: var(--radius-lg);
		background: var(--color-surface);
		transition: transform var(--dur-fast) var(--ease);
	}

	/* A hairline over the picture, so dark pictures keep their edge. */
	.card::after {
		content: '';
		position: absolute;
		inset: 0;
		border: 1px solid var(--color-border);
		border-radius: inherit;
		transition: border-color var(--dur-base) var(--ease);
	}

	.picture {
		position: absolute;
		inset: 0;
		transition:
			transform var(--dur-slow) var(--ease),
			opacity var(--dur-base) var(--ease);
	}

	.picture > img {
		display: block;
		inline-size: 100%;
		block-size: 100%;
		object-fit: cover;
	}

	.picture :global(.scene) {
		transition: filter var(--dur-slow) var(--ease);
	}

	.tile:hover .card,
	.tile:focus-visible .card {
		--level: 0.8;
	}

	.tile:hover .card::after,
	.tile:focus-visible .card::after {
		border-color: var(--color-accent);
	}

	.tile:hover .picture {
		transform: scale(1.05);
	}

	.tile:active .card {
		transform: scale(0.985);
	}

	.badge,
	.lock {
		position: absolute;
		inset-block-start: var(--space-2);
		border-radius: var(--radius-pill);
	}

	.badge {
		inset-inline-start: var(--space-2);
		padding: 0 var(--space-2);
		background: var(--color-accent);
		color: var(--color-on-accent);
		font-size: var(--text-xs);
		line-height: var(--space-4);
		font-weight: var(--weight-strong);
	}

	.lock {
		inset-inline-end: var(--space-2);
		inline-size: var(--space-4);
		padding: 6px;
		background: var(--color-glass);
		fill: none;
		stroke: var(--color-fg);
		stroke-width: 1.5;
	}

	.name {
		font-weight: var(--weight-strong);
		letter-spacing: -0.01em;
		text-wrap: balance;
	}

	.meta,
	.note {
		font-size: var(--text-sm);
		line-height: var(--lh-sm);
		color: var(--color-fg-muted);
	}

	.note {
		color: var(--color-gold);
	}

	@media (max-width: 599px) {
		.card {
			margin-block-end: var(--space-1);
		}

		.badge,
		.lock {
			inset-block-start: var(--space-1);
		}

		.badge {
			inset-inline-start: var(--space-1);
		}

		.lock {
			inset-inline-end: var(--space-1);
		}
	}

	/* The picture steps back, never the words. */
	.faded .picture {
		opacity: 0.25;
	}
</style>

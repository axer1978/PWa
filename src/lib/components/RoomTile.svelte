<!-- One room in a grid: a door with a scene behind it. The whole tile is the link. -->
<script lang="ts">
	import { REALMS, type RealmId } from '$lib/realms';
	import RoomScene from './RoomScene.svelte';

	interface Props {
		href: string;
		realm: RealmId;
		seed: string;
		/** A picture to show instead of the realm's scene. */
		picture?: string | null;
		title?: string;
		badge?: string | null;
		locked?: boolean;
		/** Small lines under the name. */
		meta?: string | null;
		note?: string | null;
	}

	let {
		href,
		realm,
		seed,
		picture = null,
		title = REALMS[realm].name,
		badge = null,
		locked = false,
		meta = null,
		note = null
	}: Props = $props();
</script>

<!-- Callers build the address with resolve(). -->
<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
<a class="tile" {href}>
	<span class="door">
		{#if picture}
			<!-- The name is right below. -->
			<img class="scene" src={picture} alt="" width="768" height="1024" />
		{:else}
			<RoomScene {realm} {seed} />
		{/if}
		{#if badge}<span class="badge">{badge}</span>{/if}
		{#if locked}
			<svg class="lock" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
				<rect x="5" y="11" width="14" height="9" rx="1.5" />
				<path d="M8 11V8a4 4 0 0 1 8 0v3" />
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
		text-align: center;
		text-decoration: none;
	}

	.tile:hover {
		color: var(--color-fg);
	}

	/* The arch is the signature shape: every room is a doorway. */
	.door {
		position: relative;
		display: block;
		aspect-ratio: 3 / 4;
		margin-block-end: var(--space-1);
		overflow: hidden;
		border: 1px solid var(--color-border-strong);
		border-radius: 999px 999px var(--radius) var(--radius);
		transition: border-color var(--dur-base) var(--ease);
	}

	img {
		display: block;
		inline-size: 100%;
		block-size: 100%;
		object-fit: cover;
	}

	.door :global(.scene) {
		transition: transform var(--dur-slow) var(--ease);
	}

	.tile:hover .door,
	.tile:focus-visible .door {
		--level: 0.6;
		border-color: var(--color-accent);
	}

	.tile:hover .door :global(.scene) {
		transform: scale(1.06);
	}

	.badge,
	.lock {
		position: absolute;
		inset-block-end: var(--space-1);
		border-radius: var(--radius);
	}

	.badge {
		inset-inline-start: var(--space-1);
		padding: 0 var(--space-1);
		background: var(--color-accent);
		color: var(--color-on-accent);
		font-size: var(--text-xs);
		line-height: var(--space-3);
		font-weight: var(--weight-strong);
	}

	.lock {
		inset-inline-end: var(--space-1);
		inline-size: var(--space-4);
		padding: 4px;
		background: var(--color-dominant);
		fill: none;
		stroke: var(--color-fg);
		stroke-width: 1.8;
	}

	.name {
		font-family: var(--font-display);
		font-size: var(--text-lg);
		line-height: var(--lh-md);
		font-weight: var(--weight-display);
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
</style>

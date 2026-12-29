<!-- One room, larger than a tile: "continue" and "tonight's room". Gated pages only. -->
<script lang="ts">
	import { resolve } from '$app/paths';
	import type { RoomCard } from '$lib/rooms';
	import RoomScene from './RoomScene.svelte';

	interface Props {
		room: RoomCard;
		label: string;
		action: string;
	}

	let { room, label, action }: Props = $props();
</script>

<div>
	<a class="banner bezel" href={resolve('/play/[sessionId]', { sessionId: room.id })}>
		<span class="picture">
			<RoomScene scene={room.scene} sizes="(min-width: 1000px) 60vw, 100vw" eager />
		</span>
		<span class="text">
			<span class="label">{label}</span>
			<span class="name">{room.title}</span>
			{#if room.summary}<span class="summary">{room.summary}</span>{/if}
			<span class="action">
				{action}
				<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"
					><path d="M6 12h12M13 7l5 5-5 5" /></svg
				>
			</span>
		</span>
	</a>
</div>

<style>
	div {
		container-type: inline-size;
	}

	.banner {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		color: var(--color-fg);
		text-decoration: none;
		transition: border-color var(--dur-base) var(--ease);
	}

	.banner:hover,
	.banner:focus-visible {
		--level: 0.6;
		border-color: var(--color-border-strong);
		color: var(--color-fg);
	}

	.picture {
		position: relative;
		overflow: hidden;
		aspect-ratio: 16 / 9;
	}

	.picture :global(.scene) {
		transition:
			transform var(--dur-slow) var(--ease),
			filter var(--dur-slow) var(--ease);
	}

	.banner:hover .picture :global(.scene) {
		transform: scale(1.03);
	}

	.text {
		display: grid;
		align-content: center;
		justify-items: start;
		gap: var(--space-1);
		padding: var(--space-3) var(--space-2);
	}

	.name {
		font-size: var(--text-xl);
		line-height: var(--lh-xl);
		font-weight: var(--weight-display);
		letter-spacing: var(--tracking-display);
		text-wrap: balance;
	}

	.summary {
		max-inline-size: 48ch;
		color: var(--color-fg-muted);
	}

	.action {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
		margin-block-start: var(--space-1);
		font-weight: var(--weight-strong);
	}

	.action svg {
		inline-size: var(--space-5);
		padding: var(--space-1);
		border-radius: 50%;
		background: var(--color-accent);
		fill: none;
		stroke: var(--color-on-accent);
		stroke-width: 1.8;
		transition: transform var(--dur-base) var(--ease);
	}

	.banner:hover .action svg {
		transform: translateX(4px);
	}

	/* Wide enough for the words to sit beside the picture. */
	@container (min-width: 720px) {
		.banner {
			grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
		}

		.picture {
			aspect-ratio: auto;
			min-block-size: 360px;
		}

		.picture :global(.scene) {
			position: absolute;
			inset: 0;
		}

		.text {
			padding: var(--space-4) var(--space-5);
		}
	}
</style>

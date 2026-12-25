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

<a class="banner" href={resolve('/play/[sessionId]', { sessionId: room.id })}>
	<span class="picture"><RoomScene realm={room.realm} seed={room.id} /></span>
	<span class="text">
		<span class="label">{label}</span>
		<span class="name">{room.title}</span>
		{#if room.summary}<span class="summary">{room.summary}</span>{/if}
		<span class="action">{action}</span>
	</span>
</a>

<style>
	.banner {
		display: grid;
		grid-template-columns: minmax(112px, 40%) minmax(0, 1fr);
		overflow: hidden;
		border: 1px solid var(--color-border-strong);
		border-radius: var(--radius);
		background: var(--color-surface);
		color: var(--color-fg);
		text-decoration: none;
		transition: border-color var(--dur-base) var(--ease);
	}

	.banner:hover,
	.banner:focus-visible {
		--level: 0.6;
		border-color: var(--color-accent);
		color: var(--color-fg);
	}

	/* The text sets the height; the picture fills it. */
	.picture {
		position: relative;
		min-block-size: 176px;
	}

	.picture :global(.scene) {
		position: absolute;
		inset: 0;
	}

	.text {
		display: grid;
		align-content: center;
		gap: var(--space-1);
		padding: var(--space-2) var(--space-3);
	}

	.name {
		font-family: var(--font-display);
		font-size: var(--text-xl);
		line-height: var(--lh-lg);
		font-weight: var(--weight-display);
	}

	.summary {
		color: var(--color-fg-muted);
		font-size: var(--text-sm);
		line-height: var(--lh-sm);
	}

	.action {
		color: var(--color-accent);
		font-weight: var(--weight-strong);
	}
</style>

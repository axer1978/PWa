<script lang="ts">
	import { resolve } from '$app/paths';
	import PageShell from '$lib/components/PageShell.svelte';
	import RoomGrid from '$lib/components/RoomGrid.svelte';
	import RoomTile from '$lib/components/RoomTile.svelte';

	let { data } = $props();
</script>

<PageShell title="Chat" signedIn wide>
	<header>
		<h1>Who do you want to talk to?</h1>
		<p>
			They're AI characters, not real people. They remember what you tell them, and they answer.
		</p>
		<p class="left">
			{data.left}
			{data.left === 1 ? 'message' : 'messages'} left today.
			{#if !data.subscribed}
				<a href={resolve('/pricing')}>Get {data.perDay} a day with a plan</a>
			{/if}
		</p>
	</header>
	<RoomGrid large>
		{#each data.characters as c (c.id)}
			<li>
				<RoomTile
					href={resolve('/chat/[characterId]', { characterId: c.id })}
					scene="{c.realm}-1"
					picture={c.portrait
						? resolve('/chat/[characterId]/portrait', { characterId: c.id })
						: null}
					clip={c.moves
						? `${resolve('/chat/[characterId]/portrait', { characterId: c.id })}?clip=idle`
						: null}
					title="{c.name}, {c.age}"
					meta={c.tagline}
				/>
			</li>
		{/each}
	</RoomGrid>
</PageShell>

<style>
	header {
		display: grid;
		gap: var(--space-1);
		margin-block-end: var(--space-4);
	}

	header p {
		color: var(--color-fg-muted);
	}

	.left {
		font-size: var(--text-sm);
	}
</style>

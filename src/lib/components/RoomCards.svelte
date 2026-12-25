<!-- A grid of rooms the listener may browse. Gated pages only: it shows titles. -->
<script lang="ts">
	import { resolve } from '$app/paths';
	import type { RoomCard } from '$lib/rooms';
	import RoomGrid from './RoomGrid.svelte';
	import RoomTile from './RoomTile.svelte';

	let { rooms }: { rooms: RoomCard[] } = $props();

	const STATUS = {
		locked: 'Needs a plan',
		started: 'Continue where you left off',
		finished: 'Completed',
		new: null
	} as const;

	/** Only rooms with something left to find, or fully found, get the gold line. */
	function endings({ endings: { found, total } }: RoomCard) {
		if (!found.length || total < 2) return null;
		return found.length === total
			? `All ${total} endings found`
			: `${found.length} of ${total} endings found`;
	}

	function meta(r: RoomCard) {
		return (
			STATUS[r.status] ??
			(r.endings.total === 1 ? 'One ending' : `${r.endings.total} hidden endings`)
		);
	}
</script>

<RoomGrid>
	{#each rooms as r (r.id)}
		<li>
			<RoomTile
				href={resolve('/play/[sessionId]', { sessionId: r.id })}
				realm={r.realm}
				seed={r.id}
				title={r.title}
				badge={r.free ? 'Free' : null}
				locked={r.status === 'locked'}
				meta={meta(r)}
				note={endings(r)}
			/>
		</li>
	{/each}
</RoomGrid>

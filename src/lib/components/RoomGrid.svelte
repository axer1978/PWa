<!-- Lays out room tiles: two across on a phone, as many as fit on a big screen.
     `fill` stretches a short row to the full width instead of leaving a gap. -->
<script lang="ts">
	import type { Snippet } from 'svelte';

	let { children, fill = false }: { children: Snippet; fill?: boolean } = $props();
</script>

<ul class:fill>{@render children()}</ul>

<style>
	ul {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 136px), 1fr));
		gap: var(--space-3) var(--space-2);
		padding: 0;
		list-style: none;
	}

	ul > :global(li) {
		min-inline-size: 0;
		max-inline-size: none;
	}

	@media (min-width: 700px) {
		ul {
			grid-template-columns: repeat(auto-fill, minmax(184px, 1fr));
		}

		ul.fill {
			grid-template-columns: repeat(auto-fit, minmax(184px, 1fr));
		}
	}
</style>

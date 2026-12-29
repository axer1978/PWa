<!-- Lays out tiles: two across on a phone, as many as fit on a big screen.
     `fill` stretches a short row to the full width; `large` is for faces. -->
<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		children: Snippet;
		fill?: boolean;
		large?: boolean;
	}

	let { children, fill = false, large = false }: Props = $props();
</script>

<ul class:fill class:large>{@render children()}</ul>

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
			grid-template-columns: repeat(auto-fill, minmax(216px, 1fr));
			gap: var(--space-4) var(--space-3);
		}

		ul.fill {
			grid-template-columns: repeat(auto-fit, minmax(176px, 1fr));
		}

		ul.large {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}
	}
</style>

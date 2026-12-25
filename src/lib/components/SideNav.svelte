<!-- Filters: a column beside the grid on big screens, a sideways-scrolling row on phones. -->
<script lang="ts">
	interface Item {
		label: string;
		href: string;
		count?: number;
		current?: boolean;
	}

	interface Props {
		label: string;
		groups: { title: string; items: Item[] }[];
	}

	let { label, groups }: Props = $props();
</script>

<nav aria-label={label}>
	{#each groups as group (group.title)}
		<div class="group">
			<p class="label">{group.title}</p>
			<ul>
				{#each group.items as item (item.href)}
					<li>
						<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
						<a href={item.href} aria-current={item.current ? 'page' : undefined}>
							<span>{item.label}</span>
							{#if item.count !== undefined}<span class="count">{item.count}</span>{/if}
						</a>
					</li>
				{/each}
			</ul>
		</div>
	{/each}
</nav>

<style>
	nav,
	ul {
		display: flex;
		gap: var(--space-1);
	}

	nav {
		overflow-x: auto;
		padding: var(--space-1) var(--gutter);
		border-block-end: 1px solid var(--color-border);
		scrollbar-width: none;
	}

	ul {
		padding: 0;
		list-style: none;
	}

	.label {
		position: absolute;
		inline-size: 1px;
		block-size: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}

	.group {
		position: relative;
	}

	a {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-1);
		min-block-size: var(--tap-min);
		padding-inline: var(--space-2);
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
		color: var(--color-fg-muted);
		font-size: var(--text-sm);
		text-decoration: none;
		white-space: nowrap;
	}

	a:hover {
		color: var(--color-fg);
		background: var(--color-surface-raised);
	}

	a[aria-current] {
		border-color: var(--color-accent);
		color: var(--color-fg);
		font-weight: var(--weight-strong);
	}

	.count {
		color: var(--color-fg-subtle);
		font-variant-numeric: tabular-nums;
		font-weight: var(--weight-body);
	}

	a:focus-visible {
		outline-offset: -2px;
	}

	@media (min-width: 1000px) {
		nav {
			display: grid;
			align-content: start;
			gap: var(--space-3);
			block-size: 100%;
			padding: var(--space-3) var(--space-2);
			border-block-end: 0;
			border-inline-end: 1px solid var(--color-border);
		}

		ul {
			display: grid;
			gap: 0;
		}

		.label {
			position: static;
			inline-size: auto;
			block-size: auto;
			clip-path: none;
			padding: 0 var(--space-2) var(--space-1);
		}

		a {
			border-color: transparent;
		}

		a[aria-current] {
			border-color: transparent;
			background: var(--color-surface-raised);
		}
	}
</style>

<script lang="ts">
	import { resolve } from '$app/paths';
	import EmptyState from '$lib/components/EmptyState.svelte';
	import PageShell from '$lib/components/PageShell.svelte';

	let { data } = $props();

	const STATUS = {
		locked: 'Needs a plan',
		started: 'Continue where you left off',
		finished: 'Completed',
		new: null
	} as const;
</script>

<!-- Gated (signed in + age verified): the first page that may show session titles. -->
<PageShell title="Library" signedIn>
	{#if data.sessions.length}
		<h1>Library</h1>
		<ul>
			{#each data.sessions as s (s.id)}
				<li>
					<a href={resolve('/play/[sessionId]', { sessionId: s.id })}>
						<span class="title">{s.title}</span>
						{#if s.summary}<span class="summary">{s.summary}</span>{/if}
						{#if s.free || STATUS[s.status]}
							<span class="label">
								{[s.free ? 'Free' : null, STATUS[s.status]].filter(Boolean).join(' · ')}
							</span>
						{/if}
					</a>
				</li>
			{/each}
		</ul>
	{:else}
		<h1 class="visually-hidden">Library</h1>
		<EmptyState title="Your library">
			<p>There are no sessions yet. Check back soon.</p>
		</EmptyState>
	{/if}
</PageShell>

<style>
	ul {
		display: grid;
		margin-block-start: var(--space-4);
		padding: 0;
		list-style: none;
	}

	a {
		display: grid;
		gap: var(--space-1);
		padding-block: var(--space-3);
		border-block-start: 1px solid var(--color-border);
		color: var(--color-fg);
		text-decoration: none;
	}

	li:last-child a {
		border-block-end: 1px solid var(--color-border);
	}

	.title {
		font-family: var(--font-display);
		font-size: var(--text-xl);
		line-height: var(--lh-xl);
	}

	a:hover .title {
		color: var(--color-accent);
	}

	.summary {
		color: var(--color-fg-muted);
	}
</style>

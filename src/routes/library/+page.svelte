<script lang="ts">
	import { resolve } from '$app/paths';
	import Button from '$lib/components/Button.svelte';
	import EmptyState from '$lib/components/EmptyState.svelte';
	import PageShell from '$lib/components/PageShell.svelte';
	import RoomBanner from '$lib/components/RoomBanner.svelte';
	import RoomCards from '$lib/components/RoomCards.svelte';
	import SideNav from '$lib/components/SideNav.svelte';

	import { REALMS } from '$lib/realms';

	let { data } = $props();

	const TITLE = { free: 'Free rooms', started: 'In progress', open: 'Unlocked for you' } as const;
	let title = $derived(
		data.show ? TITLE[data.show] : data.realm ? REALMS[data.realm].name : (data.tag ?? 'All rooms')
	);

	const base = resolve('/library');
	let groups = $derived([
		{
			title: 'Browse',
			items: [
				{
					label: 'All rooms',
					href: base,
					count: data.counts.all,
					current: !data.show && !data.realm && !data.tag
				},
				...(['free', 'started', 'open'] as const).map((show) => ({
					label: TITLE[show],
					href: `${base}?show=${show}`,
					count: data.counts[show],
					current: data.show === show
				}))
			]
		},
		{
			title: 'Realms',
			items: data.realms.map((r) => ({
				label: REALMS[r.id].name,
				href: `${base}?realm=${r.id}`,
				count: r.count,
				current: data.realm === r.id
			}))
		},
		{
			title: 'Tags',
			items: data.tags.map((t) => ({
				label: t.name,
				href: `${base}?tag=${encodeURIComponent(t.name)}`,
				count: t.count,
				current: data.tag === t.name
			}))
		}
	]);
</script>

<!-- Gated (signed in + age verified): the first page that may show session titles. -->
<PageShell title="Rooms" signedIn wide>
	{#snippet sidebar()}
		<SideNav label="Filter rooms" groups={groups.filter((g) => g.items.length)} />
	{/snippet}

	{#if data.rooms.length}
		{#if data.featured?.resume || data.featured?.tonight}
			<div class="featured">
				{#if data.featured.resume}
					<RoomBanner room={data.featured.resume} label="Continue" action="Go back in" />
				{/if}
				{#if data.featured.tonight}
					<RoomBanner
						room={data.featured.tonight}
						label="Tonight's room"
						action={data.featured.tonight.status === 'locked' ? 'See how to unlock it' : 'Go in'}
					/>
				{/if}
			</div>
		{/if}
		<h1>{title}</h1>
		{#if data.realm}<p class="line">{REALMS[data.realm].line}</p>{/if}
		<RoomCards rooms={data.rooms} />
	{:else if data.counts.all}
		<h1 class="visually-hidden">{title}</h1>
		<EmptyState title="Nothing here yet">
			<p>Rooms you start show up here, so you can pick up where you left off.</p>
			{#snippet action()}
				<Button href="/library" variant="secondary">Show all rooms</Button>
			{/snippet}
		</EmptyState>
	{:else}
		<h1 class="visually-hidden">Rooms</h1>
		<EmptyState title="No rooms yet">
			<p>There are no sessions yet. Check back soon.</p>
		</EmptyState>
	{/if}
</PageShell>

<style>
	h1 {
		margin-block-end: var(--space-3);
	}

	.line {
		margin-block-end: var(--space-3);
		color: var(--color-fg-muted);
	}

	.featured {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 480px), 1fr));
		gap: var(--space-2);
		margin-block-end: var(--space-6);
	}
</style>

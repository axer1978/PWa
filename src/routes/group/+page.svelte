<script lang="ts">
	import { onMount } from 'svelte';
	import Button from '$lib/components/Button.svelte';
	import GroupRoom from '$lib/components/GroupRoom.svelte';
	import PageShell from '$lib/components/PageShell.svelte';
	import RoomScene from '$lib/components/RoomScene.svelte';

	let { data } = $props();

	// The listener's own time zone, which only the browser knows.
	let local = $state(false);
	onMount(() => void (local = true));
	const time = (at: number) =>
		new Intl.DateTimeFormat('en-GB', {
			timeStyle: 'short',
			timeZone: local ? undefined : 'UTC'
		}).format(at) + (local ? '' : ' UTC');
</script>

<PageShell title="Group" signedIn wide>
	{#if data.open}
		<GroupRoom show={data.shows[0]!} next={data.shows[1]!} here={data.here} />
	{:else}
		<section class="door">
			<div class="screen"><RoomScene realm={data.shows[0]!.realm} seed={data.shows[0]!.id} /></div>
			<div class="pitch">
				<p class="label">On now</p>
				<h1>{data.shows[0]!.title}</h1>
				<p class="lead">
					Everybody hears the same recording at the same moment. At each turn the room votes, and
					the majority decides what comes next, or asks for more of the same.
				</p>
				{#if data.here}
					<p>{data.here} {data.here === 1 ? 'person' : 'people'} in the room right now.</p>
				{/if}
				{#each data.plans as plan, i (plan.id)}
					<form method="POST" action="/checkout?plan={plan.id}">
						<input type="hidden" name="plan" value={plan.id} />
						<Button type="submit" variant={i ? 'secondary' : 'primary'} full>
							{plan.name}: {plan.price}
							{plan.per}
						</Button>
					</form>
				{/each}
			</div>
		</section>
	{/if}

	<section class="later" aria-labelledby="later">
		<h2 id="later">Coming up</h2>
		<ol>
			{#each data.shows.slice(1) as s (s.id)}
				<li>
					<time datetime={new Date(s.startsAt).toISOString()}>{time(s.startsAt)}</time>
					{s.title}
				</li>
			{/each}
		</ol>
	</section>
</PageShell>

<style>
	.door {
		display: grid;
		gap: var(--space-3);
	}

	.screen {
		overflow: hidden;
		aspect-ratio: 16 / 9;
		border-radius: var(--radius);
	}

	.pitch {
		display: grid;
		align-content: center;
		gap: var(--space-2);
	}

	.lead {
		color: var(--color-fg-muted);
	}

	.later {
		display: grid;
		gap: var(--space-1);
		margin-block-start: var(--space-4);
		padding-block-start: var(--space-3);
		border-block-start: 1px solid var(--color-border);
	}

	ol {
		padding: 0;
		list-style: none;
	}

	li {
		padding-block: var(--space-1);
	}

	time {
		display: inline-block;
		min-inline-size: var(--space-10);
		color: var(--color-fg-muted);
		font-variant-numeric: tabular-nums;
	}

	@media (min-width: 900px) {
		.door {
			grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
			gap: var(--space-4);
		}
	}
</style>

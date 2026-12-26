<script lang="ts">
	import { resolve } from '$app/paths';
	import Button from '$lib/components/Button.svelte';
	import PageShell from '$lib/components/PageShell.svelte';
	import RealmMatch from '$lib/components/RealmMatch.svelte';
	import RoomGrid from '$lib/components/RoomGrid.svelte';
	import RoomScene from '$lib/components/RoomScene.svelte';
	import RoomTile from '$lib/components/RoomTile.svelte';

	let { data } = $props();

	/** Straight there after the 18+ step, otherwise through it. */
	const hrefTo = (path: string) =>
		data.signedIn ? path : `${resolve('/verify-age')}?next=${encodeURIComponent(path)}`;
	const hrefFor = (realm: string) => hrefTo(`${resolve('/library')}?realm=${realm}`);
</script>

<PageShell signedIn={data.signedIn} wide>
	<section class="hero" aria-labelledby="hero-title">
		<div class="picture"><RoomScene realm="hall" seed="red" /></div>
		<div class="pitch">
			<p class="label">Interactive audio · Adults only</p>
			<h1 id="hero-title">A voice in the dark. You decide how far it goes.</h1>
			<p class="lead">
				Close the door and put your headphones on. The story stops and waits for your answer, and
				every answer leads somewhere else.
			</p>
			<div class="ctas">
				<Button href={data.signedIn ? '/library' : '/verify-age?next=/library'}>
					Enter the free room
				</Button>
				<Button href="/pricing" variant="secondary">See plans</Button>
			</div>
			<p class="small">One room is free. No email, no card.</p>
		</div>
	</section>

	<RealmMatch {hrefFor} />

	{#if data.realms.length}
		<section class="doors" aria-labelledby="doors">
			<header>
				<h2 id="doors">Or choose a door</h2>
				<p>What's inside each room opens once you've confirmed you're 18 or older.</p>
			</header>
			<RoomGrid fill>
				{#each data.realms as r (r.id)}
					<li>
						<RoomTile
							href={hrefFor(r.id)}
							realm={r.id}
							seed={r.id}
							badge={r.free ? 'Free room' : null}
							meta={r.count === 1 ? '1 room' : `${r.count} rooms`}
						/>
					</li>
				{/each}
			</RoomGrid>
		</section>
	{/if}

	<section class="ways" aria-labelledby="ways">
		<h2 id="ways">Two more ways in</h2>
		<div>
			<article>
				<h3>Go in together</h3>
				<p>
					A group room plays one recording to everybody at once. The room votes on what happens
					next, for less than a plan.
				</p>
				<Button href={hrefTo('/group')} variant="secondary">See the group room</Button>
			</article>
			{#if data.chat}
				<article>
					<h3>Talk to someone who answers</h3>
					<p>
						AI characters who stay in the story and remember what you tell them. The first messages
						every day are free.
					</p>
					<Button href={hrefTo('/chat')} variant="secondary">Meet the characters</Button>
				</article>
			{/if}
		</div>
	</section>

	<section class="steps" aria-labelledby="how">
		<h2 id="how">How it works</h2>
		<ol>
			<li>
				<h3>Say you're 18 or older</h3>
				<p>One tap and you're in. No email, no password, no documents.</p>
			</li>
			<li>
				<h3>Pay only for more</h3>
				<p>One room is free. If you buy, you get a code that opens it on any device.</p>
			</li>
			<li>
				<h3>Find every ending</h3>
				<p>Your choices change how a room ends. It remembers which endings you've found.</p>
			</li>
		</ol>
	</section>
</PageShell>

<style>
	/* The scene runs to the edges of the page; the words sit beside or under it. */
	.hero {
		display: grid;
		margin: calc(-1 * var(--space-3)) calc(-1 * var(--gutter)) var(--space-4);
		border-block-end: 1px solid var(--color-border);
	}

	.picture {
		overflow: hidden;
		aspect-ratio: 16 / 9;
	}

	.pitch {
		display: grid;
		align-content: center;
		gap: var(--space-2);
		padding: var(--space-3) var(--gutter) var(--space-4);
	}

	.lead,
	.small,
	header p,
	.steps p,
	.ways p {
		color: var(--color-fg-muted);
	}

	.ctas {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
	}

	.small,
	header p {
		font-size: var(--text-sm);
	}

	.doors {
		display: grid;
		gap: var(--space-3);
		margin-block-start: var(--space-6);
	}

	.ways {
		display: grid;
		gap: var(--space-2);
		margin-block-start: var(--space-6);
	}

	.ways div {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr));
		gap: var(--space-2);
	}

	article {
		display: grid;
		justify-items: start;
		align-content: space-between;
		gap: var(--space-2);
		padding: var(--space-3);
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
		background: var(--color-surface);
	}

	header {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0 var(--space-2);
	}

	.steps {
		display: grid;
		gap: var(--space-2);
		margin-block-start: var(--space-6);
		padding-block-start: var(--space-4);
		border-block-start: 1px solid var(--color-border);
	}

	ol {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr));
		gap: var(--space-3);
		padding-inline-start: var(--space-3);
	}

	ol li::marker {
		color: var(--color-accent);
		font-weight: var(--weight-strong);
	}

	@media (min-width: 900px) {
		.hero {
			grid-template-columns: minmax(0, 5fr) minmax(0, 6fr);
			min-block-size: min(560px, 72dvh);
		}

		.picture {
			position: relative;
			order: 1;
			aspect-ratio: auto;
		}

		.picture :global(.scene) {
			position: absolute;
			inset: 0;
		}

		.pitch h1 {
			font-size: var(--text-3xl);
			line-height: var(--lh-3xl);
		}
	}
</style>

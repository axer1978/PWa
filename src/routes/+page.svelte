<script lang="ts">
	import { asset, resolve } from '$app/paths';
	import Button from '$lib/components/Button.svelte';
	import PageShell from '$lib/components/PageShell.svelte';
	import RealmMatch from '$lib/components/RealmMatch.svelte';
	import RoomScene from '$lib/components/RoomScene.svelte';

	let { data } = $props();

	/** Straight there after the 18+ step, otherwise through it. */
	const hrefTo = (path: string) =>
		data.signedIn ? path : `${resolve('/verify-age')}?next=${encodeURIComponent(path)}`;
	const hrefFor = (realm: string) => hrefTo(`${resolve('/library')}?realm=${realm}`);
</script>

<PageShell signedIn={data.signedIn} wide>
	<section class="hero" aria-labelledby="hero-title">
		<!-- A wide picture with room for the words, and an upright one for phones. -->
		<picture>
			<source
				media="(min-width: 900px)"
				srcset={asset('/scenes/hero.webp')}
				width="1280"
				height="720"
			/>
			<img
				src={asset('/scenes/hall-1.webp')}
				alt=""
				width="1280"
				height="1280"
				fetchpriority="high"
			/>
		</picture>
		<div class="pitch">
			<h1 id="hero-title">A voice in the dark. You decide how far it goes.</h1>
			<p class="lead">
				Interactive audio for adults. Close the door and put your headphones on. The story waits for
				your answer, and every answer leads somewhere else.
			</p>
			<div class="ctas">
				<Button href={data.signedIn ? '/library' : '/verify-age?next=/library'} arrow>
					Enter the free room
				</Button>
				<Button href="/pricing" variant="secondary">See plans</Button>
			</div>
			<p class="small">One room is free. No email, no card.</p>
		</div>
	</section>

	<!-- No .rise here: its buttons would move under a finger. -->
	<RealmMatch realms={data.realms} {hrefFor} />

	<section class="ways rise" aria-label="Two more ways in">
		<article class="bezel">
			<div class="picture"><RoomScene scene="hall-3" sizes="(min-width: 900px) 60vw, 100vw" /></div>
			<div class="words">
				<h2>Go in together</h2>
				<p>
					A group room plays one recording to everybody at once. The room votes on what happens
					next, for less than a plan.
				</p>
				<Button href={hrefTo('/group')} variant="secondary">See the group room</Button>
			</div>
		</article>
		{#if data.chat}
			<article class="bezel">
				<div class="picture">
					<RoomScene scene="court-3" sizes="(min-width: 900px) 40vw, 100vw" />
				</div>
				<div class="words">
					<h2>Talk to someone who answers</h2>
					<p>
						AI characters who stay in the story and remember what you tell them. The first messages
						every day are free.
					</p>
					<Button href={hrefTo('/chat')} variant="secondary">Meet the characters</Button>
				</div>
			</article>
		{/if}
	</section>

	<section class="steps rise" aria-labelledby="how">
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
	/* The picture runs up behind the menu. */
	.hero {
		position: relative;
		display: grid;
		margin: calc(-1 * (var(--bar) + var(--space-4))) calc(-1 * var(--gutter)) var(--space-8);
	}

	.hero img {
		display: block;
		inline-size: 100%;
		/* What is left over the words, so the first button is in view above the menu. */
		block-size: clamp(208px, 100dvh - 496px, 640px);
		object-fit: cover;
		object-position: 50% 30%;
	}

	.pitch {
		display: grid;
		align-content: center;
		gap: var(--space-3);
		padding: var(--space-3) var(--gutter) 0;
	}

	.lead,
	.small,
	.steps p,
	.ways p {
		color: var(--color-fg-muted);
	}

	.ctas {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
	}

	.small {
		font-size: var(--text-sm);
	}

	.ways {
		display: grid;
		gap: var(--space-3);
		margin-block-start: var(--space-12);
	}

	article {
		display: grid;
		grid-template-rows: auto 1fr;
	}

	.picture {
		overflow: hidden;
		block-size: 256px;
	}

	.words {
		display: grid;
		justify-items: start;
		align-content: space-between;
		gap: var(--space-2);
		padding: var(--space-3) var(--space-2) var(--space-2);
	}

	.steps {
		display: grid;
		gap: var(--space-4);
		margin-block-start: var(--space-12);
	}

	ol {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr));
		gap: var(--space-4);
		padding: 0;
		list-style: none;
	}

	ol li {
		display: grid;
		align-content: start;
		gap: var(--space-1);
	}

	@media (min-width: 900px) {
		.hero {
			overflow: hidden;
			min-block-size: min(800px, 100dvh - var(--space-6));
			margin: calc(var(--space-1) - var(--bar) - var(--space-4))
				calc(var(--space-1) - var(--gutter)) var(--space-12);
			border: 1px solid var(--color-border);
			border-radius: calc(var(--radius-lg) + var(--space-1));
		}

		.hero picture {
			position: absolute;
			inset: 0;
		}

		.hero img {
			block-size: 100%;
			object-position: 100% 50%;
		}

		.pitch {
			position: relative;
			padding-inline: var(--space-5);
			padding-block: calc(var(--bar) + var(--space-4)) var(--space-4);
		}

		.pitch > :global(*) {
			max-inline-size: min(48%, 640px);
		}

		.pitch h1 {
			font-size: var(--text-3xl);
			line-height: var(--lh-3xl);
		}

		.ways {
			grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
		}

		.picture {
			block-size: 360px;
		}

		.words {
			padding: var(--space-4) var(--space-3) var(--space-3);
		}
	}
</style>

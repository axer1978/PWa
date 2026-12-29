<script lang="ts">
	import Button from '$lib/components/Button.svelte';
	import PageShell from '$lib/components/PageShell.svelte';

	let { data } = $props();
</script>

<PageShell title="Plans" signedIn={data.signedIn}>
	<header class="intro">
		<h1>Plans</h1>
		<p class="lead">Start with the free session. Upgrade when you want more.</p>
	</header>

	<!-- A stacked list, not a card grid (DESIGN.md anti-slop rules). -->
	<ul class="plans">
		<li class="plan">
			<div class="head">
				<h2>Free</h2>
				<p class="price">{data.freePrice}</p>
			</div>
			<p class="desc">One session to try. Just confirm you're 18 or older.</p>
			<Button href={data.signedIn ? '/library' : '/verify-age?next=/library'} full>
				Start free
			</Button>
		</li>
		{#each data.plans as plan (plan.id)}
			<li class="plan">
				<div class="head">
					<h2>{plan.name}</h2>
					<p class="price">{plan.price} <span class="per">{plan.per}</span></p>
				</div>
				<p class="desc">{plan.description}</p>
				<!-- Secondary: the free room is the one bright thing on the page. -->
				<!-- The gate adds the 18+ step on the way, and comes back here. -->
				<Button href="/checkout?plan={plan.id}" variant="secondary" full>
					Choose {plan.name}
				</Button>
			</li>
		{/each}
	</ul>

	<section class="fine" aria-label="Billing">
		<p>No email needed. After paying you get a code that opens your plan on any device.</p>
		<p>Cancel any time, in one click, from your account.</p>
		<p>
			Payment happens on our payment processor's secure page. We never see or store your card
			details.
		</p>
	</section>
</PageShell>

<style>
	.intro {
		display: grid;
		gap: var(--space-2);
		padding-block-end: var(--space-4);
	}

	.lead {
		font-size: var(--text-lg);
		line-height: var(--lh-lg);
		color: var(--color-fg-muted);
	}

	.plans {
		display: grid;
		gap: var(--space-2);
		padding: 0;
		list-style: none;
	}

	.plan {
		display: grid;
		gap: var(--space-2);
		padding: var(--space-3);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-lg);
		background: var(--color-surface);
		transition: border-color var(--dur-base) var(--ease);
	}

	.plan:hover {
		border-color: var(--color-border-strong);
	}

	.head h2 {
		font-size: var(--text-lg);
		line-height: var(--lh-lg);
		letter-spacing: -0.02em;
	}

	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-1) var(--space-2);
	}

	.price {
		font-weight: var(--weight-display);
		font-size: var(--text-xl);
		line-height: var(--lh-xl);
		letter-spacing: var(--tracking-display);
		font-variant-numeric: tabular-nums;
	}

	.per {
		font-size: var(--text-sm);
		letter-spacing: 0;
		color: var(--color-fg-muted);
	}

	.desc {
		color: var(--color-fg-muted);
	}

	.fine {
		display: grid;
		gap: var(--space-1);
		padding-block-start: var(--space-4);
		font-size: var(--text-sm);
		line-height: var(--lh-sm);
		color: var(--color-fg-subtle);
	}
</style>

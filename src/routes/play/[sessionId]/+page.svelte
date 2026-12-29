<script lang="ts">
	import Button from '$lib/components/Button.svelte';
	import PageShell from '$lib/components/PageShell.svelte';
	import Player from '$lib/components/Player.svelte';
	import RoomScene from '$lib/components/RoomScene.svelte';

	let { data } = $props();
</script>

{#if data.access === 'granted'}
	{#key data.play.id}
		<Player play={data.play} progress={data.progress} endings={data.endings} more={data.more} />
	{/key}
{:else}
	<PageShell title="Unlock" signedIn>
		<section class="paywall">
			<div class="bezel">
				<div class="screen"><RoomScene scene={data.about.scene} sizes="560px" eager /></div>
			</div>
			<h1>{data.about.title}</h1>
			{#if data.about.summary}<p class="lead">{data.about.summary}</p>{/if}
			<h2>Choose how to unlock it</h2>
			<ul>
				{#each data.plans as plan (plan.id)}
					<li>
						<p class="plan">
							<span>{plan.description}</span>
							<span class="price">{plan.price} <span class="per">{plan.per}</span></span>
						</p>
						<!-- Straight to the processor's hosted page. -->
						<form method="POST" action="/checkout?plan={plan.id}">
							<input type="hidden" name="plan" value={plan.id} />
							<Button type="submit" variant="secondary" full>Choose {plan.name}</Button>
						</form>
					</li>
				{/each}
			</ul>
			<Button href="/library" variant="quiet">Back to all rooms</Button>
		</section>
	</PageShell>
{/if}

<style>
	.paywall,
	li {
		display: grid;
		gap: var(--space-3);
	}

	.screen {
		overflow: hidden;
		aspect-ratio: 16 / 9;
	}

	.lead,
	.per {
		color: var(--color-fg-muted);
	}

	ul {
		display: grid;
		padding: 0;
		list-style: none;
	}

	li {
		padding-block: var(--space-3);
		border-block-start: 1px solid var(--color-border);
	}

	.plan {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-1) var(--space-2);
	}

	.price {
		font-weight: var(--weight-strong);
	}

	.per {
		font-size: var(--text-sm);
		font-weight: var(--weight-body);
	}
</style>

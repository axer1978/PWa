<script lang="ts">
	import Button from '$lib/components/Button.svelte';
	import PageShell from '$lib/components/PageShell.svelte';

	let { data } = $props();
</script>

<!-- Development only: stands in for the payment processor's own site. -->
<PageShell title="Simulated processor" minimal>
	<section class="mock">
		<p class="label">Development only</p>
		<h1>Simulated processor</h1>
		{#if data.view === 'order'}
			<p class="lead">No card is needed and nothing is charged.</p>
			<form method="POST" action="?/pay">
				{#each Object.entries(data.fields) as [name, value] (name)}
					<input type="hidden" {name} {value} />
				{/each}
				<Button type="submit" full>Pay {data.price}</Button>
			</form>
			<Button href={data.declineUrl} variant="secondary" full>Decline</Button>
		{:else}
			<p class="lead">This {data.kind} is <strong>{data.status}</strong>.</p>
			<form method="POST" action="?/sale">
				<input type="hidden" name="sig" value={data.sig} />
				{#if data.kind === 'subscription'}
					<Button type="submit" full name="do" value="cancel">Cancel subscription</Button>
					<Button type="submit" full variant="secondary" name="do" value="reactivate">
						Reactivate
					</Button>
					<Button type="submit" full variant="secondary" name="do" value="renew">Renew</Button>
					<Button type="submit" full variant="secondary" name="do" value="expire">Expire</Button>
				{/if}
				<Button type="submit" full variant="secondary" name="do" value="refund">Refund</Button>
				<Button type="submit" full variant="secondary" name="do" value="chargeback">
					Chargeback
				</Button>
			</form>
			<Button href="/account" variant="quiet" full>Back to your account</Button>
		{/if}
	</section>
</PageShell>

<style>
	.mock,
	form {
		display: grid;
		gap: var(--space-3);
	}

	.lead {
		color: var(--color-fg-muted);
	}
</style>

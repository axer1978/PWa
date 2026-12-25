<script lang="ts">
	import Button from '$lib/components/Button.svelte';
	import Notice from '$lib/components/Notice.svelte';
	import PageShell from '$lib/components/PageShell.svelte';

	let { data, form } = $props();
	let owned = $derived(form?.problem === 'already_subscribed' || form?.problem === 'already_owned');
</script>

<PageShell title="Checkout" signedIn>
	<section class="checkout">
		<h1>{data.plan.name}</h1>
		<p class="price">{data.plan.price} <span class="per">{data.plan.per}</span></p>
		<p class="lead">{data.plan.description}</p>

		{#if form?.problem === 'already_subscribed'}
			<Notice tone="info" title="You already have a subscription">
				<p>It covers every room. You can manage it from your account.</p>
			</Notice>
		{:else if form?.problem === 'already_owned' && data.group}
			<Notice tone="info" title="The group rooms are already open to you">
				<p>Your plan or pass covers them. You haven't been charged.</p>
			</Notice>
		{:else if form?.problem === 'already_owned'}
			<Notice tone="info" title="You already own this pack">
				<p>Its sessions are in your library.</p>
			</Notice>
		{:else if form?.problem === 'rate_limited'}
			<Notice tone="error" title="Too many attempts">
				<p>Wait a few minutes, then try again. You haven't been charged.</p>
			</Notice>
		{:else if form?.problem === 'provider_error'}
			<Notice tone="error" title="We couldn't open the payment page">
				<p>You haven't been charged. Try again in a moment.</p>
			</Notice>
		{/if}

		{#if owned}
			<Button href={data.group ? '/group' : '/library'} full>
				{data.group ? 'Go to the group room' : 'Go to your library'}
			</Button>
			<Button href="/account" variant="secondary" full>Your account</Button>
		{:else}
			<!-- A plain form post: the response leaves for the processor's own site. -->
			<form method="POST" action="?plan={data.plan.id}">
				<input type="hidden" name="plan" value={data.plan.id} />
				<Button type="submit" full>Continue to payment</Button>
			</form>
			<p class="fine">
				{#if data.renews}Renews automatically until you cancel, in one click, from your account.{/if}
				You pay on our payment processor's secure page. We never see your card details.
			</p>
		{/if}
	</section>
</PageShell>

<style>
	.checkout {
		display: grid;
		gap: var(--space-3);
	}

	.price {
		font-weight: var(--weight-strong);
		font-size: var(--text-xl);
		line-height: var(--lh-xl);
		color: var(--color-accent);
	}

	.per {
		font-family: var(--font-ui);
		font-size: var(--text-sm);
		color: var(--color-fg-muted);
	}

	.lead {
		color: var(--color-fg-muted);
	}

	.fine {
		font-size: var(--text-sm);
		line-height: var(--lh-sm);
		color: var(--color-fg-subtle);
	}
</style>

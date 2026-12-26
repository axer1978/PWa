<script lang="ts">
	import { onMount } from 'svelte';
	import { invalidate } from '$app/navigation';
	import AccessCode from '$lib/components/AccessCode.svelte';
	import Button from '$lib/components/Button.svelte';
	import Leader from '$lib/components/Leader.svelte';
	import Notice from '$lib/components/Notice.svelte';
	import PageShell from '$lib/components/PageShell.svelte';

	let { data } = $props();

	const POLL_MS = 2000;
	const GIVE_UP_MS = 60_000;
	let slow = $state(false);

	// Postbacks normally land within seconds, often before the browser is back.
	onMount(() => {
		const started = Date.now();
		const timer = setInterval(() => {
			if (data.state !== 'pending' || data.declined) return clearInterval(timer);
			if (Date.now() - started > GIVE_UP_MS) {
				slow = true;
				return clearInterval(timer);
			}
			void invalidate('app:checkout');
		}, POLL_MS);
		return () => clearInterval(timer);
	});
</script>

<PageShell title="Payment" signedIn>
	<section class="result" aria-live="polite">
		{#if data.state === 'active'}
			<h1>Payment received</h1>
			<p class="lead">{data.planName ?? 'Your plan'} is active, and ready to play.</p>
			{#if data.code}<AccessCode code={data.code} only />{/if}
			<Button href={data.group ? '/group' : '/library'} full>
				{data.group ? 'Go to the group room' : 'Go to your library'}
			</Button>
		{:else if data.declined}
			<h1>Payment not completed</h1>
			<p class="lead">It was declined or cancelled, so your plan hasn't changed.</p>
			<Button href={data.planId ? `/checkout?plan=${data.planId}` : '/pricing'} full
				>Try again</Button
			>
			<Button href="/library" variant="secondary" full>Back to your library</Button>
		{:else if data.state === 'pending'}
			<h1>Confirming your payment</h1>
			{#if slow}
				<Notice tone="info" title="This is taking longer than usual">
					<p>
						Your access starts as soon as the processor confirms the payment. You can close this
						page and check your account later. Please don't pay again.
					</p>
				</Notice>
				<Button href="/account" full>Your account</Button>
			{:else}
				<div class="wait"><Leader label="Waiting for the payment processor" /></div>
				<p class="lead">This usually takes a few seconds.</p>
			{/if}
		{:else if data.state === 'ended'}
			<h1>This payment has ended</h1>
			<p class="lead">It was refunded, reversed or has run out, so it no longer gives access.</p>
			<Button href="/pricing" full>See plans</Button>
		{:else}
			<h1>Nothing to show</h1>
			<p class="lead">We couldn't find this payment on your account.</p>
			<Button href="/account" full>Your account</Button>
		{/if}
	</section>
</PageShell>

<style>
	.result {
		display: grid;
		gap: var(--space-3);
	}

	.lead {
		color: var(--color-fg-muted);
	}

	.wait {
		display: grid;
		place-items: center;
		padding-block: var(--space-4);
	}
</style>

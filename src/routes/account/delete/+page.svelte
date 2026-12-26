<script lang="ts">
	import Button from '$lib/components/Button.svelte';
	import Notice from '$lib/components/Notice.svelte';
	import PageShell from '$lib/components/PageShell.svelte';

	let { form } = $props();
</script>

<PageShell title="Delete account" signedIn>
	<section class="delete">
		<h1>Delete your account</h1>
		<p class="lead">
			This removes your account, age confirmation, plans and listening progress straight away, and
			it can't be undone. Payment records stay, without anything that points to you, because we have
			to keep them.
		</p>

		{#if form?.problem === 'subscription_active'}
			<Notice tone="error" title="Cancel your subscription first">
				<p>
					Otherwise the payment processor would keep charging you. You can cancel from your account.
				</p>
			</Notice>
			<Button href="/account" full>Go to your account</Button>
		{:else}
			{#if form?.problem === 'unconfirmed'}
				<Notice tone="error" title="Tick the box to confirm" />
			{/if}
			<form method="POST">
				<label>
					<input type="checkbox" name="confirm" value="yes" required />
					<span>Delete my account and any packs I bought</span>
				</label>
				<Button type="submit" full>Delete account</Button>
			</form>
			<Button href="/account" variant="secondary" full>Keep my account</Button>
		{/if}
	</section>
</PageShell>

<style>
	.delete,
	form {
		display: grid;
		gap: var(--space-3);
	}

	.lead {
		color: var(--color-fg-muted);
	}

	label {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		min-block-size: var(--tap-min);
	}

	input {
		flex: none;
		inline-size: 24px;
		block-size: 24px;
		accent-color: var(--color-accent);
	}
</style>

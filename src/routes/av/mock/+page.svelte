<script lang="ts">
	import Button from '$lib/components/Button.svelte';
	import Notice from '$lib/components/Notice.svelte';
	import PageShell from '$lib/components/PageShell.svelte';

	let { data } = $props();
</script>

<!-- Development only: stands in for the age-check provider's own page. -->
<PageShell title="Simulated age check" signedIn>
	<section class="mock">
		<p class="label">Development only</p>
		<h1>Simulated age check</h1>
		{#if data.open}
			<p class="lead">Choose what the provider should report. No real check happens here.</p>
			<form method="POST">
				<input type="hidden" name="attempt" value={data.attemptId} />
				<input type="hidden" name="return" value={data.returnUrl} />
				<Button type="submit" full formaction="?/approve">Approve</Button>
				<Button type="submit" full variant="secondary" formaction="?/decline">Decline</Button>
			</form>
		{:else}
			<Notice tone="info" title="This check is already finished">
				<p>Start a new one from the age check page.</p>
			</Notice>
			<Button href="/verify-age" full>Back to the age check</Button>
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

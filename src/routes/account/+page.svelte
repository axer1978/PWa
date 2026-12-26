<script lang="ts">
	import { resolve } from '$app/paths';
	import AccessCode from '$lib/components/AccessCode.svelte';
	import Button from '$lib/components/Button.svelte';
	import PageShell from '$lib/components/PageShell.svelte';

	let { data } = $props();
	// UTC, so the server and the browser render the same day.
	const day = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' });
	const moment = new Intl.DateTimeFormat('en-GB', {
		dateStyle: 'long',
		timeStyle: 'short',
		timeZone: 'UTC'
	});
</script>

<PageShell title="Account" signedIn>
	<section class="account">
		<h1>Account</h1>

		<dl class="facts">
			<div>
				<dt class="label">Access code</dt>
				<dd><AccessCode code={data.code} only={!data.email} /></dd>
			</div>
			{#if data.email}
				<div>
					<dt class="label">Email</dt>
					<dd class="addr">{data.email}</dd>
				</div>
			{/if}
			<div>
				<dt class="label">18 or older</dt>
				<dd>
					{#if data.avVerified}
						Confirmed
					{:else}
						Not confirmed yet. <a href={resolve('/verify-age')}>Confirm your age</a>
					{/if}
				</dd>
			</div>
			<div>
				<dt class="label">Plan</dt>
				{#if data.subscription}
					<dd>
						{data.subscription.name}.
						{#if data.subscription.cancelled}
							Cancelled; you keep access until {day.format(data.subscription.periodEnd)}.
						{:else}
							Renews on {day.format(data.subscription.periodEnd)}.
						{/if}
					</dd>
				{:else}
					<dd>Free. <a href={resolve('/pricing')}>See plans</a></dd>
				{/if}
			</div>
			{#each data.passes as pass, i (i)}
				<div>
					<dt class="label">{pass.name}</dt>
					<dd>
						Until {moment.format(pass.until)} UTC.
						<a href={resolve('/group')}>Go to the group room</a>
					</dd>
				</div>
			{/each}
			{#if data.packs.length}
				<div>
					<dt class="label">Packs</dt>
					<dd>{data.packs.join(', ')}</dd>
				</div>
			{/if}
		</dl>

		<div class="actions">
			<Button href="/library" full>Your library</Button>
			{#if data.subscription?.cancelUrl}
				<!-- The processor's own signed cancel page. -->
				<Button href={data.subscription.cancelUrl} variant="secondary" full rel="noreferrer">
					Cancel subscription
				</Button>
			{/if}
			<form method="POST" action={resolve('/logout')}>
				<Button type="submit" variant="secondary" full>Sign out</Button>
			</form>
			<p class="fine">
				Bought something on another device? <a href={resolve('/login')}>Enter that access code</a>.
			</p>
		</div>

		<nav class="data" aria-label="Your data">
			<Button href="/account/export" variant="quiet" download="account-data.json">
				Download your data
			</Button>
			<Button href="/account/delete" variant="quiet">Delete account</Button>
		</nav>
	</section>
</PageShell>

<style>
	.account {
		display: grid;
		gap: var(--space-4);
	}

	.facts {
		display: grid;
		margin: 0;
	}

	.facts div {
		display: grid;
		gap: var(--space-1);
		padding-block: var(--space-3);
		border-block-start: 1px solid var(--color-border);
	}

	dd {
		margin: 0;
	}

	.addr {
		overflow-wrap: anywhere;
	}

	.actions {
		display: grid;
		gap: var(--space-2);
	}

	.fine {
		font-size: var(--text-sm);
		line-height: var(--lh-sm);
		color: var(--color-fg-muted);
	}

	.data {
		display: flex;
		flex-wrap: wrap;
		gap: 0 var(--space-2);
	}
</style>

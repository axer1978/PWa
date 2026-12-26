<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import Button from '$lib/components/Button.svelte';
	import Notice from '$lib/components/Notice.svelte';
	import PageShell from '$lib/components/PageShell.svelte';
	import TextField from '$lib/components/TextField.svelte';

	let { data, form } = $props();

	let submitting = $state<'code' | 'email' | null>(null);
	let code = $state('');
	// Start from what the server echoed back after a failed attempt, if anything.
	let email = $state('');
	$effect.pre(() => {
		if (form && 'email' in form && form.email) email = form.email;
	});
	let sent = $derived(form && 'sent' in form && form.sent ? form : null);
	let error = $derived(form && 'error' in form ? form.error : null);
</script>

<PageShell title="Sign in" signedIn={data.signedIn}>
	<section class="login">
		<header>
			<h1>Get back in</h1>
			<p class="lead">
				Your access code opens your plan on any device. It was shown when you paid, and it's on your
				account page.
			</p>
		</header>

		{#if sent}
			<Notice tone="success" title="Check your inbox">
				<p>
					We sent a sign-in link to <strong class="addr">{sent.email}</strong>. It expires in {sent.ttlMinutes}
					minutes. The subject is "Your sign-in link".
				</p>
			</Notice>
			<Button variant="secondary" full onclick={() => (form = null)}>Use a different email</Button>
		{:else}
			{#if error === 'rate_limited'}
				<Notice tone="error" title="Too many attempts">
					<p>Wait a few minutes, then try again.</p>
				</Notice>
			{:else if error === 'send_failed'}
				<Notice tone="error" title="We couldn't send the email">
					<p>That's on our side. Try again in a moment.</p>
				</Notice>
			{/if}

			<form
				method="POST"
				action="?/code"
				use:enhance={() => {
					submitting = 'code';
					return async ({ update }) => {
						await update({ reset: false });
						submitting = null;
					};
				}}
			>
				{#if data.next}<input type="hidden" name="next" value={data.next} />{/if}
				<TextField
					label="Access code"
					name="code"
					autocomplete="off"
					autocapitalize="characters"
					spellcheck="false"
					placeholder="XXXX-XXXX-XXXX-XXXX"
					required
					bind:value={code}
					error={error === 'code'
						? "That code doesn't open anything. Check it for typos."
						: undefined}
				/>
				<Button type="submit" full loading={submitting === 'code'}>Open my account</Button>
			</form>

			{#if data.email}
				<form
					class="other"
					method="POST"
					action="?/email"
					novalidate
					use:enhance={() => {
						submitting = 'email';
						return async ({ update }) => {
							await update({ reset: false });
							submitting = null;
						};
					}}
				>
					{#if data.next}<input type="hidden" name="next" value={data.next} />{/if}
					<TextField
						label="Email"
						name="email"
						type="email"
						inputmode="email"
						autocomplete="email"
						autocapitalize="off"
						spellcheck="false"
						required
						bind:value={email}
						error={error === 'invalid'
							? 'Enter a valid email address, like name@example.com.'
							: undefined}
					/>
					<Button type="submit" variant="secondary" full loading={submitting === 'email'}>
						{submitting === 'email' ? 'Sending…' : 'Email me a sign-in link'}
					</Button>
				</form>
			{/if}
			<p class="fine">
				New here? You don't need an account.
				<a href={resolve('/verify-age')}>Just come in</a>.
			</p>
		{/if}
	</section>
</PageShell>

<style>
	.login {
		display: grid;
		gap: var(--space-4);
	}

	header {
		display: grid;
		gap: var(--space-2);
	}

	.lead {
		color: var(--color-fg-muted);
	}

	form {
		display: grid;
		gap: var(--space-3);
	}

	.other {
		padding-block-start: var(--space-4);
		border-block-start: 1px solid var(--color-border);
	}

	.addr {
		color: var(--color-fg);
		overflow-wrap: anywhere;
	}

	.fine {
		font-size: var(--text-sm);
		line-height: var(--lh-sm);
		color: var(--color-fg-subtle);
	}
</style>

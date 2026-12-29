<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import Button from '$lib/components/Button.svelte';
	import Notice from '$lib/components/Notice.svelte';
	import PageShell from '$lib/components/PageShell.svelte';
	import RoomScene from '$lib/components/RoomScene.svelte';

	let { data, form } = $props();

	let starting = $state(false);
	let codeHref = $derived(
		resolve('/login') + (data.next ? `?next=${encodeURIComponent(data.next)}` : '')
	);
	/** A start that just failed (form) takes precedence over how the last check ended (URL). */
	let problem = $derived(form?.error ?? data.result);
	let pending = $derived(problem === 'pending' && data.retryUrl !== null);
	let rateLimited = $derived(problem === 'rate_limited');
	let label = $derived(
		!data.provider
			? "I'm 18 or older"
			: pending
				? 'Start a new check'
				: problem && problem !== 'pending'
					? 'Try again'
					: 'Confirm my age'
	);
</script>

<!-- Going back from the provider's page can restore this one from the bfcache mid-"Starting…". -->
<svelte:window
	onpageshow={(e) => {
		if (e.persisted) starting = false;
	}}
/>

<PageShell title="Confirm your age" signedIn={data.signedIn}>
	<section class="av">
		<div class="bezel">
			<div class="picture"><RoomScene scene="crypt-2" sizes="560px" eager /></div>
		</div>
		<header>
			{#if data.provider}
				<h1>Confirm you're an adult</h1>
				<p class="lead">
					The law in your country asks for more than your word. An independent age-check provider
					confirms that you're an adult. It takes about a minute.
				</p>
			{:else}
				<h1>Are you 18 or older?</h1>
				<p class="lead">
					Everything past this point is for adults only. If you're old enough, come in. No email and
					no documents.
				</p>
			{/if}
		</header>

		{#if problem === 'declined'}
			<Notice tone="error" title="We couldn't confirm your age">
				<p>
					The check didn't pass, or it was cancelled. You can try again, with the same method or a
					different one.
				</p>
			</Notice>
		{:else if problem === 'error' || problem === 'provider_error'}
			<Notice tone="error" title="The age check isn't available right now">
				<p>We couldn't reach the provider, so nothing changed. Try again in a moment.</p>
			</Notice>
		{:else if problem === 'expired'}
			<Notice tone="error" title="That check ran out of time">
				<p>
					A check has to be finished within an hour of starting it. Start a new one when you're
					ready.
				</p>
			</Notice>
		{:else if pending}
			<Notice tone="info" title="Your check is still being processed">
				<p>Some methods, like a document check, take a little longer. Check again in a moment.</p>
			</Notice>
		{:else if rateLimited}
			<Notice tone="error" title="Too many attempts">
				<p>
					{#if data.provider && data.signedIn}
						You've started {data.attemptsPerHour} checks in the last hour.
					{/if}
					Wait a while, then try again.
				</p>
			</Notice>
		{/if}

		{#if data.provider}
			<ul class="facts" aria-label="How the age check works">
				<li>
					<span class="label">Independent</span>
					<span>The check happens on the provider's own secure page, not on ours.</span>
				</li>
				<li>
					<span class="label">Private</span>
					<span>
						We keep only the result: that you passed, when, and the provider's reference. Never your
						documents, photos or date of birth.
					</span>
				</li>
				<li>
					<span class="label">Once</span>
					<span>One successful check per account is enough.</span>
				</li>
			</ul>
		{/if}

		<div class="actions">
			{#if pending && data.retryUrl}
				<Button href={data.retryUrl} full data-sveltekit-reload>Check again</Button>
			{/if}
			<form
				method="POST"
				use:enhance={() => {
					starting = true;
					return async ({ result, update }) => {
						await update();
						// A redirect leaves for the provider's page; anything else lands back here.
						if (result.type !== 'redirect') starting = false;
					};
				}}
			>
				{#if data.next}<input type="hidden" name="next" value={data.next} />{/if}
				<Button
					type="submit"
					full
					variant={pending ? 'secondary' : 'primary'}
					loading={starting}
					disabled={rateLimited}
				>
					{starting ? 'Starting…' : label}
				</Button>
			</form>
			{#if !data.provider}<Button href="/" variant="secondary" full>No, take me back</Button>{/if}
		</div>

		{#if !data.signedIn}
			<p class="fine">
				By coming in you accept the
				<a href={resolve('/legal/[doc]', { doc: 'terms' })}>terms</a>. Already paid?
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- codeHref is resolved -->
				<a href={codeHref}>Enter your access code</a>.
			</p>
		{/if}

		{#if data.provider && data.simulated}
			<p class="fine">Development build: the provider is simulated, and no real check happens.</p>
		{/if}
	</section>
</PageShell>

<style>
	.av {
		display: grid;
		gap: var(--space-4);
	}

	/* What is left once the question and both answers are in view. */
	.picture {
		overflow: hidden;
		block-size: clamp(120px, 100dvh - 640px, 320px);
	}

	header {
		display: grid;
		gap: var(--space-2);
	}

	.lead {
		font-size: var(--text-lg);
		line-height: var(--lh-lg);
		color: var(--color-fg-muted);
	}

	.facts {
		display: grid;
		padding: 0;
		list-style: none;
	}

	.facts li {
		display: grid;
		gap: var(--space-1);
		padding-block: var(--space-2);
		border-block-start: 1px solid var(--color-border);
		color: var(--color-fg-muted);
	}

	.facts li:last-child {
		border-block-end: 1px solid var(--color-border);
	}

	.actions {
		display: grid;
		gap: var(--space-2);
	}

	.fine {
		font-size: var(--text-sm);
		line-height: var(--lh-sm);
		color: var(--color-fg-subtle);
	}
</style>

<!-- The code that opens this account anywhere, with a button to copy it. -->
<script lang="ts">
	import Button from './Button.svelte';

	interface Props {
		code: string;
		/** There is no other way back in, so say it plainly. */
		only?: boolean;
	}

	let { code, only = false }: Props = $props();
	let copied = $state(false);

	async function copy() {
		try {
			await navigator.clipboard.writeText(code);
			copied = true;
		} catch {
			// Not allowed here: the code can still be selected by hand.
		}
	}
</script>

<div class="access">
	<code>{code}</code>
	<Button variant="secondary" onclick={copy}>{copied ? 'Copied' : 'Copy code'}</Button>
	<p>
		{#if only}
			Save this code. It opens your account on another device or after you clear this browser, and
			without it we can't tell that it's you. Don't share it.
		{:else}
			Opens your account on any device. Don't share it.
		{/if}
	</p>
</div>

<style>
	.access {
		display: grid;
		gap: var(--space-2);
	}

	code {
		padding: var(--space-2);
		border: 1px dashed var(--color-border-strong);
		border-radius: var(--radius);
		font-size: var(--text-lg);
		line-height: var(--lh-md);
		font-weight: var(--weight-strong);
		text-align: center;
		user-select: all;
	}

	p {
		font-size: var(--text-sm);
		line-height: var(--lh-sm);
		color: var(--color-fg-muted);
	}
</style>

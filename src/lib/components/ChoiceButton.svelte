<!-- One path in a choice: tall, full width, with an A/B/C marker (DESIGN.md). -->
<script lang="ts">
	interface Props {
		index: number;
		label: string;
		disabled?: boolean;
		onclick: () => void;
	}

	let { index, label, disabled = false, onclick }: Props = $props();
</script>

<button type="button" class="choice" {disabled} {onclick} title={label}>
	<span class="index" aria-hidden="true">{String.fromCharCode(65 + index)}</span>
	<span class="text">{label}</span>
</button>

<style>
	.choice {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		inline-size: 100%;
		min-block-size: var(--tap-player);
		padding: var(--space-1) var(--space-2);
		border: 1px solid var(--color-border-strong);
		border-radius: var(--radius-lg);
		background: var(--color-surface-raised);
		color: var(--color-fg);
		font: inherit;
		font-size: var(--text-lg);
		line-height: var(--lh-md);
		text-align: start;
		cursor: pointer;
		transition:
			border-color var(--dur-fast) var(--ease),
			transform var(--dur-fast) var(--ease);
		-webkit-tap-highlight-color: transparent;
	}

	.choice:hover:enabled {
		border-color: var(--color-accent);
	}

	.choice:active:enabled {
		background: var(--color-surface);
		transform: scale(0.985);
	}

	.choice:disabled {
		color: var(--color-fg-subtle);
		cursor: not-allowed;
	}

	.index {
		flex: none;
		inline-size: var(--space-5);
		border-radius: 50%;
		background: var(--color-dominant);
		color: var(--color-accent);
		font-size: var(--text-sm);
		line-height: var(--space-5);
		text-align: center;
		font-weight: var(--weight-strong);
	}

	.text {
		display: -webkit-box;
		overflow: hidden;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
	}
</style>

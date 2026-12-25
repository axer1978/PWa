<!-- Two taps on the home page, and a realm to start in. Nothing is stored or sent. -->
<script lang="ts">
	import { LEADS, LIGHTS, MATCH, REALMS, type Lead, type Light } from '$lib/realms';
	import Button from './Button.svelte';
	import RoomScene from './RoomScene.svelte';

	/** Address of the rooms in a realm (through sign-in when needed). */
	let { hrefFor }: { hrefFor: (realm: string) => string } = $props();

	let light = $state<Light | null>(null);
	let lead = $state<Lead | null>(null);
	let realm = $derived(light && lead ? MATCH[light][lead] : null);
</script>

<section class="match" aria-labelledby="match">
	<div class="ask">
		<h2 id="match">Which realm is yours?</h2>
		<fieldset>
			<legend>What do you want to see by?</legend>
			{#each LIGHTS as o (o.id)}
				<label><input type="radio" name="light" value={o.id} bind:group={light} />{o.label}</label>
			{/each}
		</fieldset>
		<fieldset>
			<legend>Who leads?</legend>
			{#each LEADS as o (o.id)}
				<label><input type="radio" name="lead" value={o.id} bind:group={lead} />{o.label}</label>
			{/each}
		</fieldset>
	</div>

	<div class="answer" class:open={realm} aria-live="polite">
		{#if realm}
			<div class="picture"><RoomScene {realm} seed={realm} /></div>
			<div class="text">
				<p class="name">{REALMS[realm].name}</p>
				<p>{REALMS[realm].line}</p>
				<Button href={hrefFor(realm)}>Go in</Button>
			</div>
		{:else}
			<p class="wait">Two answers, and a door opens.</p>
		{/if}
	</div>
</section>

<style>
	.match {
		display: grid;
		gap: var(--space-3);
		padding: var(--space-3);
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
		background: var(--color-surface);
	}

	.ask {
		display: grid;
		align-content: center;
		gap: var(--space-3);
	}

	fieldset {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1);
		min-inline-size: 0;
		margin: 0;
		padding: 0;
		border: 0;
	}

	legend {
		padding: 0 0 var(--space-1);
		color: var(--color-fg-muted);
	}

	label {
		position: relative;
		display: inline-flex;
		align-items: center;
		min-block-size: var(--tap-min);
		padding-inline: var(--space-2);
		border: 1px solid var(--color-border-strong);
		border-radius: var(--radius);
		font-weight: var(--weight-strong);
		cursor: pointer;
	}

	label:hover {
		border-color: var(--color-fg);
	}

	label:has(:checked) {
		border-color: var(--color-accent);
		background: var(--color-accent);
		color: var(--color-on-accent);
	}

	label:has(:focus-visible) {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}

	/* Covers its label, so the whole chip is the target. */
	input {
		position: absolute;
		inset: 0;
		inline-size: 100%;
		block-size: 100%;
		margin: 0;
		opacity: 0;
		cursor: pointer;
	}

	.answer {
		display: grid;
		align-items: center;
		min-block-size: 240px;
		border: 1px dashed var(--color-border-strong);
		border-radius: var(--radius);
	}

	.answer.open {
		grid-template-columns: 128px minmax(0, 1fr);
		gap: var(--space-3);
		border-color: transparent;
	}

	.wait {
		justify-self: center;
		color: var(--color-fg-muted);
	}

	.picture {
		overflow: hidden;
		aspect-ratio: 3 / 4;
		border: 1px solid var(--color-accent);
		border-radius: 999px 999px var(--radius) var(--radius);
	}

	.text {
		display: grid;
		justify-items: start;
		gap: var(--space-1);
		color: var(--color-fg-muted);
	}

	.name {
		color: var(--color-fg);
		font-family: var(--font-display);
		font-size: var(--text-xl);
		line-height: var(--lh-xl);
	}

	@media (min-width: 900px) {
		.match {
			grid-template-columns: 1fr 1fr;
			padding: var(--space-4);
		}

		.answer.open {
			grid-template-columns: 184px minmax(0, 1fr);
		}
	}
</style>

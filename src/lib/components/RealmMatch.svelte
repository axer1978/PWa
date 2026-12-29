<!-- The six realms as doors, and two questions that narrow them to one.
     Runs in the browser; nothing is stored or sent. -->
<script lang="ts">
	import { LEADS, LIGHTS, MATCH, REALMS, type Lead, type Light, type RealmId } from '$lib/realms';
	import Button from './Button.svelte';
	import RoomGrid from './RoomGrid.svelte';
	import RoomTile from './RoomTile.svelte';

	interface Props {
		realms: { id: RealmId; count: number; free: boolean }[];
		/** Address of the rooms in a realm (through sign-in when needed). */
		hrefFor: (realm: string) => string;
	}

	let { realms, hrefFor }: Props = $props();

	let light = $state<Light | null>(null);
	let lead = $state<Lead | null>(null);
	let realm = $derived(light && lead ? MATCH[light][lead] : null);
	/** The realms the answers so far can still lead to. */
	let open = $derived(
		LIGHTS.filter((l) => !light || l.id === light).flatMap((l) =>
			LEADS.filter((o) => !lead || o.id === lead).map((o) => MATCH[l.id][o.id])
		)
	);
</script>

<section aria-labelledby="match">
	<header>
		<h2 id="match">Choose a door</h2>
		<p>Or answer two questions, and it chooses you.</p>
	</header>

	<div class="ask">
		<fieldset>
			<legend>What do you want to see by?</legend>
			<div class="options">
				{#each LIGHTS as o (o.id)}
					<label><input type="radio" name="light" value={o.id} bind:group={light} />{o.label}</label
					>
				{/each}
			</div>
		</fieldset>
		<fieldset>
			<legend>Who leads?</legend>
			<div class="options">
				{#each LEADS as o (o.id)}
					<label><input type="radio" name="lead" value={o.id} bind:group={lead} />{o.label}</label>
				{/each}
			</div>
		</fieldset>
		<div class="answer" aria-live="polite">
			{#if realm}
				<p><b>{REALMS[realm].name}.</b> {REALMS[realm].line}</p>
				<Button href={hrefFor(realm)} arrow>Go in</Button>
			{:else}
				<p>Two answers, and a door opens.</p>
			{/if}
		</div>
	</div>

	{#if realms.length}
		<RoomGrid fill>
			{#each realms as r (r.id)}
				<li>
					<RoomTile
						href={hrefFor(r.id)}
						scene="{r.id}-1"
						title={REALMS[r.id].name}
						badge={r.free ? 'Free room' : null}
						meta={r.count === 1 ? '1 room' : `${r.count} rooms`}
						faded={!open.includes(r.id)}
					/>
				</li>
			{/each}
		</RoomGrid>
		<p class="gate">What's inside each room opens once you've confirmed you're 18 or older.</p>
	{/if}
</section>

<style>
	section {
		display: grid;
		gap: var(--space-4);
	}

	header {
		display: grid;
		gap: var(--space-1);
	}

	header p,
	legend,
	.answer,
	.gate {
		color: var(--color-fg-muted);
	}

	legend,
	.gate {
		font-size: var(--text-sm);
		line-height: var(--lh-sm);
	}

	.ask {
		display: flex;
		flex-wrap: wrap;
		align-items: end;
		gap: var(--space-3) var(--space-4);
	}

	fieldset {
		min-inline-size: 0;
		margin: 0;
		padding: 0;
		border: 0;
	}

	legend {
		padding: 0 0 var(--space-1);
	}

	/* One track with the choices in it. */
	.options {
		display: inline-flex;
		padding: 4px;
		border: 1px solid var(--color-border-strong);
		border-radius: var(--radius-pill);
		background: var(--color-surface);
	}

	label {
		position: relative;
		display: inline-flex;
		align-items: center;
		min-block-size: var(--tap-min);
		padding-inline: var(--space-2);
		border-radius: var(--radius-pill);
		font-size: var(--text-sm);
		font-weight: var(--weight-strong);
		white-space: nowrap;
		cursor: pointer;
		transition:
			background-color var(--dur-base) var(--ease),
			color var(--dur-base) var(--ease);
	}

	@media (max-width: 374px) {
		label {
			padding-inline: var(--space-1);
			font-size: var(--text-xs);
		}
	}

	label:hover {
		background: var(--color-surface-raised);
	}

	label:has(:checked) {
		background: var(--color-fg);
		color: var(--color-dominant);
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
		display: flex;
		flex: 1 1 320px;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		/* The answer needs no more room than the question did. */
		min-block-size: 56px;
	}

	.answer p {
		flex: 1 1 200px;
	}

	.answer b {
		color: var(--color-fg);
		font-weight: var(--weight-strong);
	}
</style>

<!-- A conversation with an AI character. It always says that it is one. -->
<script lang="ts">
	import { tick } from 'svelte';
	import { resolve } from '$app/paths';
	import { BRAND_NAME } from '$lib/brand';
	import { MAX_MESSAGE, type ChatAnswer, type ChatLine } from '$lib/chat';
	import type { RealmId } from '$lib/realms';
	import Button from './Button.svelte';
	import Notice from './Notice.svelte';
	import RoomScene from './RoomScene.svelte';

	interface Props {
		character: {
			id: string;
			name: string;
			realm: RealmId;
			greeting: string;
			portrait: boolean;
		};
		lines: ChatLine[];
		left: number;
		locked: boolean;
		subscribed: boolean;
	}

	let {
		character,
		lines: firstLines,
		left: firstLeft,
		locked: firstLocked,
		subscribed
	}: Props = $props();

	// The page passes a new character through {#key}, so the first values are the only ones.
	// svelte-ignore state_referenced_locally
	let lines = $state(firstLines);
	// svelte-ignore state_referenced_locally
	let left = $state(firstLeft);
	let text = $state('');
	/** What was just sent, shown until the answer arrives. */
	let sending = $state<string | null>(null);
	// svelte-ignore state_referenced_locally
	let notice = $state<Exclude<ChatAnswer['kind'], 'reply'> | 'failed' | 'slow' | null>(
		firstLocked ? 'locked' : null
	);
	let log: HTMLElement;
	let box = $state<HTMLTextAreaElement>();
	const url = $derived(`/api/chat/${character.id}`);

	/** Repeats the reminder that this is an AI in long conversations. */
	const REMIND_MS = 3 * 60 * 60_000;
	let shown = $derived.by(() => {
		let since = lines[0]?.at ?? 0;
		return lines.map((line) => {
			const remind = line.at - since >= REMIND_MS;
			if (remind) since = line.at;
			return { ...line, remind };
		});
	});

	$effect(() => {
		void [lines.length, sending, notice];
		void tick().then(() => log.scrollTo({ top: log.scrollHeight }));
	});

	async function send(e?: Event) {
		e?.preventDefault();
		const message = text.trim();
		if (!message || sending !== null) return;
		sending = message;
		text = '';
		notice = null;
		let answer: ChatAnswer | null = null;
		let status = 0;
		try {
			const res = await fetch(url, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ text: message })
			});
			status = res.status;
			if (res.ok) answer = (await res.json()) as ChatAnswer;
		} catch {
			// Offline: handled below, like any other failure.
		}
		sending = null;
		if (answer?.kind === 'reply') {
			lines.push(answer.you, answer.them);
			left = answer.left;
		} else {
			// Give the words back, unless they crossed a line.
			if (answer?.kind !== 'refused') text = message;
			notice = answer?.kind ?? (status === 429 ? 'slow' : 'failed');
		}
		await tick();
		box?.focus();
	}

	function onkeydown(e: KeyboardEvent) {
		if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) void send(e);
	}

	async function clear() {
		if (!confirm(`Delete this conversation with ${character.name}? It can't be undone.`)) return;
		const res = await fetch(url, { method: 'DELETE' }).catch(() => null);
		if (res?.ok) lines = [];
		else notice = 'failed';
	}
</script>

<svelte:head><title>{BRAND_NAME}</title></svelte:head>

<div class="chat">
	<header>
		<a class="back" href={resolve('/chat')} aria-label="All characters">
			<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M15 5l-7 7 7 7" /></svg
			>
		</a>
		<div class="picture">
			{#if character.portrait}
				<img
					src={resolve('/chat/[characterId]/portrait', { characterId: character.id })}
					alt=""
					width="768"
					height="1024"
				/>
			{:else}
				<RoomScene realm={character.realm} seed={character.id} />
			{/if}
		</div>
		<div class="who">
			<h1>{character.name}</h1>
			<p>AI character, not a real person</p>
		</div>
		{#if lines.length}<button type="button" class="clear" onclick={clear}>Delete chat</button>{/if}
	</header>

	<main>
		<!-- Focusable, because it scrolls. -->
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div class="log" role="log" aria-label="Conversation" tabindex="0" bind:this={log}>
			<p class="aside">
				{character.name} is an AI. The replies are written by a computer. Say "red" to stop a scene.
			</p>
			<p class="line them">{character.greeting}</p>
			{#each shown as line (line.id)}
				{#if line.remind}
					<p class="aside">A reminder: {character.name} is an AI, not a real person.</p>
				{/if}
				<p class="line {line.from}">
					<span class="visually-hidden">{line.from === 'you' ? 'You' : character.name}:</span>
					{line.text}
				</p>
			{/each}
			{#if sending !== null}
				<p class="line you">{sending}</p>
				<p class="aside" role="status">{character.name} is writing…</p>
			{/if}
		</div>

		<div class="foot">
			{#if notice === 'help'}
				<Notice tone="info" title="Stepping out of the story for a moment">
					<p>
						If you're thinking about hurting yourself, please talk to a person now.
						<a href="https://findahelpline.com" rel="noreferrer" target="_blank"
							>findahelpline.com</a
						>
						lists free, confidential lines in your country. In immediate danger, call your local emergency
						number.
					</p>
				</Notice>
			{:else if notice === 'refused'}
				<Notice tone="error" title="{character.name} won't go there">
					<p>
						Everyone here is an adult, and everyone agrees to what happens. That message wasn't sent
						or kept.
					</p>
				</Notice>
			{:else if notice === 'locked'}
				<Notice tone="error" title="Chat is closed for today">
					<p>Too many messages crossed a line. It opens again tomorrow.</p>
				</Notice>
			{:else if notice === 'limit'}
				<Notice tone="info" title="That was your last message for today">
					<p>
						{subscribed
							? 'You get a new set tomorrow.'
							: 'Come back tomorrow, or keep talking with a plan.'}
					</p>
				</Notice>
				{#if !subscribed}<Button href="/pricing" full>See plans</Button>{/if}
			{:else if notice === 'slow'}
				<Notice tone="info" title="One at a time"><p>Wait a moment, then send it again.</p></Notice>
			{:else if notice === 'failed'}
				<Notice tone="error" title="No answer this time">
					<p>Something went wrong on the way. Your message is still here, so try again.</p>
				</Notice>
			{/if}

			{#if notice !== 'locked'}
				<form onsubmit={send}>
					<textarea
						bind:this={box}
						bind:value={text}
						{onkeydown}
						rows="1"
						maxlength={MAX_MESSAGE}
						aria-label="Your message to {character.name}"
						placeholder="Write to {character.name}"></textarea>
					<Button type="submit" disabled={!text.trim() || sending !== null}>Send</Button>
				</form>
				<p class="left">{left} {left === 1 ? 'message' : 'messages'} left today</p>
			{/if}
		</div>
	</main>
</div>

<style>
	.chat {
		display: grid;
		grid-template-rows: auto minmax(0, 1fr);
		grid-template-columns: minmax(0, 1fr);
		block-size: 100dvh;
		max-inline-size: 800px;
		margin-inline: auto;
	}

	header {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		padding: var(--space-1) var(--gutter);
		border-block-end: 1px solid var(--color-border);
	}

	.back {
		display: grid;
		place-items: center;
		min-inline-size: var(--tap-min);
		min-block-size: var(--tap-min);
		margin-inline-start: calc(-1 * var(--space-2));
		color: var(--color-fg-muted);
	}

	.back svg {
		inline-size: var(--space-3);
		fill: none;
		stroke: currentcolor;
		stroke-width: 2;
	}

	.picture {
		flex: none;
		overflow: hidden;
		inline-size: var(--space-6);
		aspect-ratio: 3 / 4;
		border: 1px solid var(--color-border-strong);
		border-radius: 999px 999px var(--radius) var(--radius);
	}

	.picture img {
		display: block;
		inline-size: 100%;
		block-size: 100%;
		object-fit: cover;
	}

	.who {
		flex: 1;
		min-inline-size: 0;
	}

	h1 {
		font-size: var(--text-xl);
		line-height: var(--lh-lg);
	}

	.who p,
	.aside,
	.left {
		color: var(--color-fg-muted);
		font-size: var(--text-sm);
		line-height: var(--lh-sm);
	}

	.clear {
		min-block-size: var(--tap-min);
		padding: 0;
		border: 0;
		background: none;
		color: var(--color-fg-muted);
		font: inherit;
		font-size: var(--text-sm);
		text-decoration: underline;
		cursor: pointer;
	}

	main {
		display: grid;
		grid-template-rows: minmax(0, 1fr) auto;
		min-block-size: 0;
	}

	.log {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		overflow-y: auto;
		overscroll-behavior: contain;
		padding: var(--space-3) var(--gutter);
	}

	.aside {
		align-self: center;
		max-inline-size: 48ch;
		text-align: center;
	}

	.line {
		max-inline-size: min(85%, 56ch);
		padding: var(--space-1) var(--space-2);
		border-radius: var(--radius);
		overflow-wrap: anywhere;
		white-space: pre-line;
	}

	.them {
		align-self: start;
		background: var(--color-surface-raised);
	}

	.you {
		align-self: end;
		background: var(--color-accent);
		color: var(--color-on-accent);
	}

	.foot {
		display: grid;
		gap: var(--space-1);
		padding: var(--space-2) var(--gutter) max(var(--space-1), env(safe-area-inset-bottom));
		border-block-start: 1px solid var(--color-border);
	}

	form {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: end;
		gap: var(--space-1);
	}

	textarea {
		field-sizing: content;
		min-block-size: var(--tap-min);
		max-block-size: 160px;
		padding: var(--space-1) var(--space-2);
		border: 1px solid var(--color-border-strong);
		border-radius: var(--radius);
		background: var(--color-surface-raised);
		color: var(--color-fg);
		font: inherit;
		line-height: 1.8;
		resize: none;
	}

	textarea::placeholder {
		color: var(--color-fg-muted);
	}
</style>

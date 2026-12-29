<!-- Frame for every non-player page: top bar, optional filters, content, one quiet legal row. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { BRAND_DESCRIPTION, BRAND_NAME } from '$lib/brand';

	interface Props {
		/** Shown in the tab title after the brand. */
		title?: string;
		signedIn?: boolean;
		/** Hides the sign-in/account action (e.g. on the unavailable page). */
		minimal?: boolean;
		/** Meta description for search and link previews. Keep it SFW and neutral. */
		description?: string;
		/** Full-width page (room grids) instead of a reading column. */
		wide?: boolean;
		/** Filters: beside the content on big screens, above it on phones. */
		sidebar?: Snippet;
		children: Snippet;
	}

	let {
		title,
		signedIn = false,
		minimal = false,
		description = BRAND_DESCRIPTION,
		wide = false,
		sidebar,
		children
	}: Props = $props();

	/** Marks the menu item of the page (or section) being shown. */
	const current = (path: string) =>
		page.url.pathname === path || page.url.pathname.startsWith(`${path}/`) ? 'page' : undefined;

	/** Thin outlines, 24 by 24; only phones show them. */
	const ICONS = {
		door: 'M6 20V10a6 6 0 0 1 12 0v10zM3.5 20h17M14.5 14v1.5',
		people:
			'M9 11.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3.5 19a5.5 5.5 0 0 1 11 0M15.5 5.8a3 3 0 0 1 0 5.4M17 14.2a5.5 5.5 0 0 1 3.5 4.8',
		talk: 'M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7a2.5 2.5 0 0 1-2.5 2.5H11l-4.5 4v-4A2.5 2.5 0 0 1 4 13.5z',
		key: 'M8 16.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM12.5 12H21v3M17 12v2.5',
		you: 'M12 11.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM5 20a7 7 0 0 1 14 0'
	} as const;

	interface Item {
		path: '/' | '/library' | '/group' | '/chat' | '/pricing' | '/account' | '/login';
		label: string;
		icon: keyof typeof ICONS;
	}
	let items = $derived<Item[]>([
		{ path: signedIn ? '/library' : '/', label: 'Rooms', icon: 'door' },
		{ path: '/group', label: 'Group', icon: 'people' },
		...(page.data.chat ? [{ path: '/chat', label: 'Chat', icon: 'talk' } as const] : []),
		{ path: '/pricing', label: 'Plans', icon: 'key' },
		signedIn
			? { path: '/account', label: 'Account', icon: 'you' }
			: { path: '/login', label: 'Sign in', icon: 'you' }
	]);

	let fullTitle = $derived(title ? `${title} · ${BRAND_NAME}` : BRAND_NAME);
</script>

<svelte:head>
	<title>{fullTitle}</title>
	<meta name="description" content={description} />
	<meta property="og:title" content={fullTitle} />
	<meta property="og:description" content={description} />
	<meta property="og:type" content="website" />
</svelte:head>

<a class="skip" href="#main">Skip to content</a>

<div class="frame">
	<header class="bar">
		{#if minimal}
			<!-- No way back into the app from the unavailable page. -->
			<span class="wordmark">{BRAND_NAME}</span>
		{:else}
			<a class="wordmark" href={resolve('/')} aria-label="{BRAND_NAME}, home">{BRAND_NAME}</a>
		{/if}
		{#if !minimal}
			<nav class="menu" aria-label="Main">
				{#each items as item (item.path)}
					<a href={resolve(item.path)} aria-current={current(item.path)}>
						<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"
							><path d={ICONS[item.icon]} /></svg
						>
						{item.label}
					</a>
				{/each}
			</nav>
		{/if}
	</header>

	<div class="body" class:split={sidebar}>
		{#if sidebar}{@render sidebar()}{/if}
		<main id="main" class:wide tabindex="-1">
			{@render children()}
		</main>
	</div>

	<footer class="legal">
		<nav aria-label="Legal">
			{#if !minimal}
				<a href={resolve('/legal/[doc]', { doc: 'terms' })}>Terms</a>
				<a href={resolve('/legal/[doc]', { doc: 'privacy' })}>Privacy</a>
				<a href={resolve('/legal/[doc]', { doc: 'age' })}>18+ policy</a>
			{/if}
			<!-- Attribution required by the DB-IP Lite licence (CC BY 4.0). -->
			<a href="https://db-ip.com" rel="noreferrer">IP Geolocation by DB-IP</a>
		</nav>
	</footer>
</div>

<style>
	/* Full-height frame so the legal row sits at the bottom on short pages. */
	.frame {
		display: grid;
		grid-template-rows: auto 1fr auto;
		grid-template-columns: minmax(0, 1fr);
		min-block-size: 100dvh;
		/* The top bar and the space over it: a picture may slide up behind it. */
		--bar: var(--space-10);
	}

	.skip {
		position: absolute;
		inset-inline-start: var(--space-2);
		inset-block-start: -100px;
		padding: var(--space-1) var(--space-2);
		background: var(--color-accent);
		color: var(--color-on-accent);
		z-index: 10;
	}

	.skip:focus {
		inset-block-start: var(--space-1);
	}

	/* The name on the left, the menu in the middle of its own pill, over the page. */
	.bar {
		position: sticky;
		inset-block-start: var(--space-2);
		z-index: 5;
		display: flex;
		align-items: center;
		justify-content: space-between;
		inline-size: calc(100% - 2 * var(--gutter));
		max-inline-size: calc(1680px - 2 * var(--gutter));
		min-block-size: var(--space-8);
		margin: var(--space-2) auto 0;
		padding-inline: var(--space-3) var(--space-1);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-pill);
		background: var(--color-glass);
		backdrop-filter: blur(24px);
	}

	.menu {
		display: flex;
	}

	.menu a {
		display: inline-flex;
		align-items: center;
		min-block-size: var(--tap-min);
		padding-inline: var(--space-2);
		border-radius: var(--radius-pill);
		color: var(--color-fg-muted);
		font-size: var(--text-sm);
		font-weight: var(--weight-strong);
		text-decoration: none;
		transition:
			background-color var(--dur-base) var(--ease),
			color var(--dur-base) var(--ease);
	}

	.menu a:hover {
		color: var(--color-fg);
	}

	.menu a[aria-current] {
		background: var(--color-surface-raised);
		color: var(--color-fg);
	}

	.menu svg {
		display: none;
		inline-size: var(--space-3);
		fill: none;
		stroke: currentcolor;
		stroke-width: 1.4;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.body {
		min-inline-size: 0;
	}

	@media (min-width: 1000px) {
		.split {
			display: grid;
			grid-template-columns: 256px minmax(0, 1fr);
			inline-size: 100%;
			max-inline-size: 1680px;
			margin-inline: auto;
		}
	}

	.wordmark {
		display: inline-flex;
		align-items: center;
		min-block-size: var(--tap-min);
		font-family: var(--font-brand);
		font-size: 1.75rem;
		line-height: var(--lh-lg);
		color: var(--color-fg);
		text-decoration: none;
		letter-spacing: 0.02em;
	}

	/* On a phone the name scrolls away and the menu floats within reach of a thumb. */
	@media (max-width: 699px) {
		.frame {
			--bar: var(--space-8);
			padding-block-end: calc(var(--space-10) + env(safe-area-inset-bottom));
		}

		.bar {
			position: relative;
			margin-block-start: 0;
			border-color: transparent;
			background: none;
			backdrop-filter: none;
			padding-inline: 0;
		}

		.menu {
			position: fixed;
			inset-inline: var(--space-2);
			inset-block-end: max(var(--space-2), env(safe-area-inset-bottom));
			z-index: 5;
			justify-content: space-between;
			max-inline-size: 440px;
			margin-inline: auto;
			padding: 4px;
			border: 1px solid var(--color-border);
			border-radius: var(--radius-lg);
			background: var(--color-glass);
			backdrop-filter: blur(24px);
		}

		.menu a {
			flex: 1;
			flex-direction: column;
			justify-content: center;
			gap: 2px;
			min-block-size: 56px;
			padding-inline: 0;
			border-radius: 20px;
			font-size: var(--text-xs);
			line-height: var(--lh-xs);
			white-space: nowrap;
		}

		.menu svg {
			display: block;
		}
	}

	main {
		inline-size: 100%;
		max-inline-size: calc(var(--content-max) + 2 * var(--gutter));
		margin-inline: auto;
		padding: var(--space-6) var(--gutter) var(--space-8);
		outline: none;
	}

	main.wide {
		max-inline-size: 1680px;
		padding-block: var(--space-4) var(--space-8);
	}

	.legal {
		padding: var(--space-3) var(--gutter) var(--space-4);
	}

	.legal nav {
		display: flex;
		flex-wrap: wrap;
		gap: 0 var(--space-3);
		justify-content: center;
	}

	.legal a {
		display: inline-flex;
		align-items: center;
		min-block-size: var(--tap-min);
		font-size: var(--text-sm);
		color: var(--color-fg-muted);
		text-decoration: none;
	}

	.legal a:hover {
		color: var(--color-fg);
		text-decoration: underline;
	}
</style>

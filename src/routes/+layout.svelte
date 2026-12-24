<script lang="ts">
	import '@fontsource/instrument-serif/400.css';
	import '@fontsource/instrument-serif/400-italic.css';
	import '@fontsource-variable/instrument-sans/index.css';
	import '$lib/styles/tokens.css';
	import '$lib/styles/base.css';

	let { children, data } = $props();
</script>

<svelte:head>
	{#if data.analytics}
		<!-- Self-hosted and cookieless. Query strings are left out: they can hold tokens. -->
		<script
			defer
			src={data.analytics.src}
			data-website-id={data.analytics.websiteId}
			data-exclude-search="true"
			data-do-not-track="true"
		></script>
	{/if}
</svelte:head>

{@render children()}

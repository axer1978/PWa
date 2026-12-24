<script lang="ts">
	import PageShell from '$lib/components/PageShell.svelte';
</script>

<!-- Shown by the service worker when there's no connection. Holds nothing personal. -->
<PageShell title="Offline" minimal>
	<section>
		<h1>You're offline</h1>
		<p>
			Sessions stream from our server and are never stored on your device. Reconnect, then reload.
		</p>
	</section>
</PageShell>

<style>
	section {
		display: grid;
		gap: var(--space-3);
	}

	p {
		color: var(--color-fg-muted);
	}
</style>

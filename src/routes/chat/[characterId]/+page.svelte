<script lang="ts">
	import Chat from '$lib/components/Chat.svelte';

	let { data } = $props();
</script>

{#key data.character.id}
	<Chat {...data} />
{/key}

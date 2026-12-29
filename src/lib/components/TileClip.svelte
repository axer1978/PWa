<!-- The moving picture on a character's card: fetched the first time it's wanted, over the still. -->
<script lang="ts">
	interface Props {
		src: string;
		active: boolean;
	}

	let { src, active }: Props = $props();

	let url = $state<string | null>(null);
	let video = $state<HTMLVideoElement>();
	let wanted = false;

	$effect(() => {
		if (!active || wanted) return;
		wanted = true;
		// From memory: Safari asks for a file in pieces otherwise. Without it, the still stays.
		void fetch(src)
			.then(async (res) => {
				if (res.ok) url = URL.createObjectURL(await res.blob());
			})
			.catch(() => (wanted = false));
	});

	$effect(() => () => {
		if (url) URL.revokeObjectURL(url);
	});

	$effect(() => {
		if (active) video?.play().catch(() => {});
		else video?.pause();
	});
</script>

{#if url}
	<video
		bind:this={video}
		class:active
		src={url}
		muted
		loop
		playsinline
		disablepictureinpicture
		tabindex="-1"
		aria-hidden="true"
	></video>
{/if}

<style>
	video {
		position: absolute;
		inset: 0;
		inline-size: 100%;
		block-size: 100%;
		object-fit: cover;
		opacity: 0;
		transition: opacity var(--dur-base) var(--ease);
	}

	.active {
		opacity: 1;
	}
</style>

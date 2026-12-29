<!--
	The picture of a room's place (static/scenes, made by scripts/scenes.ts). Nobody in
	it, and safe for work, so it can be used on public pages. The light answers to
	--level (0 to 1), which the player sets from the sound. Fills its parent.
-->
<script lang="ts">
	import { asset } from '$app/paths';

	interface Props {
		scene: string;
		/** How wide it is shown, for picking the smaller file. */
		sizes?: string;
		/** In view when the page opens: fetched at once. */
		eager?: boolean;
	}

	let { scene, sizes = '(min-width: 700px) 25vw, 50vw', eager = false }: Props = $props();
</script>

<img
	class="scene"
	src={asset(`/scenes/${scene}.webp`)}
	srcset="{asset(`/scenes/${scene}-small.webp`)} 640w, {asset(`/scenes/${scene}.webp`)} 1280w"
	{sizes}
	alt=""
	width="1280"
	height="1280"
	loading={eager ? 'eager' : 'lazy'}
	fetchpriority={eager ? 'high' : undefined}
	decoding="async"
/>

<style>
	.scene {
		display: block;
		inline-size: 100%;
		block-size: 100%;
		object-fit: cover;
		/* Moons and windows are up high: a wide crop keeps them. */
		object-position: 50% 24%;
		filter: brightness(calc(1 + var(--level, 0) * 0.5));
	}
</style>

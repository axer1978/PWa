<!--
	A character's picture, as on a call: it changes with the mood, and where there are
	clips they move, talking while there are words and listening in between. Without
	clips, with reduced motion or on a metered connection it is a still.
	Fills its parent; the light follows --level.
-->
<script lang="ts">
	import { onMount } from 'svelte';
	import { SvelteMap } from 'svelte/reactivity';
	import { MOTIONS, type Look } from '$lib/looks';

	interface Props {
		src: string;
		looks: readonly Look[];
		/** The clips there are: "talk" and "idle", or "warm-talk" and "warm-idle". */
		clips: readonly string[];
		look: Look | undefined;
		speaking: boolean;
		playing: boolean;
	}

	let { src, looks, clips, look, speaking, playing }: Props = $props();

	/** Clips play from memory: Safari asks for a file in pieces otherwise. */
	const loaded = new SvelteMap<string, string>();

	const name = (motion: string) => (look ? `${look}-${motion}` : motion);
	let still = $derived(looks.find((l) => l === look));
	let here = $derived(
		MOTIONS.map((motion) => ({ motion, url: loaded.get(name(motion)) })).filter((m) => m.url)
	);
	let motion = $derived(speaking ? 'talk' : 'idle');

	onMount(() => {
		const { saveData } = (navigator as { connection?: { saveData?: boolean } }).connection ?? {};
		if (saveData || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
		const gone = new AbortController();
		void (async () => {
			// What is needed first comes first; the others follow one by one.
			const first = clips.filter((c) => c === name('talk') || c === name('idle'));
			for (const clip of new Set([...first, ...clips])) {
				try {
					const res = await fetch(`${src}?clip=${clip}`, { signal: gone.signal });
					if (res.ok) loaded.set(clip, URL.createObjectURL(await res.blob()));
				} catch {
					if (gone.signal.aborted) return; // Otherwise: the still is enough.
				}
			}
		})();
		return () => {
			gone.abort();
			for (const url of loaded.values()) URL.revokeObjectURL(url);
		};
	});

	/** Keeps a clip in step with the sound: it stops when the room is paused. */
	function follow(video: HTMLVideoElement, run: boolean) {
		const update = (go: boolean) => {
			if (go) video.play().catch(() => {});
			else video.pause();
		};
		update(run);
		return { update };
	}
</script>

<img class="behind" {src} alt="" width="768" height="1024" />
<img class="host" {src} alt="" width="768" height="1024" />
<!-- All there from the start, so a change of mood is a fade and not a wait. -->
{#each looks as l (l)}
	<img
		class="host fades"
		class:shown={l === still}
		src="{src}?look={l}"
		alt=""
		width="768"
		height="1024"
	/>
{/each}
{#each here as m (m.url)}
	<video
		class="host fades"
		class:shown={m.motion === motion}
		src={m.url}
		muted
		loop
		playsinline
		disablepictureinpicture
		tabindex="-1"
		aria-hidden="true"
		data-motion={m.motion}
		use:follow={playing}
	></video>
{/each}

<style>
	.host,
	.behind {
		position: absolute;
		inset: 0;
		inline-size: 100%;
		block-size: 100%;
		object-fit: cover;
		object-position: 50% 12%;
	}

	/* The light on them follows the voice. */
	.host {
		filter: brightness(calc(0.86 + var(--level, 0) * 0.5));
	}

	.behind {
		display: none;
		filter: blur(24px) brightness(0.45);
		transform: scale(1.1);
	}

	.fades {
		opacity: 0;
		transition: opacity var(--dur-base) var(--ease);
	}

	.shown {
		opacity: 1;
	}

	@media (prefers-reduced-motion: no-preference) {
		.host {
			animation: breathe 7s ease-in-out infinite alternate;
		}
	}

	@keyframes breathe {
		to {
			transform: scale(1.03) translateY(-0.6%);
		}
	}

	@media (min-width: 1000px) {
		.behind {
			display: block;
		}

		.host {
			object-fit: contain;
		}
	}
</style>

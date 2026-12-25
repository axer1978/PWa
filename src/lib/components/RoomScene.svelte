<!--
	The picture for a room: its realm, drawn in code as layers of shadow and one
	light. No people, and safe for work, so it can be used on public pages. The
	light answers to --level (0 to 1), which the player sets from the sound.
	Works cropped to a door (3:4) or a wide screen (16:9): the subject is centred.
-->
<script lang="ts">
	import type { RealmId } from '$lib/realms';

	interface Props {
		realm: RealmId;
		/** Small differences between rooms of the same realm. */
		seed: string;
	}

	let { realm, seed }: Props = $props();

	function hash(s: string) {
		let h = 2166136261;
		for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
		return (h ^ (h >>> 13)) >>> 0;
	}

	let h = $derived(hash(seed));
	let shift = $derived((h % 5) * 9 - 18);
	let flip = $derived((h >>> 4) % 2 === 1);
	let high = $derived((h >>> 7) % 3);
	/** Rooms of one realm differ in tint and in how close you stand. */
	let tint = $derived((((h >>> 9) % 5) - 2) * (realm === 'hall' ? 4 : 8));
	let zoom = $derived(1 + ((h >>> 12) % 4) * 0.09);

	/** A pointed arch standing on the ground: half-width, spring line, tip. */
	const arch = (w: number, y: number, tip: number, base = 240) =>
		`M${160 - w} ${base}V${y}Q${160 - w} ${y - w * 0.72} 160 ${tip}Q${160 + w} ${y - w * 0.72} ${160 + w} ${y}V${base}z`;

	const CANDLES = [
		[70, 202, 26],
		[84, 206, 16],
		[98, 200, 34],
		[113, 207, 14],
		[126, 198, 20],
		[194, 198, 24],
		[208, 207, 13],
		[221, 200, 36],
		[236, 206, 18],
		[250, 202, 28]
	] as const;
	const STARS = [
		[62, 44],
		[88, 70],
		[106, 36],
		[212, 48],
		[236, 76],
		[256, 40],
		[34, 62],
		[284, 66]
	] as const;
	const ROSES = [
		[86, 168, 11],
		[104, 196, 14],
		[72, 206, 9],
		[222, 154, 10],
		[238, 188, 14],
		[214, 208, 11]
	] as const;
</script>

<svg
	class="scene {realm}"
	style:--tint={tint}
	viewBox="0 0 320 240"
	preserveAspectRatio="xMidYMid slice"
	aria-hidden="true"
	focusable="false"
>
	<rect class="sky" width="320" height="240" />
	<g transform="translate(160 240) scale({flip ? -zoom : zoom} {zoom}) translate(-160 -240)">
		{#if realm === 'court' || realm === 'wood' || realm === 'garden'}
			<g class="glow">
				{#each [128, 98, 72, 50] as r (r)}<circle cx={160 + shift} cy={78 + high * 6} {r} />{/each}
			</g>
			<circle class="moon" cx={160 + shift} cy={78 + high * 6} r="30" />
			<circle class="crater" cx={152 + shift} cy={70 + high * 6} r="6" />
			<circle class="crater" cx={170 + shift} cy={86 + high * 6} r="9" />
			{#each STARS as [x, y] (x)}<circle class="star" cx={x} cy={y} r="1" />{/each}
		{/if}

		{#if realm === 'court'}
			<path class="far" d="M0 240V176q40-22 84 2t92-8 144 4v66z" />
			<path
				class="mid"
				d="M90 240V162h-4l15-40 15 40h-4v20h22v-62h-6l22-62 22 62h-6v62h22v-30h-4l15-36 15 36h-4v88z"
			/>
			<path class="near" d="M0 240v-34q60-20 120-6t112-4 88 2v42z" />
			{#each [[99, 172], [147, 134], [147, 158], [208, 164]] as [x, y] (`${x}-${y}`)}
				<path class="flame" d="M{x} {y}v-9q2.5-6 5 0v9z" />
			{/each}
			<path class="path" d="M146 240q4-24 2-42h6q0 20 14 42z" />
		{:else if realm === 'wood'}
			<path class="far" d="M0 240v-52q50-14 100-4t110-6 110 6v56z" />
			<path
				class="branches thin"
				d="M118 240V96M118 150l-20-28M118 128l16-26M206 240V88M206 142l22-30M206 120l-18-30"
			/>
			<path
				class="branches"
				d="M62 240V20M62 132 34 92M62 104l30-38M62 74 40 44M262 240V10M262 140l-42-30-30-4M220 110l-14-18M262 90l26-34M262 60l-22-32"
			/>
			<!-- The raven -->
			<path class="near" d="M178 104q-2-13 9-17 4-9 13-7l9 4-7 3q3 12-7 19l-13 6-14 9 5-10z" />
			<circle class="flame" cx="201" cy="83" r="1.3" />
			<path class="near" d="M0 240v-26q80-16 160-4t160-4v34z" />
		{:else if realm === 'garden'}
			<path class="far" d="M0 240v-46q80-20 160-8t160-6v60z" />
			<!-- The gate -->
			<path class="iron" d="M112 220v-96q48-52 96 0v96M112 150h96M112 204h96" />
			{#each [124, 136, 148, 160, 172, 184, 196] as x (x)}
				<path class="iron thin" d="M{x} 220V{122 - Math.sqrt(48 ** 2 - (x - 160) ** 2) * 0.55}" />
			{/each}
			<path class="near" d="M160 88l5 12-5 8-5-8z" />
			<!-- Briars over it -->
			<path
				class="vine"
				d="M58 240c10-60 60-50 46-104s-34-30-24-66M262 240c-6-50-60-44-44-92s40-34 26-74M92 214c40-8 30-40 62-36"
			/>
			<path
				class="near"
				d="M74 186l-9-4 10-3zM108 158l9-4-8-5zM102 128l-10-1 7-7zM84 96l-9 1 6-7zM228 190l10-2-7-7zM214 166l-9-4 9-5zM236 126l10 0-6-7z"
			/>
			{#each ROSES as [x, y, r] (x)}
				<circle class="petal" cx={x} cy={y} {r} />
				<circle class="petal inner" cx={x + r * 0.14} cy={y - r * 0.1} r={r * 0.66} />
				<circle class="petal heart" cx={x - r * 0.05} cy={y} r={r * 0.3} />
			{/each}
			<path class="near" d="M0 240v-18q80-10 160-2t160-4v24z" />
		{:else if realm === 'crypt'}
			<path class="far" d={arch(138, 128, 8)} />
			<path class="mid" d={arch(106, 132, 40)} />
			<path class="deep" d={arch(76, 138, 70)} />
			<g class="glow">
				{#each [70, 48, 30] as r (r)}<circle cx="160" cy="160" {r} />{/each}
			</g>
			<path class="lit" d={arch(17, 164, 142, 212)} />
			<path class="near" d="M0 240v-34h320v34z" />
			{#each CANDLES as [x, y, tall] (x)}
				<circle class="halo" cx={x} cy={y - tall - 6} r={15 + (tall % 7)} />
				<path class="wax" d="M{x - 4} {y + 8}V{y - tall}h8V{y + 8}z" />
				<path class="flame flicker" d="M{x} {y - tall - 14}q5 8 0 13-5-5 0-13z" />
			{/each}
		{:else if realm === 'chapel'}
			<path class="far" d="M0 0h44v240H0zM276 0h44v240h-44z" />
			<g class="glow">
				{#each [118, 92, 68] as r (r)}<circle cx="160" cy="96" {r} />{/each}
			</g>
			<path class="lit" d={arch(56, 92, 26, 176)} />
			<path
				class="pane"
				d="M104 134h37v42h-37zM160 104h19v30h-19zM141 104h19v30h-19zM179 134h37v42h-37z"
			/>
			<circle class="pane" cx="160" cy="78" r="21" />
			<path class="lead" d="M141 176V104M179 176V104M160 176V98M104 134h112" />
			<circle class="lead" cx="160" cy="78" r="21" />
			{#each [0, 45, 90, 135, 180, 225, 270, 315] as a (a)}
				<circle class="lead" cx="160" cy="68" r="6" transform="rotate({a} 160 78)" />
			{/each}
			<path class="water" d="M0 176h320v64H0z" />
			{#each [[116, 184, 88], [126, 192, 70], [112, 201, 92], [132, 211, 52], [120, 222, 84]] as [x, y, w] (y)}
				<rect class="ripple" {x} {y} width={w} height="3" rx="1.5" />
			{/each}
			<path class="near" d="M0 240v-20q26-16 60 4l12 16zM320 240v-30q-34-6-58 18l-8 12z" />
		{:else}
			<g class="glow">
				{#each [120, 92, 66] as r (r)}<circle cx="160" cy="112" {r} />{/each}
			</g>
			<!-- The empty throne -->
			<path
				class="near"
				d="M128 206V96l6-22 8 14 18-34 18 34 8-14 6 22v110h-8v18h-8v-18h-32v18h-8v-18z"
			/>
			<path class="cushion" d="M138 100q22-34 44 0v52h-44zM132 160h56v16h-56z" />
			<path class="near" d="M118 146h14v62h-14zM188 146h14v62h-14z" />
			<circle class="flame" cx="160" cy="70" r="3" />
			<path class="floor" d="M0 214h320v26H0z" />
			<path class="carpet" d="M136 214h48l26 26H110z" />
			<!-- Curtains, drawn back -->
			<path class="drape" d="M0 0h112q-2 70-46 112Q48 160 58 240H0z" />
			<path class="drape" d="M320 0H208q2 70 46 112 18 48 8 128h58z" />
			<path
				class="fold"
				d="M22 0q8 120 0 240M48 0q4 80-14 122T36 240M78 0q-2 70-30 108M298 0q-8 120 0 240M272 0q-4 80 14 122t-2 118M242 0q2 70 30 108"
			/>
			<path class="rope" d="M34 118q18 10 34-8M286 118q-18 10-34-8" />
		{/if}
	</g>
</svg>

<style>
	.scene {
		display: block;
		inline-size: 100%;
		block-size: 100%;
		--h: calc(222 + var(--tint));
		--l: 40;
	}

	.wood {
		--h: calc(168 + var(--tint));
		--l: 48;
	}

	.crypt {
		--h: calc(18 + var(--tint));
		--l: 36;
	}

	.hall {
		--h: calc(350 + var(--tint));
		--l: 24;
	}

	.chapel {
		--h: calc(190 + var(--tint));
		--l: 176;
	}

	.garden {
		--h: calc(334 + var(--tint));
		--l: 340;
	}

	.sky {
		fill: hsl(var(--h) 42% 10%);
	}

	.far {
		fill: hsl(var(--h) 36% 15%);
	}

	.mid {
		fill: hsl(var(--h) 42% 11%);
	}

	.deep {
		fill: hsl(var(--h) 46% 7%);
	}

	.near {
		fill: hsl(var(--h) 48% 4%);
	}

	.glow {
		opacity: calc(0.72 + var(--level, 0) * 0.7);
	}

	.glow circle {
		fill: hsl(var(--h) 62% 52% / 0.17);
	}

	.crypt .glow circle,
	.hall .glow circle {
		fill: hsl(var(--l) 90% 52% / 0.16);
	}

	.moon {
		fill: hsl(var(--h) 52% 86%);
	}

	.garden .moon {
		fill: hsl(var(--h) 66% 74%);
	}

	.crater {
		fill: hsl(var(--h) 34% 70% / 0.5);
	}

	.star {
		fill: hsl(var(--h) 60% 86% / 0.8);
	}

	.flame {
		fill: hsl(var(--l) 96% 68%);
	}

	.halo {
		fill: hsl(var(--l) 95% 55% / 0.17);
	}

	.wax {
		fill: hsl(var(--l) 34% 66%);
	}

	.lit {
		fill: hsl(var(--l) 74% 62%);
	}

	.chapel .lit {
		fill: hsl(var(--h) 52% 46%);
	}

	.pane {
		fill: hsl(var(--h) 56% 34%);
	}

	.path {
		fill: hsl(var(--h) 34% 22%);
	}

	.branches,
	.iron,
	.vine,
	.lead,
	.fold,
	.rope {
		fill: none;
		stroke: hsl(var(--h) 48% 5%);
		stroke-width: 7;
		stroke-linecap: round;
	}

	.branches.thin {
		stroke: hsl(var(--h) 36% 10%);
		stroke-width: 4;
	}

	.iron {
		stroke-width: 4;
	}

	.iron.thin {
		stroke-width: 2;
	}

	.vine {
		stroke-width: 4;
	}

	.lead {
		stroke-width: 2.5;
	}

	.petal {
		fill: hsl(var(--l) 70% 34%);
	}

	.petal.inner {
		fill: hsl(var(--l) 76% 46%);
	}

	.petal.heart {
		fill: hsl(var(--l) 70% 26%);
	}

	.water {
		fill: hsl(var(--h) 60% 9%);
	}

	.ripple {
		fill: hsl(var(--h) 60% 50% / 0.55);
	}

	.cushion {
		fill: hsl(var(--h) 74% 30%);
	}

	.floor {
		fill: hsl(var(--h) 40% 7%);
	}

	.carpet {
		fill: hsl(var(--h) 72% 24%);
	}

	.drape {
		fill: hsl(var(--h) 72% 22%);
	}

	.fold {
		stroke: hsl(var(--h) 70% 14%);
		stroke-width: 5;
	}

	.rope {
		stroke: hsl(var(--l) 70% 58%);
		stroke-width: 3;
	}

	@media (prefers-reduced-motion: no-preference) {
		.flicker {
			animation: flicker 2.6s ease-in-out infinite alternate;
			transform-box: fill-box;
			transform-origin: bottom;
		}

		.flicker:nth-of-type(2n) {
			animation-duration: 3.4s;
		}
	}

	@keyframes flicker {
		0%,
		60% {
			transform: none;
		}

		75% {
			transform: scaleY(0.84);
		}

		100% {
			transform: scaleY(1.08);
		}
	}
</style>

// The pictures of the realms: empty places, nobody in them, safe for work, so
// they can be shown before the 18+ step. Made once and shipped with the app.
//
//   npm run scenes               the ones that are missing (delete one to redo it)
//   npm run scenes -- 7          the same, with other drafts than before
//
// Needs CHAT_API_KEY in .env (Venice). $0.01 a picture.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { chromium } from '@playwright/test';
import type { RealmId } from '../src/lib/realms';

const OUT = 'static/scenes';

/** Three of each: rooms in one realm take turns (src/lib/server/content/catalog.ts). */
const PLACES: Record<RealmId, [string, string, string]> = {
	court: [
		'A gothic castle with one tall tower on a cliff under a huge full moon, a few windows lit in amber, thin silver mist, deep blue night',
		'A long moonlit palace colonnade with a polished black marble floor, one shaft of cold silver light, deep blue night',
		'A tall gothic arched window with sheer curtains stirring in the wind, a full moon behind it, a dark empty bedchamber, cold silver blue light'
	],
	wood: [
		'A raven on a bare black branch in front of a pale full moon, a misty ancient forest at night, dark emerald green tones',
		'A narrow path between enormous twisted old trees at night, one hanging iron lantern glowing far ahead, green mist',
		'A black forest lake at night with fallen tree trunks and fog, moonlight on still water, deep green tones'
	],
	crypt: [
		'A stone crypt with a pointed vault, a hundred thick melting candles on the steps, warm amber light falling into black shadow',
		'An old iron door standing half open at the end of a vaulted stone corridor, candles along both walls, warm amber glow',
		'One tall candle burning on a black stone altar, wax running down, thin smoke, everything else in darkness, amber light'
	],
	hall: [
		'An empty carved black wooden throne with deep red velvet upholstery between heavy red velvet curtains, one low warm spotlight, black shadows',
		'A red velvet armchair beside a dying fireplace in a dark panelled room, deep crimson and ember light',
		'Heavy crimson velvet curtains parted a little, warm light spilling through the gap onto a dark wooden floor'
	],
	chapel: [
		'A flooded gothic chapel, a tall window of plain geometric blue glass panes reflected in still black water, teal light in mist',
		'Stone columns rising out of dark still water inside a ruined cathedral, one beam of teal light from above',
		'A bronze bell half sunk in dark clear water inside a flooded stone vault, turquoise light from above'
	],
	garden: [
		'A black wrought iron gate overgrown with thorns and dark red roses at night, a faint rose coloured moon behind it',
		'A close view of dark crimson roses and long thorns with drops of water, black background, low rose coloured light',
		'A walled garden at night with a stone path between tall rose bushes, thorn branches arching above, dim magenta moonlight'
	]
};

const LOOK =
	'Cinematic film still, photorealistic, a real location. The subject is in the centre with dark space around it. ' +
	'Low key lighting, one light source, deep rich blacks, fine detail, anamorphic lens, subtle film grain. ' +
	'Nobody in the picture: no people, no figures, no statues, no faces. No text, no frame.';

const jobs = Object.entries(PLACES).flatMap(([realm, places]) =>
	places.map((place, i) => ({
		name: `${realm}-${i + 1}`,
		prompt: `${place}. ${LOOK}`,
		width: 1280,
		height: 1280
	}))
);
jobs.push({
	name: 'hero',
	prompt:
		'An empty carved black gothic throne with deep red velvet upholstery on the far right of the picture, a heavy red velvet curtain behind it, lit by one low warm light from the right. ' +
		`The whole left half of the picture is almost black empty shadow. ${LOOK.replace('The subject is in the centre with dark space around it. ', '')}`,
	width: 1280,
	height: 720
});

const key = process.env.CHAT_API_KEY || parseEnv(readFileSync('.env', 'utf8')).CHAT_API_KEY;
if (!key) throw new Error('put your Venice key in .env as CHAT_API_KEY first');
const seed = Number(process.argv[2] ?? 1);
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage();
/** Chrome does the shrinking, so there is no image library to install. */
const shrink = (image: string, scale: number, quality: number) =>
	page.evaluate(
		async ([src, by, q]) => {
			const img = new Image();
			img.src = `data:image/webp;base64,${src}`;
			await img.decode();
			const canvas = document.createElement('canvas');
			canvas.width = Math.round(img.width * by);
			canvas.height = Math.round(img.height * by);
			const ctx = canvas.getContext('2d')!;
			ctx.imageSmoothingQuality = 'high';
			ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
			return canvas.toDataURL('image/webp', q).split(',')[1]!;
		},
		[image, scale, quality] as const
	);

const missing = jobs.filter((j) => !existsSync(`${OUT}/${j.name}.webp`));
let failed = 0;
// A few at a time: Venice limits how many pictures it draws at once.
for (let i = 0; i < missing.length; i += 5) {
	await Promise.all(
		missing.slice(i, i + 5).map(async ({ name, ...picture }) => {
			const res = await fetch('https://api.venice.ai/api/v1/image/generate', {
				method: 'POST',
				headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
				body: JSON.stringify({
					model: 'z-image-turbo',
					...picture,
					format: 'webp',
					return_binary: false,
					safe_mode: true,
					hide_watermark: true,
					seed
				}),
				signal: AbortSignal.timeout(90_000)
			}).catch((e: unknown) => String(e));
			if (typeof res === 'string' || !res.ok) {
				failed++;
				return console.log(`scenes: ${name} ${typeof res === 'string' ? res : res.status}`);
			}
			const image = ((await res.json()) as { images: string[] }).images[0]!;
			const small = await shrink(image, 0.5, 0.74);
			writeFileSync(`${OUT}/${name}.webp`, Buffer.from(await shrink(image, 1, 0.78), 'base64'));
			writeFileSync(`${OUT}/${name}-small.webp`, Buffer.from(small, 'base64'));
			console.log(`scenes: ${OUT}/${name}.webp`);
		})
	);
}
await browser.close();
if (failed) process.exitCode = 1;

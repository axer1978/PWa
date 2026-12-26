// Portraits of the AI characters, made once and shipped with the app.
//
//   npm run portraits                     4 drafts of everyone who has none yet
//   npm run portraits -- isolde 8         8 new drafts of one character
//   npm run portraits -- pick isolde=3    keep a draft (config/portraits/isolde.webp)
//
//   npm run portraits -- moods isolde      her portrait in every mood she has none for yet
//                                         (delete one in config/portraits to redo it)
//
// Needs CHAT_API_KEY in .env (Venice). Every draft costs money.
import {
	copyFileSync,
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	writeFileSync
} from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { LOOKS } from '../src/lib/looks';
import { getCharacters, portraitFile, PORTRAITS } from '../src/lib/server/chat/characters';
import { MAX_DRAFTS, moodRequest, portraitRequest } from './lib/portrait';

const DRAFTS = '.portraits';
const { characters } = getCharacters();
const args = process.argv.slice(2);

function character(id: string | undefined) {
	const found = characters.find((c) => c.id === id);
	if (!found) throw new Error(`no character "${id}": ${characters.map((c) => c.id).join(', ')}`);
	return found;
}

if (args[0] === 'pick') {
	mkdirSync(PORTRAITS, { recursive: true });
	for (const choice of args.slice(1)) {
		const [id, n] = choice.split('=');
		copyFileSync(
			join(DRAFTS, `${character(id).id}-${Number(n)}.webp`),
			join(PORTRAITS, `${id}.webp`)
		);
		console.log(`portraits: ${id} uses draft ${n}`);
	}
} else {
	const file = existsSync('.env') ? parseEnv(readFileSync('.env', 'utf8')) : {};
	const key = process.env.CHAT_API_KEY || file.CHAT_API_KEY;
	const base = process.env.CHAT_BASE_URL || file.CHAT_BASE_URL || 'https://api.venice.ai/api/v1';
	if (!key) throw new Error('put your Venice key in .env as CHAT_API_KEY first');

	const post = async (path: string, body: object) => {
		const res = await fetch(`${base}${path}`, {
			method: 'POST',
			headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
			body: JSON.stringify(body),
			signal: AbortSignal.timeout(120_000)
		});
		if (!res.ok) throw new Error(`${path}: ${res.status} ${(await res.text()).slice(0, 300)}`);
		return res;
	};

	if (args[0] === 'moods') {
		const c = character(args[1]);
		const plain = portraitFile(c);
		if (!plain) throw new Error(`${c.id} has no portrait yet`);
		await Promise.all(
			LOOKS.filter((l) => !portraitFile(c, l)).map(async (look) => {
				const res = await post('/image/edit', moodRequest(c, look, readFileSync(plain)));
				if (res.headers.get('x-venice-is-blurred') === 'true') {
					return console.log(`portraits: ${c.id} ${look} was blurred by the host, skipped`);
				}
				const file = join(PORTRAITS, `${c.id}-${look}.webp`);
				writeFileSync(file, Buffer.from(await res.arrayBuffer()));
				console.log(`portraits: ${file}`);
			})
		);
	} else {
		const cast = args[0]
			? [character(args[0])]
			: characters.filter((c) => !existsSync(join(PORTRAITS, `${c.id}.webp`)));
		const drafts = Number(args[1] ?? 4);
		if (!Number.isInteger(drafts) || drafts < 1 || drafts > MAX_DRAFTS) {
			throw new Error(`drafts must be 1 to ${MAX_DRAFTS}`);
		}
		mkdirSync(DRAFTS, { recursive: true });

		for (const c of cast) {
			const made = readdirSync(DRAFTS).filter((f) => f.startsWith(`${c.id}-`));
			const last = Math.max(0, ...made.map((f) => parseInt(f.slice(c.id.length + 1), 10) || 0));
			for (let n = last + 1; n <= last + drafts; n++) {
				const res = await post('/image/generate', portraitRequest(c, n));
				if (res.headers.get('x-venice-is-blurred') === 'true') {
					console.log(`portraits: ${c.id} draft ${n} was blurred by the host, skipped`);
					continue;
				}
				const { images } = (await res.json()) as { images: string[] };
				writeFileSync(join(DRAFTS, `${c.id}-${n}.webp`), Buffer.from(images[0]!, 'base64'));
				console.log(`portraits: ${DRAFTS}/${c.id}-${n}.webp`);
			}
		}
	}
}

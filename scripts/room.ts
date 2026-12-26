// Makes a room with AI, from sessions/<id>.json and config/outlines/<id>.json:
//
//   npm run room -- voices                 a short sample of every voice
//   npm run room -- write audience         writes content/scripts/audience.md
//   npm run room -- write audience slow    writes only that part again
//   npm run room -- voice audience         turns the script into the room's audio
//   npm run room -- voice audience slow    only that part
//
// Read and edit the script between "write" and "voice". Both send every part through
// the chat's safety checks. Needs CHAT_API_KEY in .env (Venice) and ffmpeg (on Windows
// the one in WSL is used). Speech costs money: "voice" stops above --max (5 dollars),
// and lines that haven't changed are not bought again.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs, parseEnv } from 'node:util';
import { getCharacters } from '../src/lib/server/chat/characters';
import { apiModel } from '../src/lib/server/chat/model';
import { validateSessionFile } from '../src/lib/server/content/session-files';
import { captionsDir } from '../src/lib/server/play/words';
import { m4aLengthMs } from './lib/m4a';
import { mp3LengthMs } from './lib/mp3';
import {
	check,
	formatScript,
	joinArgs,
	parseScript,
	readOutline,
	requestKey,
	segments,
	speechRequest,
	timeWords,
	USD_PER_CHARACTER,
	VOICES,
	writePart
} from './lib/room';

const SPEECH = '.rooms';
const SCRIPTS = 'content/scripts';
const CLIPS = process.env.MEDIA_DIR ?? 'content/audio';
const LONGEST_MS = 180_000;
const SAMPLE =
	'Good evening. Close the door behind you. There is no hurry, and I have a story for you.';

const { values, positionals } = parseArgs({
	allowPositionals: true,
	options: { max: { type: 'string', default: '5' } }
});
const [command, id, ...only] = positionals;
const max = Number(values.max);
if (!(max > 0)) throw new Error('--max is an amount in dollars');

const file = existsSync('.env') ? parseEnv(readFileSync('.env', 'utf8')) : {};
const setting = (name: string, fallback = '') => process.env[name] || file[name] || fallback;
const apiKey = setting('CHAT_API_KEY');
const baseUrl = setting('CHAT_BASE_URL', 'https://api.venice.ai/api/v1').replace(/\/+$/, '');
if (!apiKey) throw new Error('put your Venice key in .env as CHAT_API_KEY first');
const model = (name: string) => apiModel({ baseUrl, apiKey, model: name });
const guard = model(setting('CHAT_GUARD_MODEL', 'qwen3-5-35b-a3b'));

type Request = ReturnType<typeof speechRequest>;
const speechFile = (r: Request) => `${SPEECH}/${requestKey(r)}.mp3`;

/** Buys one line of speech, unless it is here already. */
async function say(request: Request): Promise<string> {
	const path = speechFile(request);
	if (existsSync(path)) return path;
	const res = await fetch(`${baseUrl}/audio/speech`, {
		method: 'POST',
		headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
		body: JSON.stringify(request),
		signal: AbortSignal.timeout(180_000)
	});
	if (!res.ok) throw new Error(`speech: ${res.status} ${(await res.text()).slice(0, 300)}`);
	const audio = Buffer.from(await res.arrayBuffer());
	if (!audio.length) throw new Error('speech: the host sent an empty file');
	mkdirSync(SPEECH, { recursive: true });
	writeFileSync(`${path}.part`, audio);
	renameSync(`${path}.part`, path);
	return path;
}

const cost = (requests: Request[]) =>
	requests
		.filter((r) => !existsSync(speechFile(r)))
		.reduce((sum, r) => sum + r.input.length * USD_PER_CHARACTER, 0);

function affordable(requests: Request[]) {
	const usd = cost(requests);
	console.log(`room: about $${usd.toFixed(2)} of new speech`);
	if (usd > max) throw new Error(`that is over $${max}; raise it with --max`);
}

function ffmpeg(args: string[]) {
	const own = spawnSync('ffmpeg', args, { encoding: 'utf8' });
	const run =
		own.error && process.platform === 'win32'
			? spawnSync('wsl', ['-d', 'Ubuntu', '--exec', 'ffmpeg', ...args], { encoding: 'utf8' })
			: own;
	if (run.status !== 0) {
		throw new Error(`ffmpeg failed: ${run.error?.message ?? run.stderr.slice(-500)}`);
	}
}

function room(name: string | undefined) {
	if (!name || !/^[a-z0-9][a-z0-9_-]*$/.test(name)) throw new Error('which room? e.g. audience');
	const { session, issues } = validateSessionFile(join('sessions', `${name}.json`));
	if (!session || issues.length) throw new Error(issues.map((i) => i.message).join('; '));
	const outline = readOutline(
		JSON.parse(readFileSync(join('config/outlines', `${name}.json`), 'utf8')),
		session
	);
	const character = getCharacters().characters.find((c) => c.id === outline.character);
	if (!character) throw new Error(`no character "${outline.character}"`);
	const path = join(SCRIPTS, `${name}.md`);
	const script = parseScript(existsSync(path) ? readFileSync(path, 'utf8') : '');
	const unknown = [...script.keys(), ...only].filter((k) => !outline.parts[k]);
	if (unknown.length) throw new Error(`the room has no part called ${unknown.join(', ')}`);
	return { session, outline, character, path, script };
}

if (command === 'voices') {
	const requests = VOICES.map((v) => speechRequest(SAMPLE, v, 'Low, slow and warm.'));
	affordable(requests);
	for (const r of requests) {
		const path = `${SPEECH}/voice-${r.voice}.mp3`;
		writeFileSync(path, readFileSync(await say(r)));
		console.log(`room: ${path}`);
	}
} else if (command === 'write') {
	const { session, outline, character, path, script } = room(id);
	const writer = model(setting('CHAT_MODEL', 'deepseek-v4-1-flash-uncensored'));
	// Without names, only what is missing: a script someone has edited is never replaced.
	const parts = session.nodes
		.map((n) => n.id)
		.filter((p) => (only.length ? only.includes(p) : !script.get(p)));
	mkdirSync(SCRIPTS, { recursive: true });
	for (const part of parts) {
		const models = { writer, guard };
		const { text, notes } = await writePart(models, session, outline, character, part, script);
		script.set(part, text);
		writeFileSync(path, formatScript(session, script));
		console.log([`room: wrote "${part}"`, ...notes].join('\n      still: '));
	}
	console.log(`room: read ${path}, change what you like, then: npm run room -- voice ${id}`);
} else if (command === 'voice') {
	const { session, outline, script } = room(id);
	const chosen = session.nodes.filter((n) => !only.length || only.includes(n.id));
	const parts = chosen.map((node) => {
		const text = script.get(node.id);
		if (!text) throw new Error(`the script has no "${node.id}" yet: npm run room -- write ${id}`);
		const part = outline.parts[node.id]!;
		const pieces = segments(text).map((s) =>
			'say' in s ? speechRequest(s.say, outline.voice, part.delivery ?? outline.delivery) : s
		);
		return { node, part, text, pieces };
	});
	affordable(parts.flatMap((p) => p.pieces.filter((x) => 'input' in x)));
	// Again, because people edit scripts. Everything is checked before anything is bought.
	for (const { node, part, text } of parts) await check(guard, node.id, part.about, text);
	mkdirSync(CLIPS, { recursive: true });
	mkdirSync(captionsDir(CLIPS), { recursive: true });
	for (const { node, part, pieces } of parts) {
		const ready: Parameters<typeof joinArgs>[0] = [];
		const timed: Parameters<typeof timeWords>[0] = [];
		for (const p of pieces) {
			const file = 'input' in p && (await say(p));
			ready.push(file ? { file } : (p as { pause: number }));
			timed.push('input' in p ? { say: p.input, ms: mp3LengthMs(readFileSync(speechFile(p))) } : p);
		}
		const temp = `${SPEECH}/${node.clipId}`;
		ffmpeg(joinArgs(ready, part.quiet, temp));
		for (const type of ['opus', 'm4a']) {
			writeFileSync(join(CLIPS, `${node.clipId}.${type}`), readFileSync(`${temp}.${type}`));
		}
		const ms = m4aLengthMs(readFileSync(`${temp}.m4a`));
		const words = JSON.stringify(timeWords(timed, ms, part.quiet));
		writeFileSync(join(captionsDir(CLIPS), `${node.clipId}.json`), words);
		const long = ms > LONGEST_MS ? ' (over three minutes: split this part)' : '';
		console.log(`room: ${node.clipId} ${Math.round(ms / 1000)} s${long}`);
	}
	await import('./clip-lengths');
} else {
	throw new Error('use: voices | write <room> [part...] | voice <room>');
}

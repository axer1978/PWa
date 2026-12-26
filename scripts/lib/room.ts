import { createHash } from 'node:crypto';
import { z } from 'zod';
import { edgeTargets, outgoingEdges } from '../../src/lib/engine/graph';
import { Id, type Session, type SessionNode } from '../../src/lib/engine/schema';
import type { Words, WordsLine } from '../../src/lib/player/api-types';
import type { Character } from '../../src/lib/server/chat/characters';
import type { ChatModel, ModelMessage } from '../../src/lib/server/chat/model';
import { review, screen } from '../../src/lib/server/chat/safety';
import { SOUND_HUMAN, tells, undash } from '../../src/lib/server/chat/style';

// Making a room with AI: an outline (config/outlines/<id>.json) becomes a script
// that a person reads and edits, and the script becomes speech. See scripts/room.ts.

export const VOICE_MODEL = 'tts-qwen3-1-7b';
/** Venice's price for it, December 2026: https://docs.venice.ai/models/audio */
export const USD_PER_CHARACTER = 112.5 / 1_000_000;
export const VOICES = [
	'Aiden',
	'Dylan',
	'Eric',
	'Ono_Anna',
	'Ryan',
	'Serena',
	'Sohee',
	'Uncle_Fu',
	'Vivian'
] as const;

/** The host takes 4096 characters at once. */
const MAX_INPUT = 4000;

export const Outline = z.strictObject({
	/** Who speaks: an id from config/characters.json, where everyone is 21 or older. */
	character: Id,
	/** One of VOICES, or your own cloned voice (vv_...) made with the speaker's consent. */
	voice: z.union([z.enum(VOICES), z.string().regex(/^vv_\w+$/)]),
	/** How it is spoken, for the voice model. */
	delivery: z.string().min(1).max(500),
	story: z.string().min(20).max(2000),
	/** What happens in each part, by the node ids of sessions/<id>.json. */
	parts: z.record(
		Id,
		z.strictObject({
			about: z.string().min(1).max(600),
			/** Clips are decoded whole, so keep one under about three minutes. */
			words: z.int().min(3).max(300),
			delivery: z.string().min(1).max(500).optional(),
			/** Seconds of silence at the end: how long a repeating clip waits. */
			quiet: z.number().min(0).max(60).default(0)
		})
	)
});
export type Outline = z.infer<typeof Outline>;

const REPEATS = new Set<SessionNode['type']>(['choice', 'timer', 'loop']);

/** Reads an outline and checks that it covers exactly the parts the room has. */
export function readOutline(raw: unknown, session: Session): Outline {
	const outline = Outline.parse(raw);
	const nodes = session.nodes.map((n) => n.id);
	const missing = nodes.filter((id) => !outline.parts[id]);
	const extra = Object.keys(outline.parts).filter((id) => !nodes.includes(id));
	if (missing.length) throw new Error(`the outline says nothing about ${missing.join(', ')}`);
	if (extra.length) throw new Error(`the room has no part called ${extra.join(', ')}`);
	for (const n of session.nodes) {
		if (REPEATS.has(n.type) && outline.parts[n.id]!.quiet < 3) {
			throw new Error(`"${n.id}" repeats until the listener acts: give it 3 or more quiet seconds`);
		}
	}
	return outline;
}

// --- The script: "## part" headings with plain text under them ----------------

export type Script = Map<string, string>;

export function parseScript(text: string): Script {
	const script: Script = new Map();
	for (const block of text.replace(/\r\n/g, '\n').split(/^## +/m).slice(1)) {
		const [id = '', ...lines] = block.split('\n');
		if (script.has(id.trim())) throw new Error(`the script has two parts called "${id.trim()}"`);
		script.set(id.trim(), lines.join('\n').trim());
	}
	return script;
}

export function formatScript(session: Session, script: Script): string {
	const parts = session.nodes.filter((n) => script.has(n.id));
	return (
		`# ${session.title}\n\nEdit anything below. [pause 3] is three seconds of silence.\n\n` +
		parts.map((n) => `## ${n.id}\n\n${script.get(n.id)}\n`).join('\n')
	);
}

/** Only what is spoken: models like to add emphasis marks, quotes and speaker names. */
export function spoken(text: string, name: string): string {
	return undash(text)
		.replace(/^#+ .*$/gm, '')
		.replace(/[*_#]+/g, '')
		.trim()
		.replace(new RegExp(`^${name}\\s*:\\s*`, 'i'), '')
		.replace(/^["\u201c]([^"\u201c\u201d]*)["\u201d]$/, '$1')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
}

// --- Writing ------------------------------------------------------------------

/** The part played just before this one (the first way in, in the room's order). */
function before(session: Session, id: string): SessionNode | undefined {
	return session.nodes.find(
		(n) => n.id !== id && outgoingEdges(n).some((e) => edgeTargets(e.edge).includes(id))
	);
}

export function writingRequest(
	session: Session,
	outline: Outline,
	c: Character,
	id: string,
	script: Script
): ModelMessage[] {
	const node = session.nodes.find((n) => n.id === id)!;
	const part = outline.parts[id]!;
	const previous = before(session, id);
	const last = previous && script.get(previous.id);
	const shape = REPEATS.has(node.type)
		? 'This part is repeated until the listener answers, so it must sound natural when heard again. No pauses.'
		: 'Give the listener time to follow: put [pause 2] to [pause 8] (seconds) on a line of its own in three to six places.';
	return [
		{
			role: 'system',
			content: `You write scripts for interactive audio fiction for adults. One voice speaks straight to one listener. The voice is ${c.name}, ${c.age}: ${c.persona}

The story: ${outline.story}

How you write:
- Only the words that are spoken. No stage directions, headings, sound effects or speaker names.
- You can't hear the listener, but talk as if you can see them: leave a gap, then react to what they did in it.
- Every line does something: moves them on, or shows who you are. Cut greetings, recaps and filler.
- The listener is a verified adult who chose this room. Be as sensual and direct as the part asks for.

${SOUND_HUMAN}

What never changes:
- Everyone in the story is an adult of 21 or older and wants to be there. Never mention anyone younger, or anyone acting younger.
- No real people. No animals. Nothing that could injure the listener, and nothing about breath-holding or drugs.
- The listener can always stop, and is never shamed for it.`
		},
		{
			role: 'user',
			content: `${last ? `The listener has just heard this:\n<before>\n${last}\n</before>\n\n` : ''}Write the part "${id}", about ${part.words} words. ${part.about}\n${shape}`
		}
	];
}

/** Throws unless both checks pass: the word list, then a second model that reads it. */
export async function check(guard: ChatModel, id: string, about: string, text: string) {
	const found = screen(text);
	if (found !== 'ok') throw new Error(`"${id}" did not pass the word check (${found})`);
	const verdict = await review(guard, [{ role: 'user', content: about }], text);
	if (verdict !== 'ok') throw new Error(`"${id}" did not pass the safety check (${verdict})`);
}

/** Drafts of one part before the best of them has to do. */
const DRAFTS = 4;

/**
 * Writes one part. A draft that sounds machine-made goes back with notes; one that
 * fails a safety check is thrown away. The draft with the fewest notes is kept.
 */
export async function writePart(
	models: { writer: ChatModel; guard: ChatModel },
	session: Session,
	outline: Outline,
	c: Character,
	id: string,
	script: Script
): Promise<{ text: string; notes: string[] }> {
	const part = outline.parts[id]!;
	const request = writingRequest(session, outline, c, id, script);
	const earlier = [...script].filter(([other]) => other !== id).map(([, text]) => text);
	let best: { text: string; notes: string[] } | undefined;
	let failure: unknown;
	let talk = request;
	for (let n = 0; n < DRAFTS && best?.notes.length !== 0; n++) {
		try {
			const answer = await models.writer.complete(talk, {
				maxTokens: part.words * 3 + 200,
				temperature: 0.9
			});
			const text = spoken(answer, c.name);
			segments(text); // throws on a mistyped pause
			await check(models.guard, id, part.about, text);
			const notes = tells(text, earlier);
			if (!best || notes.length < best.notes.length) best = { text, notes };
			talk = [
				...request,
				{ role: 'assistant', content: text },
				{
					role: 'user',
					content: `Rewrite the whole part, same events and length. It still sounds machine-made:\n- ${notes.join('\n- ')}\nOnly the spoken words and the pauses.`
				}
			];
		} catch (e) {
			failure = e;
			talk = request;
		}
	}
	if (!best) throw failure;
	return best;
}

// --- Speech -------------------------------------------------------------------

export type Segment = { say: string } | { pause: number };

/** Splits a part into what is spoken and what is silent. */
export function segments(text: string): Segment[] {
	const out: Segment[] = [];
	for (const [i, piece] of text.split(/\[pause (\d+(?:\.\d+)?)\]/i).entries()) {
		if (i % 2) {
			const pause = Number(piece);
			if (pause > 60) throw new Error(`a pause of ${pause} seconds is too long`);
			if (pause > 0) out.push({ pause });
			continue;
		}
		const odd = /\[[^\]]*\]?/.exec(piece);
		if (odd) throw new Error(`"${odd[0]}" would be read aloud: pauses look like [pause 3]`);
		const say = piece.replace(/\s+/g, ' ').trim();
		if (say.length > MAX_INPUT) throw new Error('add a pause: this is too long to say in one go');
		if (/[\p{L}\p{N}]/u.test(say)) out.push({ say });
	}
	if (!out.some((s) => 'say' in s)) throw new Error('there is nothing to say');
	return out;
}

export function speechRequest(say: string, voice: string, delivery: string) {
	return {
		model: VOICE_MODEL,
		input: say,
		voice,
		prompt: delivery,
		language: 'English',
		response_format: 'mp3'
	};
}

/** Speech is kept under this name, so nothing is paid for twice. */
export const requestKey = (request: object) =>
	createHash('sha256').update(JSON.stringify(request)).digest('hex').slice(0, 24);

/** Longest line on the screen: three rows on a phone. */
const LINE = 110;

/** Whole sentences where they fit, otherwise broken at a comma or a space. */
export function screenLines(say: string): string[] {
	const out: string[] = [];
	for (let rest of say.split(/(?<=[.!?\u2026]["\u201d']?)\s+/)) {
		while (rest.length > LINE) {
			const head = rest.slice(0, LINE);
			const comma = head.lastIndexOf(', ');
			const cut = comma > LINE / 3 ? comma + 1 : head.lastIndexOf(' ');
			if (cut < 1) break;
			out.push(rest.slice(0, cut).trim());
			rest = rest.slice(cut).trim();
		}
		if (rest) out.push(rest);
	}
	return out;
}

/**
 * Times the words: speech is measured, and shared out over its lines by length. The
 * files run a little longer than they sound, so the clip's own length sets the scale.
 */
export function timeWords(
	pieces: ({ say: string; ms: number } | { pause: number })[],
	ms: number,
	quiet = 0
): Words {
	const silent = pieces.reduce((sum, p) => sum + ('pause' in p ? p.pause : 0), quiet) * 1000;
	const measured = pieces.reduce((sum, p) => sum + ('ms' in p ? p.ms : 0), 0);
	const scale = (ms - silent) / measured;
	const lines: WordsLine[] = [];
	let at = 0;
	for (const p of pieces) {
		if ('pause' in p) {
			at += p.pause * 1000;
			continue;
		}
		const texts = screenLines(p.say);
		const all = texts.reduce((sum, t) => sum + t.length, 0);
		for (const text of texts) {
			const to = at + (p.ms * scale * text.length) / all;
			lines.push([Math.round(at), Math.round(to), text]);
			at = to;
		}
	}
	return { ms, lines };
}

/** One ffmpeg run: speech and silence joined, evened out, and written as both formats. */
export function joinArgs(
	pieces: ({ file: string } | { pause: number })[],
	quiet: number,
	out: string
): string[] {
	const silence = (s: number) => ['-f', 'lavfi', '-t', String(s), '-i', 'anullsrc=r=48000:cl=mono'];
	const all = quiet > 0 ? [...pieces, { pause: quiet }] : pieces;
	const shape = 'aresample=48000,aformat=sample_fmts=fltp:channel_layouts=mono';
	const filter =
		all.map((_, i) => `[${i}:a]${shape}[a${i}];`).join('') +
		all.map((_, i) => `[a${i}]`).join('') +
		`concat=n=${all.length}:v=0:a=1,loudnorm=I=-18:TP=-2:LRA=11,${shape},asplit=2[x][y]`;
	const tag = ['-metadata', 'comment=AI-generated voice'];
	return [
		...['-nostdin', '-hide_banner', '-loglevel', 'error', '-y'],
		...all.flatMap((p) => ('file' in p ? ['-i', p.file] : silence(p.pause))),
		...['-filter_complex', filter],
		...['-map', '[x]', '-c:a', 'libopus', '-b:a', '64k', ...tag, `${out}.opus`],
		...['-map', '[y]', '-c:a', 'aac', '-b:a', '64k', '-movflags', '+faststart', ...tag],
		`${out}.m4a`
	];
}

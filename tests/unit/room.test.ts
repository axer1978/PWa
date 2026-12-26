import { mp3LengthMs } from '../../scripts/lib/mp3';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
	formatScript,
	joinArgs,
	parseScript,
	readOutline,
	requestKey,
	screenLines,
	segments,
	speechRequest,
	spoken,
	writePart,
	writingRequest,
	timeWords
} from '../../scripts/lib/room';
import { Session } from '../../src/lib/engine/schema';
import { getCharacters } from '../../src/lib/server/chat/characters';
import { tells, undash } from '../../src/lib/server/chat/style';

const json = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const session = Session.parse(json('sessions/audience.json'));
const raw = json('config/outlines/audience.json');
const outline = readOutline(raw, session);
const isolde = getCharacters().characters.find((c) => c.id === 'isolde')!;

describe('outlines', () => {
	it('cover exactly the parts of the room, and give repeating clips some quiet', () => {
		const { rise, ...parts } = raw.parts;
		expect(() => readOutline({ ...raw, parts }, session)).toThrow(/nothing about rise/);
		expect(() => readOutline({ ...raw, parts: { ...raw.parts, x: rise } }, session)).toThrow(
			/no part called x/
		);
		const hold = { ...raw.parts.hold, quiet: 0 };
		expect(() => readOutline({ ...raw, parts: { ...raw.parts, hold } }, session)).toThrow(
			/"hold" repeats/
		);
	});
});

describe('scripts', () => {
	it('survive being written and read back, in the order of the room', () => {
		const script = new Map([
			['slow', 'Second.\n\n[pause 3]\n\nThird.'],
			['intro', 'First.']
		]);
		const text = formatScript(session, script);
		expect(text.indexOf('## intro')).toBeLessThan(text.indexOf('## slow'));
		expect(parseScript(text.replace(/\n/g, '\r\n'))).toEqual(script);
		expect(() => parseScript('## a\nx\n## a\ny')).toThrow(/two parts/);
	});

	it('keep only what is spoken', () => {
		expect(spoken('## intro\n**Isolde:** Come *closer*.', 'Isolde')).toBe('Come closer.');
		expect(spoken('"Come closer."', 'Isolde')).toBe('Come closer.');
		expect(spoken('"Closer," she said. "Now."', 'Isolde')).toBe('"Closer," she said. "Now."');
	});

	it('are written knowing what was heard just before', () => {
		const heard = new Map([['pace', 'Well? Choose.']]);
		const [system, user] = writingRequest(session, outline, isolde, 'fast', heard);
		expect(system!.content).toContain('adult of 21 or older');
		expect(user!.content).toContain('Well? Choose.');
		expect(writingRequest(session, outline, isolde, 'hold', heard)[1]!.content).toContain(
			'repeated until'
		);
	});
});

describe('writing', () => {
	const run = (answers: string[], verdict = 'ok') => {
		const writer = { complete: vi.fn(async () => answers.shift()!) };
		const guard = { complete: vi.fn(async () => verdict) };
		const text = writePart({ writer, guard }, session, outline, isolde, 'intro', new Map());
		return { text, writer, guard };
	};

	it('tries again after a line that fails a check, and gives up in the end', async () => {
		const second = run(['I am 16 years old.', 'Come in.']);
		expect(await second.text).toEqual({ text: 'Come in.', notes: [] });
		// The word check failed first, so the second model only read the good one.
		expect(second.guard.complete).toHaveBeenCalledTimes(1);

		const never = run(Array(4).fill('Come in.'), 'other');
		await expect(never.text).rejects.toThrow(/safety check \(other\)/);
		expect(never.writer.complete).toHaveBeenCalledTimes(4);
	});

	it('sends machine-made lines back with notes, and keeps the best draft', async () => {
		const bad = "It's not a game. It's a promise. Shivers down your spine.";
		const fixed = run([bad, 'Sit. The left arm wobbles, sorry.']);
		expect((await fixed.text).notes).toEqual([]);
		const second = fixed.writer.complete.mock.calls[1] as unknown as [{ content: string }[]];
		expect(second[0].at(-1)!.content).toMatch(/Shivers down[\s\S]*/);

		const half = 'Shivers down your spine.';
		const stuck = await run([bad, half, bad, bad]).text;
		expect(stuck.text).toBe(half);
		expect(stuck.notes).toHaveLength(1);
	});
});

describe('what gives a machine away', () => {
	const noted = (text: string, earlier?: string[]) => tells(text, earlier).join(' ');
	it('is noticed', () => {
		expect(noted('Come here \u2014 now.')).toMatch(/dashes/);
		expect(noted('Not just a queen, but a judge.')).toMatch(/Not this but that/);
		expect(noted('That is either very clever or very evasive.')).toMatch(/Not this but that/);
		expect(noted("So you're saying yes?")).toMatch(/React/);
		expect(noted('Silk, smoke, and stone. Warm, slow, and mine.')).toMatch(/three/);
		expect(noted('You sit. You wait. You sit up. You sit still. You sit back.')).toMatch(
			/start with/
		);
		expect(noted(Array(9).fill('Come over here to me now.').join(' '))).toMatch(/rhythm/);
		expect(
			noted('Put the candle on the floor, there.', ['Put the candle on the floor. Good.'])
		).toMatch(/earlier/);
	});
	it('leaves ordinary speech alone', () => {
		expect(
			tells(
				"You're late. No, don't apologise, I like you better out of breath. Shut the door.\n\n[pause 3]\n\nThere's a draught in here the masons never found, so come closer to the fire. Closer. That's my foot."
			)
		).toEqual([]);
	});
	it('dashes become commas, hyphens stay', () => {
		expect(undash('Well \u2014 a half-open door - come in \u2014.')).toBe(
			'Well, a half-open door, come in.'
		);
	});
});

describe('speech', () => {
	it('separates words from silence and refuses anything else in brackets', () => {
		expect(segments('Come in.\n\n[pause 2.5]\nSit\ndown. [Pause 4] ...')).toEqual([
			{ say: 'Come in.' },
			{ pause: 2.5 },
			{ say: 'Sit down.' },
			{ pause: 4 }
		]);
		expect(() => segments('[whispers] Come in.')).toThrow(/read aloud/);
		expect(() => segments('Come in. [pause')).toThrow(/read aloud/);
		expect(() => segments('Come in. [pause 90]')).toThrow(/too long/);
		expect(() => segments('[pause 3]')).toThrow(/nothing to say/);
	});

	it('is bought again only when the words, voice or delivery change', () => {
		const key = (...a: Parameters<typeof speechRequest>) => requestKey(speechRequest(...a));
		expect(key('Hi.', 'Serena', 'Low.')).toBe(key('Hi.', 'Serena', 'Low.'));
		expect(
			new Set([
				key('Hi.', 'Serena', 'Low.'),
				key('Hi!', 'Serena', 'Low.'),
				key('Hi.', 'Vivian', 'Low.'),
				key('Hi.', 'Serena', 'Slow.')
			]).size
		).toBe(4);
	});

	it('joins the pieces and the quiet at the end into both formats', () => {
		const args = joinArgs([{ file: 'a.mp3' }, { pause: 2 }, { file: 'b.mp3' }], 8, 'out/x');
		expect(args.filter((a) => a === '-i')).toHaveLength(4);
		expect(args.join(' ')).toContain('concat=n=4');
		expect(args).toEqual(expect.arrayContaining(['out/x.opus', 'out/x.m4a']));
	});
});

describe('the words on the screen', () => {
	it('breaks speech into lines that fit, without losing a word', () => {
		const say = `Come in. ${'Sit where I can see you, and take your time with it. '.repeat(2)}${'word '.repeat(60)}end.`;
		const lines = screenLines(say);
		expect(lines[0]).toBe('Come in.');
		expect(lines.every((l) => l.length <= 110)).toBe(true);
		expect(lines.join(' ')).toBe(say);
	});

	it('times lines inside the speech, to the length of the clip, and leaves pauses empty', () => {
		const pieces = [{ say: 'One. Four.', ms: 910 }, { pause: 2 }, { say: 'Two.', ms: 490 }];
		const { ms, lines } = timeWords(pieces, 7260, 4); // 1400 ms of files, 1260 ms of sound
		expect(ms).toBe(7260);
		expect(lines).toEqual([
			[0, 364, 'One.'],
			[364, 819, 'Four.'],
			[2819, 3260, 'Two.']
		]);
	});

	it('measures an MP3 by its frames, past the tag', () => {
		// MPEG 2, layer III, 64 kbit/s, 24 kHz: 192 bytes and 24 ms a frame.
		const frame = Buffer.alloc(192);
		frame.set([0xff, 0xf3, 0x84, 0xc0]);
		const tag = Buffer.from([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 2, 0xff, 0xff]);
		expect(mp3LengthMs(Buffer.concat([tag, ...Array(50).fill(frame)]))).toBeCloseTo(1200);
		expect(() => mp3LengthMs(Buffer.from('not sound'))).toThrow('not an MP3');
	});
});

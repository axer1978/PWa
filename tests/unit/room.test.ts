import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
	formatScript,
	joinArgs,
	parseScript,
	readOutline,
	requestKey,
	segments,
	speechRequest,
	spoken,
	writePart,
	writingRequest
} from '../../scripts/lib/room';
import { Session } from '../../src/lib/engine/schema';
import { getCharacters } from '../../src/lib/server/chat/characters';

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
		expect(await second.text).toBe('Come in.');
		// The word check failed first, so the second model only read the good one.
		expect(second.guard.complete).toHaveBeenCalledTimes(1);

		const never = run(['Come in.', 'Come in.', 'Come in.'], 'other');
		await expect(never.text).rejects.toThrow(/safety check \(other\)/);
		expect(never.writer.complete).toHaveBeenCalledTimes(3);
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

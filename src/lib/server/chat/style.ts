// What keeps a character from sounding like a machine. The rules go to the models;
// `tells` finds what they do anyway, so a script can be sent back (scripts/lib/room.ts).
// From people who write for the voice: "react, don't repeat", one breath per line, and
// speech that is tidier than real talk but never written-sounding.

export const SOUND_HUMAN = `Sound like a person talking, not like writing:
- React, don't repeat. Never say their answer back to them or open with "So you're saying". Let your reaction show what they said.
- One thought per sentence, short enough for one breath. Mix lengths: a long one, then two words.
- Contractions, always. Fragments are fine. Now and then change your mind halfway, or let a thought go.
- One odd, exact detail from the place or the moment beats three pretty ones. No lists of three.
- Say the thing itself. No "not this, but that", no clever pairs ("either very brave or very foolish"), no sayings, no line that sums up what you just said.
- Plain words you would use out loud. No dashes. No stock romance: no shivers down spines, racing hearts, velvet voices, or worlds falling away.
- Have a mood of your own. You can be bored, amused, distracted, impressed. Don't praise everything.`;

const STOCK =
	/\b(shivers? (?:down|up)|heart (?:racing|pounding|skips?)|(?:racing|pounding) heart|every (?:fiber|fibre|inch) of|barely above a whisper|world (?:falls?|fades?|melts?) away|velvet(?:y)? voice|intoxicating|electric(?:ity)?|tapestry|testament|symphony|delve|ministrations|dance of|time (?:stops|stands still)|a mix of|unspoken|palpable|tantali[sz]ing)\b/gi;

const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];

/** Runs of `n` words, each once. */
function runs(text: string, n: number): Set<string> {
	const w = words(text.replace(/\[[^\]]*\]/g, ' . '));
	return new Set(
		w.slice(0, Math.max(0, w.length - n + 1)).map((_, i) => w.slice(i, i + n).join(' '))
	);
}

/** What gives a passage away as machine-made, as notes for whoever rewrites it. */
export function tells(raw: string, earlier: readonly string[] = []): string[] {
	const text = raw.replace(/[\u2018\u2019]/g, "'");
	const spoken = text.replace(/\[[^\]]*\]/g, '\n');
	const sentences = spoken
		.split(/(?<=[.!?\u2026])\s+|\n+/)
		.map((s) => s.trim())
		.filter((s) => words(s).length > 0);
	const notes: string[] = [];
	const quote = (found: Iterable<string>) => [...new Set(found)].slice(0, 4).join('", "');

	if (/[\u2013\u2014]|\s--?\s/.test(spoken))
		notes.push('There are dashes. Use full stops or commas.');
	const stock = spoken.match(STOCK);
	if (stock) notes.push(`Stock phrases: "${quote(stock)}". Say something only this speaker would.`);
	const flips = [
		...spoken.matchAll(/\bnot (?:just|only|merely|simply|because)\b[^.?!\n]*\bbut\b[^.?!\n]*/gi),
		...spoken.matchAll(
			/\b(?:it|this|that)(?:'s| is)(?: not|n't)\b[^.?!\n]{1,60}[.,;] ?(?:it|this|that)(?:'s| is)\b/gi
		),
		...spoken.matchAll(/\beither (?:very|so|too|quite)\b[^.?!\n]*\bor\b[^.?!\n]*/gi)
	].map((m) => m[0]);
	if (flips.length) notes.push(`"Not this but that" lines: "${quote(flips)}". Just say the thing.`);
	const parrots = spoken.match(/\b(?:so you(?:'re| are) (?:saying|telling)|what do you mean)\b/gi);
	if (parrots) notes.push(`You repeat their answer ("${quote(parrots)}"). React to it instead.`);
	const triads = [...spoken.matchAll(/\b[\w']+(?: [\w']+)?, [\w']+(?: [\w']+)?,? and [\w']+/gi)];
	if (triads.length > 1) {
		notes.push(`Lists of three: "${quote(triads.map((m) => m[0]))}". Keep the best one.`);
	}

	const openers = new Map<string, number>();
	for (const s of sentences) {
		const open = words(s).slice(0, 2).join(' ');
		openers.set(open, (openers.get(open) ?? 0) + 1);
	}
	const often = [...openers].filter(([o, n]) => n > 3 && o.includes(' ')).map(([o]) => o);
	if (often.length) notes.push(`Too many sentences start with "${quote(often)}".`);

	const lengths = sentences.map((s) => words(s).length);
	if (lengths.length >= 8) {
		const mean = lengths.reduce((a, b) => a + b, 0) / lengths.length;
		const spread = Math.sqrt(lengths.reduce((a, b) => a + (b - mean) ** 2, 0) / lengths.length);
		if (spread < 2.2) notes.push('Every sentence is about as long as the last. Break the rhythm.');
	}

	const here = runs(text, 5);
	const again = earlier.flatMap((e) => [...runs(e, 5)].filter((r) => here.has(r)));
	if (again.length) notes.push(`Already said earlier: "${quote(again)}". Find new words.`);
	return notes;
}

/** Dashes read as written, not spoken; everything else is left to the writer. */
export const undash = (text: string) =>
	text.replace(/\s*\u2014\s*|\s+[\u2013-]{1,2}\s+/g, ', ').replace(/,\s*([,.!?])/g, '$1');

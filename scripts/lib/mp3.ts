// How long an MP3 is, by adding up its frames. Enough for the speech host's files.

const BITRATES = {
	1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
	2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]
} as const;
const RATES = [44_100, 48_000, 32_000] as const;

export function mp3LengthMs(data: Uint8Array): number {
	let at = 0;
	// An ID3v2 tag comes first; its size is written seven bits to a byte.
	if (data[0] === 0x49 && data[1] === 0x44 && data[2] === 0x33) {
		at = 10 + ((data[6]! << 21) | (data[7]! << 14) | (data[8]! << 7) | data[9]!);
	}
	let ms = 0;
	while (at + 4 <= data.length) {
		const [a, b, c] = [data[at]!, data[at + 1]!, data[at + 2]!];
		const version = (b >> 3) & 3; // 3: MPEG 1, 2: MPEG 2, 0: MPEG 2.5
		const bitrate = BITRATES[version === 3 ? 1 : 2][c >> 4];
		const base = RATES[(c >> 2) & 3];
		if (a !== 0xff || b >> 5 !== 7 || version === 1 || ((b >> 1) & 3) !== 1 || !bitrate || !base) {
			at++; // Not a layer III frame: look for the next one.
			continue;
		}
		const rate = base / (version === 3 ? 1 : version === 2 ? 2 : 4);
		const samples = version === 3 ? 1152 : 576;
		ms += (samples / rate) * 1000;
		at += Math.floor((samples / 8) * ((bitrate * 1000) / rate)) + ((c >> 1) & 1);
	}
	if (!ms) throw new Error('not an MP3 file');
	return ms;
}

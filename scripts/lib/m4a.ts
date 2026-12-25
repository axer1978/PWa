/** The length in the file's movie header (moov/mvhd), in milliseconds. */
export function m4aLengthMs(file: Buffer): number {
	const find = (type: string, from: number, to: number): [number, number] => {
		for (let at = from; at + 8 <= to;) {
			const size = file.readUInt32BE(at);
			if (size < 8) break;
			if (file.toString('latin1', at + 4, at + 8) === type) return [at + 8, at + size];
			at += size;
		}
		throw new Error(`no ${type} box: not an .m4a file?`);
	};
	const [at] = find('mvhd', ...find('moov', 0, file.length));
	const wide = file[at] === 1; // version 1 has 64-bit times
	const scale = file.readUInt32BE(at + (wide ? 20 : 12));
	const units = wide ? Number(file.readBigUInt64BE(at + 24)) : file.readUInt32BE(at + 16);
	return Math.round((units / scale) * 1000);
}

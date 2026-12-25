// Writes config/clip-lengths.json: how long every clip is, in milliseconds. Group
// rooms run on the server's clock, so the server has to know. Reads the .m4a files.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadCatalog } from '../src/lib/server/content/catalog';
import { m4aLengthMs } from './lib/m4a';

const dir = process.env.MEDIA_DIR ?? 'content/audio';
const clips = [...new Set(loadCatalog('sessions').entries.flatMap((e) => e.clipIds))].sort();
const lengths = Object.fromEntries(
	clips.map((id) => [id, m4aLengthMs(readFileSync(join(dir, `${id}.m4a`)))])
);
writeFileSync('config/clip-lengths.json', JSON.stringify(lengths, null, '\t') + '\n');
console.log(`clip-lengths: ${clips.length} clip(s)`);

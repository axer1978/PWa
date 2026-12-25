import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { Id } from '../../engine/schema';
import type { ShowInfo } from '../../group';
import type { Catalog, CatalogEntry } from '../content/catalog';

const Config = z.strictObject({
	$comment: z.string().optional(),
	everyMinutes: z.int().min(1).max(1440),
	voteSeconds: z.int().min(5).max(120),
	sessions: z.array(Id).min(1)
});

export interface GroupConfig {
	everyMs: number;
	voteMs: number;
	entries: CatalogEntry[];
	lengths: Record<string, number>;
}

/** Throws if a session or the length of one of its clips is missing. */
export function buildGroup(raw: unknown, lengths: unknown, catalog: Catalog): GroupConfig {
	const config = Config.parse(raw);
	const ms = z.record(Id, z.number().positive()).parse(lengths);
	const entries = config.sessions.map((id) => {
		const entry = catalog.byId.get(id);
		if (!entry) throw new Error(`config/group.json: "${id}" is not a session`);
		const missing = entry.clipIds.filter((c) => !ms[c]);
		if (missing.length) {
			throw new Error(`no length for ${missing.join(', ')}: run \`npm run group:lengths\``);
		}
		return entry;
	});
	return {
		everyMs: config.everyMinutes * 60_000,
		voteMs: config.voteSeconds * 1000,
		entries,
		lengths: ms
	};
}

const read = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));

let cached: GroupConfig | undefined;
export function getGroup(catalog: Catalog): GroupConfig {
	cached ??= buildGroup(
		read(process.env.GROUP_CONFIG ?? 'config/group.json'),
		read('config/clip-lengths.json'),
		catalog
	);
	return cached;
}

/** The show on at `now` (`ahead` = 0), or one of the next ones. */
export function showAt(group: GroupConfig, now: number, ahead = 0) {
	const slot = Math.floor(now / group.everyMs) + ahead;
	const entry = group.entries[slot % group.entries.length]!;
	const startsAt = slot * group.everyMs;
	const info: ShowInfo = {
		id: String(startsAt / 60_000),
		title: entry.title,
		realm: entry.realm,
		startsAt
	};
	return { entry, info, endsAt: startsAt + group.everyMs };
}

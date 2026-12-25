// The six realms: the settings rooms are sorted into. Safe-for-work brand copy,
// shown before the age gate, so nothing here may describe a session.

export const REALM_IDS = ['court', 'wood', 'crypt', 'hall', 'chapel', 'garden'] as const;
export type RealmId = (typeof REALM_IDS)[number];

export interface Realm {
	name: string;
	line: string;
}

export const REALMS: Record<RealmId, Realm> = {
	court: { name: 'The Moonlit Court', line: 'Silver light, and promises made in it.' },
	wood: { name: 'The Raven Wood', line: 'Something in the dark already knows your name.' },
	crypt: { name: 'The Candle Crypt', line: 'A hundred small flames. One low voice.' },
	hall: { name: 'The Velvet Hall', line: 'Red velvet, one empty chair. Someone is waiting.' },
	chapel: { name: 'The Drowned Chapel', line: 'Still water, and echoes that take their time.' },
	garden: { name: 'The Thorn Garden', line: 'Beautiful, until it holds on to you.' }
};

export function isRealm(v: unknown): v is RealmId {
	return typeof v === 'string' && Object.hasOwn(REALMS, v);
}

/** Two questions, six answers: every combination leads to exactly one realm. */
export const LIGHTS = [
	{ id: 'moon', label: 'Moonlight' },
	{ id: 'candle', label: 'Candlelight' },
	{ id: 'none', label: 'No light at all' }
] as const;
export const LEADS = [
	{ id: 'me', label: 'I do' },
	{ id: 'them', label: 'They do' }
] as const;
export type Light = (typeof LIGHTS)[number]['id'];
export type Lead = (typeof LEADS)[number]['id'];

export const MATCH: Record<Light, Record<Lead, RealmId>> = {
	moon: { me: 'court', them: 'wood' },
	candle: { me: 'crypt', them: 'hall' },
	none: { me: 'chapel', them: 'garden' }
};

/** The moods a character's picture can show, besides the plain portrait. */
export const LOOKS = ['amused', 'stern', 'close', 'listening', 'warm', 'proud'] as const;
export type Look = (typeof LOOKS)[number];

export const isLook = (s: unknown): s is Look => LOOKS.includes(s as Look);

/** What a moving picture can do. */
export const MOTIONS = ['talk', 'idle'] as const;
export type Motion = (typeof MOTIONS)[number];

/** Every moving picture there could be: "talk" for the plain portrait, "warm-talk" for a mood. */
export const CLIP_NAMES: readonly string[] = ['', ...LOOKS.map((l) => `${l}-`)].flatMap((l) =>
	MOTIONS.map((m) => l + m)
);

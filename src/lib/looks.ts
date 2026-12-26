/** The moods a character's picture can show, besides the plain portrait. */
export const LOOKS = ['amused', 'stern', 'close', 'listening', 'warm', 'proud'] as const;
export type Look = (typeof LOOKS)[number];

export const isLook = (s: unknown): s is Look => LOOKS.includes(s as Look);

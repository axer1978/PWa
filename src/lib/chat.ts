// What the chat page and the chat API agree on.

export const MAX_MESSAGE = 1000;

export interface ChatLine {
	id: number;
	from: 'you' | 'them';
	text: string;
	/** Epoch ms. */
	at: number;
}

/** POST /api/chat/[characterId] with { text } */
export type ChatAnswer =
	| { kind: 'reply'; you: ChatLine; them: ChatLine; left: number }
	/** Not sent and not kept: the message crossed a line. */
	| { kind: 'refused' }
	/** The person may be in trouble: the character steps aside. */
	| { kind: 'help' }
	| { kind: 'limit'; subscribed: boolean }
	| { kind: 'locked' };

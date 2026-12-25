import type { Env } from '../config/env-schema';

export interface ModelMessage {
	role: 'system' | 'user' | 'assistant';
	content: string;
}

export interface ChatModel {
	complete(
		messages: ModelMessage[],
		opts: { maxTokens: number; temperature: number }
	): Promise<string>;
}

const TIMEOUT_MS = 45_000;

/**
 * Any host that speaks the OpenAI chat format: Venice, Featherless, or your own
 * vLLM/Ollama server. Only the conversation is sent, never who is having it.
 */
export function apiModel(
	opts: { baseUrl: string; apiKey: string; model: string },
	doFetch: typeof fetch = fetch
): ChatModel {
	const base = opts.baseUrl.replace(/\/+$/, '');
	const venice = new URL(base).hostname.endsWith('venice.ai');
	return {
		async complete(messages, { maxTokens, temperature }) {
			const res = await doFetch(`${base}/chat/completions`, {
				method: 'POST',
				headers: {
					'content-type': 'application/json',
					authorization: `Bearer ${opts.apiKey}`
				},
				body: JSON.stringify({
					model: opts.model,
					messages,
					max_tokens: maxTokens,
					temperature,
					...(venice && {
						venice_parameters: { include_venice_system_prompt: false, disable_thinking: true }
					})
				}),
				signal: AbortSignal.timeout(TIMEOUT_MS)
			});
			// The status only: an error body can quote the conversation.
			if (!res.ok) throw new Error(`chat model answered ${res.status}`);
			const body = (await res.json()) as { choices?: { message?: { content?: string } }[] };
			const text = (body.choices?.[0]?.message?.content ?? '')
				.replace(/<think>[\s\S]*?(<\/think>|$)/g, '')
				.trim();
			if (!text) throw new Error('chat model answered with nothing');
			return text;
		}
	};
}

/** Development stand-ins: no model, no network. */
const mockCharacter: ChatModel = {
	async complete(messages) {
		const turn = messages.filter((m) => m.role === 'user').length;
		return `(Demo reply ${turn}. Connect a model to hear me properly.) Come closer, and tell me more.`;
	}
};
const mockGuard: ChatModel = { complete: async () => 'ok' };

export function chatModels(env: Env): { character: ChatModel; guard: ChatModel } | null {
	if (env.CHAT_PROVIDER === 'off') return null;
	if (env.CHAT_PROVIDER === 'mock') return { character: mockCharacter, guard: mockGuard };
	const host = { baseUrl: env.CHAT_BASE_URL, apiKey: env.CHAT_API_KEY! };
	return {
		character: apiModel({ ...host, model: env.CHAT_MODEL }),
		guard: apiModel({ ...host, model: env.CHAT_GUARD_MODEL })
	};
}

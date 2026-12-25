import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { MAX_MESSAGE } from '$lib/chat';
import { chatRequests, getChat } from '$lib/server/chat';
import { clearChat, sendMessage } from '$lib/server/chat/service';
import { describeError } from '$lib/server/log';
import { readJsonBody } from '$lib/server/play/body';
import { NO_STORE, playError } from '$lib/server/play/errors';
import type { RequestHandler } from './$types';

// Access level 'verified' (default-deny): signed in and age-verified.

const Body = z.strictObject({ text: z.string().trim().min(1).max(MAX_MESSAGE) });

function open(user: App.Locals['user'], characterId: string) {
	if (!user) return playError('unauthenticated');
	if (!user.avVerified) return playError('age_verification_required');
	const chat = getChat();
	const character = chat?.config.characters.find((c) => c.id === characterId);
	return chat && character ? { user, chat, character } : playError('not_found');
}

export const POST: RequestHandler = async ({ locals, params, request }) => {
	const o = open(locals.user, params.characterId);
	if (o instanceof Response) return o;
	if (!chatRequests.hit(o.user.id)) return playError('rate_limited');
	const body = await readJsonBody(request, 8 * 1024);
	if (!body.ok) return playError('bad_request', { status: body.status });
	const parsed = Body.safeParse(body.value);
	if (!parsed.success) return playError('bad_request');
	try {
		const result = await sendMessage(o.chat, o.user.id, o.character, parsed.data.text);
		if (result.kind === 'busy') return playError('rate_limited');
		return json(result, { headers: NO_STORE });
	} catch (e) {
		console.error(`[chat] no reply: ${describeError(e)}`);
		return json({ error: 'unavailable' }, { status: 503, headers: NO_STORE });
	}
};

export const DELETE: RequestHandler = async ({ locals, params }) => {
	const o = open(locals.user, params.characterId);
	if (o instanceof Response) return o;
	await clearChat(o.chat.db, { userId: o.user.id, characterId: o.character.id });
	return new Response(null, { status: 204, headers: NO_STORE });
};

import { z } from 'zod';
import { answer, authorizeGroup } from '$lib/server/group';
import { castVote } from '$lib/server/group/service';
import { readJsonBody } from '$lib/server/play/body';
import { playError } from '$lib/server/play/errors';
import type { RequestHandler } from './$types';

const Vote = z.strictObject({
	show: z.string().max(20),
	step: z.int().min(0).max(10_000),
	option: z.int().min(0).max(5)
});

export const POST: RequestHandler = async ({ locals, request }) => {
	const now = new Date();
	const grant = await authorizeGroup(locals.user, now);
	if (!grant.ok) return grant.response;
	const body = await readJsonBody(request, 1024);
	if (!body.ok) return playError('bad_request', { status: body.status });
	const vote = Vote.safeParse(body.value);
	if (!vote.success) return playError('bad_request');
	const counted = await castVote(
		grant.db,
		grant.group,
		{ ...vote.data, userId: grant.user.id },
		now.getTime()
	);
	return answer({ counted }, counted ? 200 : 409);
};

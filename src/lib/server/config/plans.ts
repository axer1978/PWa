import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { Id } from '../../engine/schema';

// Plans and prices come from config/plans.json (path overridable with
// PLANS_CONFIG), never from code.

const base = {
	id: Id,
	name: z.string().min(1).max(40),
	/** Price in minor units (e.g. cents). */
	priceMinor: z.int().positive(),
	description: z.string().max(140)
};

export const Plan = z.discriminatedUnion('kind', [
	z.strictObject({ ...base, kind: z.literal('subscription'), interval: z.enum(['month', 'year']) }),
	z.strictObject({ ...base, kind: z.literal('pack'), sessions: z.array(Id).min(1) }),
	/** Group rooms only, for a limited time. */
	z.strictObject({ ...base, kind: z.literal('pass'), hours: z.int().min(1).max(744) })
]);

export const PlansConfig = z
	.strictObject({
		$comment: z.string().optional(),
		currency: z.string().regex(/^[A-Z]{3}$/),
		plans: z.array(Plan).min(1)
	})
	.superRefine((cfg, ctx) => {
		const seen = new Set<string>();
		cfg.plans.forEach((p, i) => {
			if (seen.has(p.id)) {
				ctx.addIssue({
					code: 'custom',
					path: ['plans', i, 'id'],
					message: `duplicate plan id "${p.id}"`
				});
			}
			seen.add(p.id);
		});
	});

export type Plan = z.infer<typeof Plan>;
export type PlansConfig = z.infer<typeof PlansConfig>;

export function loadPlans(path = process.env.PLANS_CONFIG ?? 'config/plans.json'): PlansConfig {
	return PlansConfig.parse(JSON.parse(readFileSync(path, 'utf8')));
}

/** Throws if a pack sells a session that doesn't exist, or one that's free anyway. */
export function checkPacks(
	config: PlansConfig,
	sessions: ReadonlyMap<string, { access: 'free' | 'paid' }>
): void {
	const problems = config.plans.flatMap((p) =>
		p.kind === 'pack'
			? p.sessions
					.filter((id) => sessions.get(id)?.access !== 'paid')
					.map((id) => `pack "${p.id}": "${id}" is ${sessions.has(id) ? 'free' : 'not a session'}`)
			: []
	);
	if (problems.length) throw new Error(`Invalid plans config:\n  - ${problems.join('\n  - ')}`);
}

let cached: PlansConfig | undefined;
export function getPlans(): PlansConfig {
	cached ??= loadPlans();
	return cached;
}

/** Display price, e.g. "€9.99". Locale-neutral formatting for now. */
export function formatPrice(minor: number, currency: string): string {
	const format = new Intl.NumberFormat('en', { style: 'currency', currency });
	// Not every currency has cents: JPY has 0 decimals, KWD has 3.
	const decimals = format.resolvedOptions().maximumFractionDigits ?? 2;
	return format.format(minor / 10 ** decimals);
}

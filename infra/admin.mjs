// Support tasks that need a person's judgement. Every change is recorded as a
// payment event with its reason. Run it inside the app container:
//   docker compose exec app node infra/admin.mjs <command>
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import postgres from 'postgres';

const USAGE = `usage:
  show   <who>                                        plan, age check and payments
  grant  <who> --plan <id> [--days <n>] --reason <…>  give access (days: subscriptions, default 30)
  revoke <who> --ref <providerRef> --reason <…>       end one entitlement
<who> is an access code, or an email address if they signed in with one`;

const { positionals, values } = parseArgs({
	allowPositionals: true,
	options: {
		plan: { type: 'string' },
		days: { type: 'string', default: '30' },
		ref: { type: 'string' },
		reason: { type: 'string' }
	}
});
const [command, who] = positionals;

function fail(message) {
	console.error(message);
	process.exit(1);
}
if (!['show', 'grant', 'revoke'].includes(command) || !who) fail(USAGE);
if (command !== 'show' && !values.reason) fail(`--reason is required\n\n${USAGE}`);

const e = process.env;
const sql = e.DATABASE_URL
	? postgres(e.DATABASE_URL, { max: 1 })
	: postgres({
			host: e.POSTGRES_HOST ?? 'localhost',
			port: Number(e.POSTGRES_PORT ?? 5432),
			user: e.POSTGRES_USER,
			password: e.POSTGRES_PASSWORD,
			database: e.POSTGRES_DB,
			max: 1
		});

async function record(tx, user, type, { ref, planId }) {
	await tx`
		insert into payment_events
			(provider, provider_event_id, type, user_id, plan_id, provider_ref, occurred_at, raw)
		values ('admin', ${`${type}:${randomUUID()}`}, ${type}, ${user.id}, ${planId}, ${ref}, now(),
			${tx.json({ reason: values.reason })})`;
}

async function show(user) {
	console.log(`age check: ${user.av_verified ? `passed (${user.av_provider})` : 'not done'}`);
	console.table(
		await sql`select kind, plan_id, status, current_period_end, provider, provider_ref
			from entitlements where user_id = ${user.id} order by created_at`
	);
	console.table(
		await sql`select occurred_at, provider, type, plan_id, amount_minor, currency, provider_ref
			from payment_events where user_id = ${user.id} order by received_at`
	);
}

async function grant(user) {
	const { plans } = JSON.parse(readFileSync(e.PLANS_CONFIG ?? 'config/plans.json', 'utf8'));
	const plan = plans.find((p) => p.id === values.plan);
	if (!plan) fail(`--plan must be one of: ${plans.map((p) => p.id).join(', ')}`);
	const days = Number(values.days);
	if (!Number.isInteger(days) || days < 1 || days > 3660) fail('--days must be 1 to 3660');

	const ref = `admin_${randomUUID()}`;
	const subscription = plan.kind === 'subscription';
	const ends = subscription || plan.kind === 'pass';
	await sql.begin(async (tx) => {
		// "cancelled": it runs until its end date and nothing renews it.
		await tx`
			insert into entitlements
				(user_id, kind, plan_id, provider, provider_ref, status, current_period_end, session_ids)
			values (${user.id}, ${plan.kind}, ${plan.id}, 'admin', ${ref},
				${subscription ? 'cancelled' : 'active'},
				${ends ? tx`now() + make_interval(days => ${days})` : null},
				${plan.kind === 'pack' ? tx.json(plan.sessions) : null})`;
		await record(tx, user, subscription ? 'subscription_started' : 'pack_purchased', {
			ref,
			planId: plan.id
		});
	});
	console.log(`granted ${plan.id}${ends ? ` for ${days} days` : ''} (ref ${ref})`);
}

async function revoke(user) {
	if (!values.ref) fail(`--ref is required (see "show")\n\n${USAGE}`);
	const plan = await sql.begin(async (tx) => {
		const [row] = await tx`
			update entitlements set status = 'revoked', updated_at = now()
			where user_id = ${user.id} and provider_ref = ${values.ref} returning plan_id`;
		if (row) await record(tx, user, 'refunded', { ref: values.ref, planId: row.plan_id });
		return row?.plan_id;
	});
	if (!plan) fail('no such entitlement for this user');
	console.log(`revoked ${plan}. This does not refund or cancel anything at the processor.`);
}

try {
	// The same reading of a typed code as src/lib/server/auth/visitor.ts.
	const code = who.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
	const [user] = who.includes('@')
		? await sql`select * from users where email = ${who.trim().toLowerCase()}`
		: await sql`select * from users
			where code_hash = ${createHash('sha256').update(code).digest('hex')}`;
	if (!user) fail('no account with that code or address');
	await { show, grant, revoke }[command](user);
} finally {
	await sql.end();
}

// What may be written to logs. Raw errors can carry personal data: Drizzle puts
// the bound parameters (email addresses, token hashes) in its message, Postgres
// puts column values in `detail`, and SMTP servers echo the recipient.

function field(value: object, key: string): string | undefined {
	const v = (value as Record<string, unknown>)[key];
	return typeof v === 'string' || typeof v === 'number' ? String(v) : undefined;
}

/** The stack frames only; the first lines of `stack` repeat the message. */
function frames(error: Error): string {
	return (error.stack ?? '')
		.split('\n')
		.filter((line) => /^\s+at /.test(line))
		.join('\n');
}

/** An unexpected error as loggable text: database errors keep the SQL but lose the values. */
export function describeError(error: unknown): string {
	if (!(error instanceof Error)) return String(error);
	const query = field(error, 'query');
	if (query === undefined) return error.stack ?? `${error.name}: ${error.message}`;

	const cause = error.cause;
	const reason =
		cause instanceof Error
			? [cause.name, field(cause, 'code'), field(cause, 'constraint_name'), cause.message]
					.filter(Boolean)
					.join(' ')
			: 'unknown cause';
	return `Failed query: ${query}\n  caused by: ${reason}\n${frames(error)}`;
}

/** An email failure: codes only, because SMTP messages usually quote the address. */
export function describeMailError(error: unknown): string {
	if (!(error instanceof Error)) return 'unknown error';
	const parts = ['code', 'responseCode', 'command']
		.map((key) => [key, field(error, key)] as const)
		.filter(([, value]) => value !== undefined)
		.map(([key, value]) => `${key}=${value}`);
	return [error.name, ...parts].join(' ');
}

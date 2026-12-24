import { AvCallbackError } from './types';

// Outcomes a provider can report besides "verified: true/false". The service
// (service.ts) maps each one to an attempt state; providers only throw them.

/** The provider has no result yet (e.g. a document check still running). The attempt stays open. */
export class AvPendingError extends AvCallbackError {
	override name = 'AvPendingError';
}

/** The provider says its session expired before the listener finished. */
export class AvSessionExpiredError extends AvCallbackError {
	override name = 'AvSessionExpiredError';
}

/**
 * The provider couldn't be reached or answered something unusable (timeout,
 * HTTP error, invalid body). Not the listener's fault, and they can retry.
 */
export class AvProviderError extends Error {
	override name = 'AvProviderError';
}

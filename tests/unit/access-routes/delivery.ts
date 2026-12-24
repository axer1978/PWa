import type { RouteExpectations } from './types';

export const routes: RouteExpectations = {
	// 'signed' matches only the exact file URL; with a trailing slash the path
	// falls back to 'verified', which the shared per-path check (it also tries
	// "<path>/") can't express. The rule is asserted in access.test.ts ("signed
	// media URLs …") and, with the trailing-slash case, in delivery-media.test.ts.
	'/media/[file]': { access: 'signed', paths: [] },
	'/api/play/[sessionId]/clips': {
		access: 'verified',
		paths: ['/api/play/demo-free/clips', '/api/play/demo-sub/clips']
	},
	'/api/play/[sessionId]/progress': {
		access: 'verified',
		paths: ['/api/play/demo-free/progress', '/api/play/demo-pack/progress']
	}
};

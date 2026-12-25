import type { RouteExpectations } from './types';

export const routes: RouteExpectations = {
	'/group': { access: 'verified' },
	'/api/group': { access: 'verified' },
	'/api/group/vote': { access: 'verified' },
	'/chat': { access: 'verified' },
	'/chat/[characterId]': { access: 'verified', paths: ['/chat/lucien'] },
	'/api/chat/[characterId]': { access: 'verified', paths: ['/api/chat/lucien'] }
};

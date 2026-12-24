import type { Env } from '../config/env-schema';
import { createBunnyStorage } from './bunny';
import { createLocalStorage } from './local';
import type { StorageAdapter } from './types';

const adapters = new WeakMap<Env, StorageAdapter>();

/** The storage adapter STORAGE_DRIVER selects (one per validated env). */
export function getStorage(env: Env): StorageAdapter {
	let adapter = adapters.get(env);
	if (!adapter) {
		adapter = createStorage(env);
		adapters.set(env, adapter);
	}
	return adapter;
}

function createStorage(env: Env): StorageAdapter {
	switch (env.STORAGE_DRIVER) {
		case 'local':
			return createLocalStorage({ appSecret: env.APP_SECRET });
		case 'bunny':
			// env-schema requires both when STORAGE_DRIVER=bunny; this guards direct callers.
			if (!env.BUNNY_PULL_ZONE_URL || !env.BUNNY_TOKEN_KEY) {
				throw new Error('STORAGE_DRIVER=bunny needs BUNNY_PULL_ZONE_URL and BUNNY_TOKEN_KEY');
			}
			return createBunnyStorage({
				pullZoneUrl: env.BUNNY_PULL_ZONE_URL,
				tokenKey: env.BUNNY_TOKEN_KEY,
				pathPrefix: env.BUNNY_PATH_PREFIX,
				countriesBlocked: env.BLOCKED_COUNTRIES
			});
	}
}

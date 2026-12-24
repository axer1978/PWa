import { getDb } from '$lib/server/db';
import { getEnv } from '$lib/server/env';
import { mediaError, serveMedia, type MediaDeps } from '$lib/server/play/media';
import { mediaKey } from '$lib/server/storage/local';
import type { RequestHandler } from './$types';

// Signed clip URLs (STORAGE_DRIVER=local). Access level 'signed': the gate lets
// every request through and serveMedia authorises it from the URL itself.

let deps: MediaDeps | undefined;

function mediaDeps(): MediaDeps {
	if (!deps) {
		const env = getEnv();
		deps = {
			db: getDb(),
			key: mediaKey(env.APP_SECRET),
			mediaDir: env.MEDIA_DIR,
			maxCacheSeconds: env.MEDIA_URL_TTL_SECONDS
		};
	}
	return deps;
}

const handler: RequestHandler = ({ request, url, params, locals }) => {
	// With a CDN, the app issues no local URLs, so it serves none either.
	if (getEnv().STORAGE_DRIVER !== 'local') return mediaError(404);
	return serveMedia(mediaDeps(), { request, url, file: params.file, signedIn: !!locals.user });
};

export const GET = handler;
export const HEAD = handler;

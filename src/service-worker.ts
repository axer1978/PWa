/// <reference types="@sveltejs/kit" />
/// <reference no-default-lib="true"/>
/// <reference lib="esnext" />
/// <reference lib="webworker" />
import { build, files, version } from '$service-worker';

// Makes the app installable and gives it an offline page. It stores only the
// build's own files and that page: never HTML of other pages, API answers or
// audio, so nothing on the device shows what anyone listened to (NG-11).

const sw = globalThis as unknown as ServiceWorkerGlobalScope;
const CACHE = `shell-${version}`;
const OFFLINE = '/offline';
// The pictures of the realms come when a page shows them, not all at once.
const ASSETS = new Set([...build, ...files.filter((f) => !f.startsWith('/scenes/'))]);

sw.addEventListener('install', (event) => {
	event.waitUntil(
		(async () => {
			const cache = await caches.open(CACHE);
			// Without cookies, so the stored page can't be anyone's.
			await cache.add(new Request(OFFLINE, { credentials: 'omit' }));
			await cache.addAll([...ASSETS]);
			await sw.skipWaiting();
		})()
	);
});

sw.addEventListener('activate', (event) => {
	event.waitUntil(
		(async () => {
			for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
			await sw.clients.claim();
		})()
	);
});

sw.addEventListener('fetch', (event) => {
	const { request } = event;
	if (request.method !== 'GET') return;
	const url = new URL(request.url);
	if (url.origin !== sw.location.origin) return;

	if (ASSETS.has(url.pathname)) {
		event.respondWith(caches.match(request).then((hit) => hit ?? fetch(request)));
	} else if (request.mode === 'navigate') {
		event.respondWith(
			fetch(request).catch(async () => (await caches.match(OFFLINE)) ?? Response.error())
		);
	}
});

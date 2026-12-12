// Service worker de l'app shell — gabarit.
//
// `scripts/generate-sw.mjs` remplace la version et le manifeste de préchargement à la fin
// du build ; le fichier vivant est `build/sw.js`. Règles :
// - une version = un nom de cache ; l'activation supprime toutes les autres versions ;
// - le nouveau worker attend (`skipWaiting` seulement sur message explicite), donc un
//   onglet ne mélange jamais deux builds ;
// - une navigation part au réseau d'abord (le serveur fait foi : après un déploiement,
//   l'onglet charge le nouveau build sans attendre l'activation du worker) ; hors ligne,
//   on retombe sur le `index.html` en cache, jamais sur la page d'erreur du navigateur.

const VERSION = '__SW_VERSION__';
const PRECACHE = JSON.parse('__SW_PRECACHE__');
const CACHE_PREFIX = 'sveltefin-shell-';
const CACHE = CACHE_PREFIX + VERSION;
const SHELL = './index.html';
// Seuls les assets de l'app shell sont servis depuis le cache. Les appels d'API
// (`fetch`/XHR, destination vide) passent au réseau : aucune réponse JSON n'est
// cachée ni ne peut masquer une panne serveur.
const ASSET_DESTINATIONS = new Set([
	'script',
	'style',
	'image',
	'font',
	'manifest',
	'audio',
	'video',
	'track',
	'worker'
]);

self.addEventListener('install', (event) => {
	event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(PRECACHE)));
});

self.addEventListener('activate', (event) => {
	event.waitUntil(
		(async () => {
			const names = await caches.keys();
			await Promise.all(
				names
					.filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE)
					.map((name) => caches.delete(name))
			);
			await self.clients.claim();
		})()
	);
});

self.addEventListener('message', (event) => {
	if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
	const request = event.request;
	if (request.method !== 'GET') return;

	const url = new URL(request.url);
	if (url.origin !== self.location.origin) return;

	if (request.mode === 'navigate') {
		event.respondWith(
			(async () => {
				try {
					// Réseau d'abord : un déploiement est pris en compte au chargement
					// suivant. Le shell mis en cache est rafraîchi pour le hors-ligne.
					const response = await fetch(request);
					if (response.ok) {
						const cache = await caches.open(CACHE);
						await cache.put(SHELL, response.clone());
						return response;
					}
				} catch {
					// Hors ligne ou serveur muet : le shell en cache prend le relais.
				}

				const shell = await caches.match(SHELL);
				return shell || fetch(request);
			})()
		);
		return;
	}

	if (!ASSET_DESTINATIONS.has(request.destination)) return;

	event.respondWith(
		(async () => {
			const cached = await caches.match(request);
			if (cached) return cached;

			const response = await fetch(request);
			if (response.ok) {
				const cache = await caches.open(CACHE);
				cache.put(request, response.clone());
			}
			return response;
		})()
	);
});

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

// Scope du worker (ex. `/web/`) : seules les URL de ce préfixe lui appartiennent.
const SCOPE = (() => {
	if (self.registration && typeof self.registration.scope === 'string') {
		try {
			return new URL(self.registration.scope);
		} catch {
			// Scope illisible : on retombe sur l'URL du worker.
		}
	}
	if (self.location && typeof self.location.href === 'string') {
		try {
			return new URL('./', self.location.href);
		} catch {
			// URL du worker illisible : on retombe sur l'origine seule.
		}
	}
	return new URL(self.location.origin + '/');
})();
const SCOPE_PATH = SCOPE.pathname.endsWith('/') ? SCOPE.pathname : SCOPE.pathname + '/';
const SHELL_PATHS = new Set([SCOPE_PATH, SCOPE_PATH + 'index.html']);

// Seuls les assets statiques de l'app shell sous le scope sont servis depuis le cache.
// Les appels d'API (`fetch`/XHR, destination vide), les médias et les URL portant une
// clé d'API passent au réseau : aucune réponse JSON ou média personnel n'est caché.
const ASSET_DESTINATIONS = new Set([
	'script',
	'style',
	'image',
	'font',
	'manifest',
	'worker'
]);

function isSameOrigin(url) {
	return url.origin === SCOPE.origin;
}

function isInsideScope(url) {
	return isSameOrigin(url) && url.pathname.startsWith(SCOPE_PATH);
}

function isShellNavigation(url) {
	return isSameOrigin(url) && SHELL_PATHS.has(url.pathname);
}

function carriesApiKey(url) {
	for (const name of url.searchParams.keys()) {
		const lower = name.toLowerCase();
		if (lower === 'apikey' || lower === 'api_key') return true;
	}
	return false;
}

function isAllowedSkipWaitingSource(source) {
	if (!source || typeof source.url !== 'string') return false;
	if (source.frameType !== undefined && source.frameType !== 'top-level') return false;
	try {
		return isInsideScope(new URL(source.url));
	} catch {
		return false;
	}
}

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
	if (!event.data || event.data.type !== 'SKIP_WAITING') return;
	if (!isAllowedSkipWaitingSource(event.source)) return;
	self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
	const request = event.request;
	if (request.method !== 'GET') return;

	const url = new URL(request.url);
	if (!isSameOrigin(url)) return;

	if (request.mode === 'navigate') {
		// Seule la navigation vers le shell (racine du scope ou index.html) est prise en
		// charge ; les autres pages same-origin (configurationpage en iframe, etc.) ne
		// doivent jamais écraser `./index.html`.
		if (!isShellNavigation(url)) return;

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
	if (!isInsideScope(url)) return;
	if (carriesApiKey(url)) return;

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

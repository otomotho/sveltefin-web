import { describe, expect, it } from 'bun:test';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
	collectPrecache,
	computeVersion,
	generateServiceWorker
} from '../../scripts/generate-sw.mjs';
import {
	SW_CACHE_PREFIX,
	cacheNameFor,
	staleCaches,
	versionFromCacheName
} from '#lib/ui/states/sw-version.js';

function makeBuild(version: string): string {
	const root = mkdtempSync(join(tmpdir(), 'sveltefin-sw-'));
	mkdirSync(join(root, '_app', 'immutable', 'chunks'), { recursive: true });
	mkdirSync(join(root, '_app', 'immutable', 'assets'), { recursive: true });

	writeFileSync(
		join(root, 'index.html'),
		`<!doctype html><html><head>
			<link href="_app/immutable/chunks/app.js" rel="modulepreload">
			<link href="_app/immutable/assets/app.css" rel="stylesheet">
		</head><body><div id="app"></div></body></html>`
	);
	writeFileSync(join(root, '_app', 'immutable', 'chunks', 'app.js'), `console.log('${version}');`);
	writeFileSync(join(root, '_app', 'immutable', 'assets', 'app.css'), `.app{color:var(--color-text)}`);
	writeFileSync(join(root, 'manifest.json'), '{"name":"Sveltefin"}');
	writeFileSync(join(root, 'favicon.svg'), '<svg></svg>');
	writeFileSync(join(root, 'config.json'), '{}');

	return root;
}

interface WorkerHandles {
	skipWaiting: () => void;
	listeners: Map<string, (event: unknown) => void>;
	deleted: string[];
	cacheNames: string[];
	precache: string[];
}

const TEST_ORIGIN = 'http://127.0.0.1:4173';
const TEST_SCOPE = `${TEST_ORIGIN}/web/`;

function loadGeneratedWorker(
	code: string,
	existingCaches: string[]
): WorkerHandles {
	const listeners = new Map<string, (event: unknown) => void>();
	const deleted: string[] = [];
	const precache: string[] = [];
	let skipped = false;

	const self = {
		location: { origin: TEST_ORIGIN, href: `${TEST_SCOPE}sw.js` },
		registration: { scope: TEST_SCOPE },
		addEventListener(type: string, listener: (event: unknown) => void) {
			listeners.set(type, listener);
		},
		skipWaiting() {
			skipped = true;
		},
		clients: {
			async claim() {
				// La prise de contrôle est attendue à l'activation.
			}
		}
	};

	const caches = {
		async open() {
			return {
				async addAll(entries: string[]) {
					precache.push(...entries);
				},
				async put() {}
			};
		},
		async keys() {
			return existingCaches;
		},
		async match() {
			return undefined;
		},
		async delete(name: string) {
			deleted.push(name);
			return true;
		}
	};

	const fetch = async () => new Response('ok');

	new Function('self', 'caches', 'fetch', code)(self, caches, fetch);

	return {
		skipWaiting: () => {
			if (!skipped) throw new Error('skipWaiting non appelé');
		},
		listeners,
		deleted,
		cacheNames: existingCaches,
		precache
	};
}

async function runWaitUntil(handler: (event: unknown) => void, event: Record<string, unknown> = {}) {
	let promise: Promise<unknown> | undefined;
	handler({
		...event,
		waitUntil(next: Promise<unknown>) {
			promise = next;
		}
	});
	await promise;
}

interface FetchHarnessOptions {
	matchResult?: unknown;
	networkError?: boolean;
	networkResponse?: Response;
}

function createFetchHarness(code: string, options: FetchHarnessOptions = {}) {
	const listeners = new Map<string, (event: unknown) => void>();
	const puts: Array<{ key: unknown; response: unknown }> = [];
	const fetched: string[] = [];
	const matchResult = 'matchResult' in options ? options.matchResult : { body: 'index.html' };
	const networkResponse = options.networkResponse ?? new Response('réseau');

	const self = {
		location: { origin: TEST_ORIGIN, href: `${TEST_SCOPE}sw.js` },
		registration: { scope: TEST_SCOPE },
		addEventListener(type: string, listener: (event: unknown) => void) {
			listeners.set(type, listener);
		},
		skipWaiting() {},
		clients: { async claim() {} }
	};
	const caches = {
		async open() {
			return {
				async addAll() {},
				async put(key: unknown, response: unknown) {
					puts.push({ key, response });
				}
			};
		},
		async keys() {
			return [];
		},
		async match() {
			return matchResult;
		},
		async delete() {
			return true;
		}
	};
	const fetch = async (request?: { url?: string }) => {
		fetched.push(String(request?.url ?? request));
		if (options.networkError) throw new Error('hors ligne');
		return networkResponse;
	};

	new Function('self', 'caches', 'fetch', code)(self, caches, fetch);

	function dispatchFetch(request: {
		method?: string;
		mode?: string;
		destination?: string;
		url: string;
	}) {
		let respondWithCalled = false;
		let response: Promise<unknown> | undefined;
		listeners.get('fetch')!({
			request: { method: 'GET', ...request },
			respondWith(promise: Promise<unknown>) {
				respondWithCalled = true;
				response = promise;
			},
			waitUntil() {}
		});
		return { respondWithCalled, response };
	}

	return {
		puts,
		fetched,
		matchResult,
		networkResponse,
		dispatchFetch
	};
}

describe('version de cache — une seule version servie', () => {
	it('nomme le cache à partir de la version et reconnaît les caches du shell', () => {
		expect(cacheNameFor('abc123')).toBe('sveltefin-shell-abc123');
		expect(SW_CACHE_PREFIX).toBe('sveltefin-shell-');
		expect(versionFromCacheName('sveltefin-shell-abc123')).toBe('abc123');
		expect(versionFromCacheName('autre-cache')).toBeNull();
	});

	it('purge tous les caches du shell sauf la version courante', () => {
		const current = cacheNameFor('v2');
		expect(
			staleCaches(['sveltefin-shell-v1', current, 'unrelated', 'sveltefin-shell-v3'], 'v2')
		).toEqual(['sveltefin-shell-v1', 'sveltefin-shell-v3']);
	});

	it('donne deux versions différentes à deux builds distincts, sans mélange possible', () => {
		const first = makeBuild('v1');
		const second = makeBuild('v2');

		const versionA = computeVersion(first, collectPrecache(first));
		const versionB = computeVersion(second, collectPrecache(second));

		expect(versionA).toMatch(/^[a-f0-9]{16}$/);
		expect(versionB).toMatch(/^[a-f0-9]{16}$/);
		expect(versionA).not.toBe(versionB);
		expect(cacheNameFor(versionA)).not.toBe(cacheNameFor(versionB));
	});
});

describe('générateur de service worker', () => {
	it('prémet en cache l’app shell : index, assets référencés et fichiers racine', () => {
		const root = makeBuild('v1');

		expect(collectPrecache(root)).toEqual([
			'_app/immutable/assets/app.css',
			'_app/immutable/chunks/app.js',
			'config.json',
			'favicon.svg',
			'index.html',
			'manifest.json'
		]);
	});

	it('écrit un sw.js sans placeholder, avec la version et le manifeste', () => {
		const root = makeBuild('v1');
		const result = generateServiceWorker({ buildDir: root });
		const code = readFileSync(join(root, 'sw.js'), 'utf8');

		expect(code).not.toContain('__SW_VERSION__');
		expect(code).not.toContain('__SW_PRECACHE__');
		expect(code).toContain(`'${result.version}'`);
		expect(code).toContain('index.html');
		expect(result.precache).toContain('_app/immutable/chunks/app.js');
	});

	it('change de version quand le contenu de l’app shell change', () => {
		const root = makeBuild('v1');
		const first = generateServiceWorker({ buildDir: root });

		writeFileSync(join(root, '_app', 'immutable', 'chunks', 'app.js'), "console.log('v2');");
		const second = generateServiceWorker({ buildDir: root });

		expect(second.version).not.toBe(first.version);
		expect(readFileSync(join(root, 'sw.js'), 'utf8')).toContain(`'${second.version}'`);
	});
});

describe('service worker généré — installation, activation, mise à jour proposée', () => {
	it('précharge l’app shell sans forcer la prise de contrôle', async () => {
		const root = makeBuild('v1');
		const result = generateServiceWorker({ buildDir: root });
		const worker = loadGeneratedWorker(
			readFileSync(join(root, 'sw.js'), 'utf8'),
			[cacheNameFor(result.version)]
		);

		await runWaitUntil(worker.listeners.get('install')!);

		expect(worker.precache).toContain('index.html');
		expect(worker.precache).toContain('_app/immutable/chunks/app.js');
		expect(() => worker.skipWaiting()).toThrow();
	});

	it('active et purge les anciennes versions, sans forcer le rechargement', async () => {
		const root = makeBuild('v2');
		const result = generateServiceWorker({ buildDir: root });
		const worker = loadGeneratedWorker(readFileSync(join(root, 'sw.js'), 'utf8'), [
			cacheNameFor('v1'),
			cacheNameFor(result.version),
			'unrelated-cache'
		]);

		await runWaitUntil(worker.listeners.get('activate')!);

		expect(worker.deleted).toEqual([cacheNameFor('v1')]);
		expect(() => worker.skipWaiting()).toThrow();
	});

	it('ne saute en attente que sur le message explicite de la bannière', () => {
		const root = makeBuild('v1');
		const result = generateServiceWorker({ buildDir: root });
		const worker = loadGeneratedWorker(readFileSync(join(root, 'sw.js'), 'utf8'), [
			cacheNameFor(result.version)
		]);
		const source = { url: `${TEST_SCOPE}#/movies`, frameType: 'top-level' };

		worker.listeners.get('message')!({ data: { type: 'OTHER' }, source });
		expect(() => worker.skipWaiting()).toThrow();

		worker.listeners.get('message')!({ data: { type: 'SKIP_WAITING' }, source });
		worker.skipWaiting();
	});

	it('ignore SKIP_WAITING sans source valide (absente, étrangère, iframe ou hors scope)', () => {
		const root = makeBuild('v1');
		const result = generateServiceWorker({ buildDir: root });
		const worker = loadGeneratedWorker(readFileSync(join(root, 'sw.js'), 'utf8'), [
			cacheNameFor(result.version)
		]);
		const sources = [
			undefined,
			{ url: 'https://evil.example/web/', frameType: 'top-level' },
			{ url: `${TEST_SCOPE}configurationpage?name=Plugin`, frameType: 'nested' },
			{ url: `${TEST_ORIGIN}/other`, frameType: 'top-level' }
		];

		for (const source of sources) {
			worker.listeners.get('message')!({
				data: { type: 'SKIP_WAITING' },
				...(source ? { source } : {})
			});
			expect(() => worker.skipWaiting()).toThrow();
		}
	});

	it('sert la navigation par le réseau d’abord, et rafraîchit le shell en cache', async () => {
		const root = makeBuild('v1');
		const result = generateServiceWorker({ buildDir: root });
		const shell = { body: 'index.html' };
		const listeners = new Map<string, (event: unknown) => void>();
		const put: string[] = [];

		const self = {
			location: { origin: TEST_ORIGIN, href: `${TEST_SCOPE}sw.js` },
			registration: { scope: TEST_SCOPE },
			addEventListener(type: string, listener: (event: unknown) => void) {
				listeners.set(type, listener);
			},
			skipWaiting() {},
			clients: { async claim() {} }
		};
		const caches = {
			async open() {
				return {
					async addAll() {},
					async put(request: unknown) {
						put.push(String(request));
					}
				};
			},
			async keys() {
				return [cacheNameFor(result.version)];
			},
			async match() {
				return shell;
			},
			async delete() {
				return true;
			}
		};
		let networkCalls = 0;
		const network = new Response('réseau');
		const fetch = async () => {
			networkCalls += 1;
			return network;
		};

		new Function('self', 'caches', 'fetch', readFileSync(join(root, 'sw.js'), 'utf8'))(
			self,
			caches,
			fetch
		);

		let response: Promise<unknown> | undefined;
		listeners.get('fetch')!({
			request: {
				method: 'GET',
				mode: 'navigate',
				url: 'http://127.0.0.1:4173/web/#/movies'
			},
			respondWith(promise: Promise<unknown>) {
				response = promise;
			},
			waitUntil() {}
		});

		// Réseau d'abord : un déploiement est pris en compte au chargement suivant.
		expect(await response).toBe(network);
		expect(networkCalls).toBe(1);
		expect(put).toEqual(['./index.html']);
	});

	it('retombe sur le shell en cache quand le réseau échoue', async () => {
		const root = makeBuild('v1');
		const result = generateServiceWorker({ buildDir: root });
		const shell = { body: 'index.html' };
		const listeners = new Map<string, (event: unknown) => void>();

		const self = {
			location: { origin: TEST_ORIGIN, href: `${TEST_SCOPE}sw.js` },
			registration: { scope: TEST_SCOPE },
			addEventListener(type: string, listener: (event: unknown) => void) {
				listeners.set(type, listener);
			},
			skipWaiting() {},
			clients: { async claim() {} }
		};
		const caches = {
			async open() {
				return { async addAll() {}, async put() {} };
			},
			async keys() {
				return [cacheNameFor(result.version)];
			},
			async match() {
				return shell;
			},
			async delete() {
				return true;
			}
		};
		const fetch = async () => {
			throw new Error('hors ligne');
		};

		new Function('self', 'caches', 'fetch', readFileSync(join(root, 'sw.js'), 'utf8'))(
			self,
			caches,
			fetch
		);

		let response: Promise<unknown> | undefined;
		listeners.get('fetch')!({
			request: {
				method: 'GET',
				mode: 'navigate',
				url: 'http://127.0.0.1:4173/web/#/movies'
			},
			respondWith(promise: Promise<unknown>) {
				response = promise;
			},
			waitUntil() {}
		});

		expect(await response).toBe(shell);
	});

	it('n’intercepte ni ne met en cache une navigation hors du shell (configurationpage)', async () => {
		const root = makeBuild('v1');
		generateServiceWorker({ buildDir: root });
		const harness = createFetchHarness(readFileSync(join(root, 'sw.js'), 'utf8'));

		const page = harness.dispatchFetch({
			mode: 'navigate',
			url: `${TEST_SCOPE}configurationpage?name=Plugin`
		});
		expect(page.respondWithCalled).toBe(false);
		expect(page.response).toBeUndefined();
		expect(harness.puts).toEqual([]);
		expect(harness.fetched).toEqual([]);
	});

	it('intercepte et met à jour le shell pour la navigation vers index.html sous le scope', async () => {
		const root = makeBuild('v1');
		generateServiceWorker({ buildDir: root });
		const harness = createFetchHarness(readFileSync(join(root, 'sw.js'), 'utf8'));

		const page = harness.dispatchFetch({
			mode: 'navigate',
			url: `${TEST_SCOPE}index.html`
		});

		expect(page.respondWithCalled).toBe(true);
		expect(await page.response).toBe(harness.networkResponse);
		expect(harness.puts).toHaveLength(1);
		expect(harness.puts[0]?.key).toBe('./index.html');
	});

	it('ne met pas en cache les médias, l’API hors scope ni les URL avec ApiKey', () => {
		const root = makeBuild('v1');
		generateServiceWorker({ buildDir: root });
		const harness = createFetchHarness(readFileSync(join(root, 'sw.js'), 'utf8'), {
			matchResult: undefined
		});
		const requests = [
			{ destination: 'image', url: `${TEST_ORIGIN}/Items/42/Images/Primary` },
			{ destination: 'video', url: `${TEST_SCOPE}_app/media/clip.mp4` },
			{ destination: 'audio', url: `${TEST_SCOPE}_app/media/song.mp3` },
			{ destination: 'track', url: `${TEST_SCOPE}_app/media/subtitles.vtt` },
			{
				destination: 'image',
				url: `${TEST_SCOPE}_app/immutable/assets/poster.webp?ApiKey=secret`
			},
			{
				destination: 'script',
				url: `${TEST_SCOPE}_app/immutable/chunks/app.js?api_key=secret`
			}
		];

		for (const request of requests) {
			const handled = harness.dispatchFetch(request);
			expect(handled.respondWithCalled).toBe(false);
			expect(handled.response).toBeUndefined();
		}
		expect(harness.fetched).toEqual([]);
		expect(harness.puts).toEqual([]);
	});

	it('met en cache un asset statique du build sous le scope', async () => {
		const root = makeBuild('v1');
		generateServiceWorker({ buildDir: root });
		const harness = createFetchHarness(readFileSync(join(root, 'sw.js'), 'utf8'), {
			matchResult: undefined
		});
		const url = `${TEST_SCOPE}_app/immutable/chunks/app.js`;

		const asset = harness.dispatchFetch({ destination: 'script', url });

		expect(asset.respondWithCalled).toBe(true);
		expect(await asset.response).toBe(harness.networkResponse);
		expect(harness.fetched).toEqual([url]);
		expect(harness.puts).toHaveLength(1);
		expect((harness.puts[0]!.key as { url: string }).url).toBe(url);
	});
});

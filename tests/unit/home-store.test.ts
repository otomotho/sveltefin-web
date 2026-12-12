import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import { createJellyfinApiClient, type JellyfinApiClient } from '../../src/lib/api/index.js';
import { createHomeStore, type HomeApi } from '../../src/lib/home/store.svelte.js';
import { createPrefsStore, homeSectionPref } from '../../src/lib/prefs/index.js';
import {
	HOME_VIEW_IDS,
	emptyQueryResult,
	librariesResponse,
	latestForView,
	nextUpResponse,
	resumeAudioResponse,
	resumeBookResponse,
	resumeResponse
} from '../fixtures/api';
import { memoryStorage } from '../helpers/memory-storage';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const USER_ID = 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f';

function realClient(): JellyfinApiClient {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'home-token',
		deviceInfo: { id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', name: 'Bun test' },
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

function prefs(overrides: Record<string, string> = {}) {
	const store = createPrefsStore({ storage: memoryStorage(), userId: USER_ID });
	for (const [index, value] of Object.entries(overrides)) {
		store.set(homeSectionPref(Number(index)), value);
	}
	return store;
}

function onlySections(...types: string[]) {
	const overrides: Record<string, string> = {};
	for (let index = 0; index < 10; index += 1) {
		overrides[String(index)] = types[index] ?? 'none';
	}
	return overrides;
}

interface RecordedRequest {
	readonly path: string;
	readonly url: URL;
}

function captureHandlers(recorded: RecordedRequest[]) {
	return [
		http.get(`${JELLYFIN_ORIGIN}/UserViews`, ({ request }) => {
			recorded.push({ path: '/UserViews', url: new URL(request.url) });
			return HttpResponse.json(librariesResponse);
		}),
		http.get(`${JELLYFIN_ORIGIN}/UserItems/Resume`, ({ request }) => {
			const url = new URL(request.url);
			recorded.push({ path: '/UserItems/Resume', url });
			const mediaTypes = url.searchParams.getAll('mediaTypes').join(',');
			if (mediaTypes.includes('Audio')) return HttpResponse.json(resumeAudioResponse);
			if (mediaTypes.includes('Book')) return HttpResponse.json(resumeBookResponse);
			return HttpResponse.json(resumeResponse);
		}),
		http.get(`${JELLYFIN_ORIGIN}/Shows/NextUp`, ({ request }) => {
			recorded.push({ path: '/Shows/NextUp', url: new URL(request.url) });
			return HttpResponse.json(nextUpResponse);
		}),
		http.get(`${JELLYFIN_ORIGIN}/Items/Latest`, ({ request }) => {
			const url = new URL(request.url);
			recorded.push({ path: '/Items/Latest', url });
			return HttpResponse.json(latestForView(url.searchParams.get('parentId')));
		})
	];
}

async function waitFor(predicate: () => boolean, message: string): Promise<void> {
	const deadline = Date.now() + 1_000;
	while (Date.now() < deadline) {
		if (predicate()) return;
		await new Promise((resolve) => setTimeout(resolve, 5));
	}

	throw new Error(`Délai dépassé : ${message}`);
}

describe('store de l’accueil', () => {
	it('charge les sections dans l’ordre des préférences avec les bonnes limites', async () => {
		const recorded: RecordedRequest[] = [];
		server.use(...captureHandlers(recorded));

		const store = createHomeStore({
			client: realClient(),
			userId: USER_ID,
			prefs: prefs(),
			now: () => new Date('2026-12-02T08:00:00.000Z')
		});
		await store.load();

		expect(store.status).toBe('ready');
		expect(store.sections.map((section) => section.spec.id)).toEqual([
			'smalllibrarytiles',
			'resume',
			'resumeaudio',
			'resumebook',
			'nextup',
			`latest:${HOME_VIEW_IDS.films}`,
			`latest:${HOME_VIEW_IDS.series}`,
			`latest:${HOME_VIEW_IDS.music}`
		]);

		const sectionCalls = recorded.filter((entry) => entry.path !== '/UserViews');
		expect(sectionCalls.map((entry) => entry.path)).toEqual([
			'/UserItems/Resume',
			'/UserItems/Resume',
			'/UserItems/Resume',
			'/Shows/NextUp',
			'/Items/Latest',
			'/Items/Latest',
			'/Items/Latest'
		]);

		const resumeCall = sectionCalls[0];
		expect(resumeCall?.url.searchParams.get('limit')).toBe('12');
		expect(resumeCall?.url.searchParams.getAll('mediaTypes').join(',')).toContain('Video');

		const nextUpCall = sectionCalls[3];
		expect(nextUpCall?.url.searchParams.get('limit')).toBe('24');
		expect(nextUpCall?.url.searchParams.get('nextUpDateCutoff')).toBe('2025-12-02');

		const musicCall = sectionCalls[6];
		expect(musicCall?.url.searchParams.get('parentId')).toBe(HOME_VIEW_IDS.music);
		expect(musicCall?.url.searchParams.get('limit')).toBe('30');
	});

	it('ne demande que les sections configurées', async () => {
		const recorded: RecordedRequest[] = [];
		server.use(...captureHandlers(recorded));

		const store = createHomeStore({
			client: realClient(),
			userId: USER_ID,
			prefs: prefs(onlySections('nextup'))
		});
		await store.load();

		expect(recorded.map((entry) => entry.path)).toEqual(['/UserViews', '/Shows/NextUp']);
		expect(store.sections).toHaveLength(1);
	});

	it('met le premier item de reprise en billboard', async () => {
		server.use(...captureHandlers([]));

		const store = createHomeStore({
			client: realClient(),
			userId: USER_ID,
			prefs: prefs(onlySections('resume', 'latestmedia'))
		});
		await store.load();

		expect(store.status).toBe('ready');
		expect(store.billboard?.Name).toBe('The Matrix');
	});

	it('retombe sur le dernier film quand aucune reprise n’existe', async () => {
		server.use(...captureHandlers([]));
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/UserItems/Resume`, () => HttpResponse.json(emptyQueryResult))
		);

		const store = createHomeStore({
			client: realClient(),
			userId: USER_ID,
			prefs: prefs(onlySections('resume', 'latestmedia'))
		});
		await store.load();

		expect(store.billboard?.Name).toBe('Dune: Part Two');
	});

	it('n’a pas de billboard sans reprise ni film', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/UserItems/Resume`, () => HttpResponse.json(emptyQueryResult)),
			http.get(`${JELLYFIN_ORIGIN}/Items/Latest`, () => HttpResponse.json([]))
		);

		const store = createHomeStore({
			client: realClient(),
			userId: USER_ID,
			prefs: prefs(onlySections('resume', 'latestmedia'))
		});
		await store.load();

		expect(store.billboard).toBeNull();
	});

	it('masque une section vide en la laissant chargée sans éléments', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/UserItems/Resume`, () => HttpResponse.json(emptyQueryResult)),
			http.get(`${JELLYFIN_ORIGIN}/Shows/NextUp`, () => HttpResponse.json(emptyQueryResult)),
			http.get(`${JELLYFIN_ORIGIN}/Items/Latest`, () => HttpResponse.json([]))
		);

		const store = createHomeStore({
			client: realClient(),
			userId: USER_ID,
			prefs: prefs(onlySections('resume', 'nextup', 'latestmedia'))
		});
		await store.load();

		expect(store.status).toBe('ready');
		expect(store.sections.every((section) => section.status === 'ready')).toBe(true);
		expect(store.sections.every((section) => section.items.length === 0)).toBe(true);
	});

	it('isole l’erreur d’une section sans bloquer les autres', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Shows/NextUp`, () =>
				HttpResponse.json({ message: 'boom' }, { status: 500 })
			)
		);

		const store = createHomeStore({
			client: realClient(),
			userId: USER_ID,
			prefs: prefs(onlySections('resume', 'nextup', 'latestmedia'))
		});
		await store.load();

		expect(store.status).toBe('ready');
		const nextUp = store.sections.find((section) => section.spec.id === 'nextup');
		expect(nextUp?.status).toBe('error');
		expect((nextUp?.error as { kind?: string }).kind).toBe('server');

		const resume = store.sections.find((section) => section.spec.id === 'resume');
		expect(resume?.status).toBe('ready');
		expect(resume?.items.length).toBeGreaterThan(0);
		expect(
			store.sections
				.filter((section) => section.spec.id.startsWith('latest:'))
				.every((section) => section.status === 'ready')
		).toBe(true);
	});

	it('relance une seule section en erreur', async () => {
		let attempts = 0;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Shows/NextUp`, () => {
				attempts += 1;
				return attempts === 1
					? HttpResponse.json({ message: 'boom' }, { status: 500 })
					: HttpResponse.json(nextUpResponse);
			})
		);

		const store = createHomeStore({
			client: realClient(),
			userId: USER_ID,
			prefs: prefs(onlySections('nextup'))
		});
		await store.load();

		const key = store.sections[0]?.key;
		expect(key).toBeDefined();
		await store.retry(key!);

		expect(attempts).toBe(2);
		expect(store.sections[0]?.status).toBe('ready');
		expect(store.sections[0]?.items).toHaveLength(2);
	});

	it('affiche un état vide de page quand l’utilisateur n’a aucune vue', async () => {
		const recorded: RecordedRequest[] = [];
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/UserViews`, ({ request }) => {
				recorded.push({ path: '/UserViews', url: new URL(request.url) });
				return HttpResponse.json(emptyQueryResult);
			})
		);

		const store = createHomeStore({
			client: realClient(),
			userId: USER_ID,
			prefs: prefs()
		});
		await store.load();

		expect(store.status).toBe('empty');
		expect(store.sections).toEqual([]);
		expect(recorded.map((entry) => entry.path)).toEqual(['/UserViews']);
	});

	it('affiche un état d’erreur de page quand les vues échouent, sans requête de section', async () => {
		const recorded: RecordedRequest[] = [];
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/UserViews`, ({ request }) => {
				recorded.push({ path: '/UserViews', url: new URL(request.url) });
				return HttpResponse.json({ message: 'boom' }, { status: 500 });
			})
		);

		const store = createHomeStore({
			client: realClient(),
			userId: USER_ID,
			prefs: prefs()
		});
		await store.load();

		expect(store.status).toBe('error');
		expect(store.sections).toEqual([]);
		expect(recorded.map((entry) => entry.path)).toEqual(['/UserViews']);
	});

	it('rend les sections déjà prêtes pendant qu’une autre charge encore', async () => {
		const gate = { release: () => {} };
		const nextUpGate = new Promise<void>((resolve) => {
			gate.release = resolve;
		});

		const fake: HomeApi = {
			getViews: async () => librariesResponse,
			getResumeItems: async () => resumeResponse,
			getNextUp: async () => {
				await nextUpGate;
				return nextUpResponse;
			},
			getLatestMedia: async () => []
		};

		const store = createHomeStore({
			client: fake,
			userId: USER_ID,
			prefs: prefs(onlySections('resume', 'nextup'))
		});
		const loading = store.load();

		await waitFor(
			() => store.sections.find((section) => section.spec.id === 'resume')?.status === 'ready',
			'la section « Reprendre » doit être prête avant « À suivre »'
		);

		expect(store.sections.find((section) => section.spec.id === 'nextup')?.status).toBe('loading');

		gate.release();
		await loading;
		expect(store.sections.find((section) => section.spec.id === 'nextup')?.status).toBe('ready');
	});
});

import { describe, expect, it } from 'bun:test';
import { waitFor } from '@testing-library/svelte';
import { http, HttpResponse } from 'msw';

import { createSearchStore } from '../../src/lib/search/store.svelte.js';
import { emptySearchResponse } from '../fixtures/api';
import { createManualTimer, type ManualTimer } from '../helpers/manual-timer';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';
import {
	createSearchClient,
	emptyCapture,
	installSearchHandlers,
	searchRequests,
	type SearchCapture,
	type SearchHandlersOptions
} from '../helpers/search-api';

setupJellyfinApi();

const USER_ID = 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f';
const PARENT_ID = 'library-movies';

interface Harness {
	readonly store: ReturnType<typeof createSearchStore>;
	readonly timer: ManualTimer;
	readonly capture: SearchCapture;
}

function createHarness(
	options: SearchHandlersOptions & { ignoreAbortFor?: string; signals?: AbortSignal[] } = {}
): Harness {
	const capture = emptyCapture();
	const timer = createManualTimer();
	installSearchHandlers(capture, options);

	const store = createSearchStore({
		client: createSearchClient({
			ignoreAbortFor: options.ignoreAbortFor,
			signals: options.signals
		}),
		userId: USER_ID,
		debounceMs: 500,
		timer
	});

	return { store, timer, capture };
}

async function ready(store: ReturnType<typeof createSearchStore>): Promise<void> {
	await waitFor(() => expect(store.status).toBe('ready'), { timeout: 2_000 });
}

describe('store de recherche — état initial et suggestions', () => {
	it('charge les suggestions sans terme comme la référence, sans requête de recherche', async () => {
		const { store, capture } = createHarness();
		store.load();

		await waitFor(() => expect(store.suggestionsStatus).toBe('ready'));
		expect(store.mode).toBe('initial');
		expect(store.suggestions.map((item) => item.Id)).toEqual([
			'suggestion-movie',
			'suggestion-series',
			'suggestion-artist'
		]);

		const suggestions = capture.urls.filter(
			(url) => url.pathname === '/Items' && url.searchParams.get('searchTerm') === null
		);
		expect(suggestions).toHaveLength(1);

		const url = suggestions[0]!;
		expect(url.searchParams.get('limit')).toBe('20');
		expect(url.searchParams.get('recursive')).toBe('true');
		expect(url.searchParams.get('imageTypeLimit')).toBe('0');
		expect(url.searchParams.get('enableImages')).toBe('false');
		expect(url.searchParams.get('enableTotalRecordCount')).toBe('false');
		expect(url.searchParams.getAll('sortBy').join(',')).toBe('IsFavoriteOrLiked,Random');
		expect(url.searchParams.getAll('includeItemTypes').join(',')).toBe('Movie,Series,MusicArtist');

		expect(searchRequests(capture)).toHaveLength(0);
	});
});

describe('store de recherche — debounce et annulation', () => {
	it('une frappe = au plus une requête par endpoint et par palier de debounce', async () => {
		const { store, timer, capture } = createHarness();
		store.load();

		store.setQuery('m');
		store.setQuery('ma');
		store.setQuery('mat');

		expect(timer.pendingCount).toBe(1);
		expect(timer.delays.every((delay) => delay === 500)).toBe(true);
		expect(searchRequests(capture)).toHaveLength(0);

		timer.runAll();
		await ready(store);

		const terms = searchRequests(capture).map((url) => url.searchParams.get('searchTerm'));
		expect(new Set(terms)).toEqual(new Set(['mat']));
		expect(searchRequests(capture).filter((url) => url.pathname === '/Items')).toHaveLength(2);
		expect(searchRequests(capture).filter((url) => url.pathname === '/Persons')).toHaveLength(2);
		expect(searchRequests(capture).filter((url) => url.pathname === '/Studios')).toHaveLength(1);

		// Un second palier sans nouveau terme ne relance rien.
		store.setQuery('mat ');
		timer.runAll();
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(searchRequests(capture)).toHaveLength(5);
	});

	it('annule la requête précédente quand un nouveau terme part', async () => {
		const signals: AbortSignal[] = [];
		const { store, timer, capture } = createHarness({
			signals,
			mainDelayMs: (term) => (term === 'mat' ? 120 : 0),
			personsDelayMs: 120
		});
		store.load();

		store.setQuery('mat');
		timer.runAll();
		await waitFor(() => expect(searchRequests(capture).length).toBeGreaterThan(0));
		expect(signals.some((signal) => signal.aborted)).toBe(false);

		store.setQuery('matrix');
		timer.runAll();

		await waitFor(() => expect(signals.some((signal) => signal.aborted)).toBe(true));
		expect(signals.filter((signal) => signal.aborted).length).toBeGreaterThan(0);
	});

	it('ignore une réponse obsolète arrivée après la réponse récente', async () => {
		const { store, timer } = createHarness({
			ignoreAbortFor: 'mat',
			mainDelayMs: (term) => (term === 'mat' ? 120 : 0),
			main: (term) => ({
				Items: [{ Id: `${term}-movie`, Name: `Résultat ${term}`, Type: 'Movie' }],
				TotalRecordCount: 1,
				StartIndex: 0
			}),
			persons: emptySearchResponse,
			studios: emptySearchResponse,
			videos: emptySearchResponse
		});
		store.load();

		store.setQuery('mat');
		timer.runAll();
		await new Promise((resolve) => setTimeout(resolve, 5));

		store.setQuery('matrix');
		timer.runAll();
		await ready(store);

		const ids = (): string[] =>
			store.sections.flatMap((section) => section.items).map((item) => item.Id ?? '');
		expect(ids()).toContain('matrix-movie');

		// Laisse la réponse « mat » arriver : elle ne doit rien remplacer.
		await new Promise((resolve) => setTimeout(resolve, 200));
		expect(ids()).toContain('matrix-movie');
		expect(ids()).not.toContain('mat-movie');
	});
});

describe('store de recherche — résultats par catégorie', () => {
	it('groupe les résultats par type dans l’ordre de la référence', async () => {
		const { store, timer } = createHarness();
		store.load();

		store.setQuery('matrix');
		timer.runAll();
		await ready(store);

		expect(store.sections.map((section) => section.titleKey)).toEqual([
			'Movies',
			'Shows',
			'Episodes',
			'People',
			'Studios',
			'Artists',
			'Songs',
			'HeaderVideos'
		]);
		expect(store.sections.find((section) => section.titleKey === 'Movies')?.items[0]?.Id).toBe(
			'search-movie'
		);
		expect(store.sections.find((section) => section.titleKey === 'People')?.items[0]?.Id).toBe(
			'search-person'
		);
		expect(store.sections.find((section) => section.titleKey === 'Artists')?.items[0]?.Id).toBe(
			'search-artist'
		);
		expect(
			store.sections.find((section) => section.titleKey === 'HeaderVideos')?.items[0]?.Id
		).toBe('search-video');
	});

	it('transmet les paramètres exacts de la référence pour le résultat principal', async () => {
		const { store, timer, capture } = createHarness();
		store.load();

		store.setQuery('matrix');
		timer.runAll();
		await ready(store);

		const main = searchRequests(capture).find(
			(url) => url.pathname === '/Items' && url.searchParams.getAll('mediaTypes').length === 0
		);
		expect(main).toBeDefined();
		const url = main!;

		expect(url.searchParams.get('userId')).toBe(USER_ID);
		expect(url.searchParams.get('searchTerm')).toBe('matrix');
		expect(url.searchParams.get('recursive')).toBe('true');
		expect(url.searchParams.get('limit')).toBe('800');
		expect(url.searchParams.get('enableTotalRecordCount')).toBe('false');
		expect(url.searchParams.get('imageTypeLimit')).toBe('1');
		expect(url.searchParams.getAll('fields').join(',')).toBe(
			'PrimaryImageAspectRatio,CanDelete,MediaSourceCount'
		);
		expect(url.searchParams.getAll('includeItemTypes').join(',')).toBe(
			'Movie,Series,Episode,Playlist,MusicAlbum,Audio,TvChannel,PhotoAlbum,Photo,AudioBook,Book,BoxSet'
		);
	});

	it('respecte collectionType et parentId comme la référence', async () => {
		const capture = emptyCapture();
		const timer = createManualTimer();
		installSearchHandlers(capture);

		const store = createSearchStore({
			client: createSearchClient(),
			userId: USER_ID,
			collectionType: 'movies',
			parentId: PARENT_ID,
			debounceMs: 500,
			timer
		});
		store.load();

		store.setQuery('matrix');
		timer.runAll();
		await ready(store);

		const requests = searchRequests(capture);
		const main = requests.find(
			(url) => url.pathname === '/Items' && url.searchParams.getAll('mediaTypes').length === 0
		);
		expect(main?.searchParams.getAll('includeItemTypes').join(',')).toBe('Movie');
		expect(main?.searchParams.get('parentId')).toBe(PARENT_ID);

		// Vidéos globales désactivées dans une bibliothèque ; personnes/studios restent interrogés.
		expect(requests.filter((url) => url.pathname === '/Items')).toHaveLength(1);
		expect(requests.filter((url) => url.pathname === '/Persons')).toHaveLength(2);
		expect(requests.find((url) => url.pathname === '/Studios')?.searchParams.get('parentId')).toBe(
			PARENT_ID
		);
		// La recherche de personnes n'est pas restreinte au parent (comportement de la référence).
		expect(
			requests.find((url) => url.pathname === '/Persons')?.searchParams.get('parentId')
		).toBeNull();
	});

	it('affiche l’état vide quand aucune section ne contient d’élément', async () => {
		const { store, timer } = createHarness({
			main: () => emptySearchResponse,
			persons: emptySearchResponse,
			studios: emptySearchResponse,
			videos: emptySearchResponse
		});
		store.load();

		store.setQuery('introuvable');
		timer.runAll();
		await waitFor(() => expect(store.status).toBe('empty'));
		expect(store.sections).toHaveLength(0);
	});

	it('remonte une erreur et permet de réessayer', async () => {
		const { store, timer } = createHarness();
		store.load();

		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items`, ({ request }) => {
				const url = new URL(request.url);
				if (!url.searchParams.get('searchTerm')) return HttpResponse.json({ Items: [] });
				return new HttpResponse(null, { status: 500 });
			})
		);

		store.setQuery('matrix');
		timer.runAll();
		await waitFor(() => expect(store.status).toBe('error'));
		expect((store.error as { kind?: string }).kind).toBe('server');

		// Le handler d'erreur reste prioritaire tant qu'il est enregistré : un
		// nouveau jeu de handlers de recherche le surcharge (même pile MSW).
		installSearchHandlers(emptyCapture());
		store.retry();
		await waitFor(() => expect(store.status).toBe('ready'), { timeout: 2_000 });
	});
});

describe('store de recherche — terme vide', () => {
	it('revient à l’état initial sans requête sur un terme vide ou blanc', async () => {
		const { store, timer, capture } = createHarness();
		store.load();
		await waitFor(() => expect(store.suggestionsStatus).toBe('ready'));

		store.setQuery('matrix');
		timer.runAll();
		await ready(store);
		const countBefore = capture.urls.length;

		store.setQuery('   ');
		expect(store.mode).toBe('initial');
		expect(store.sections).toHaveLength(0);
		expect(timer.pendingCount).toBe(0);

		store.setQuery('');
		expect(timer.pendingCount).toBe(0);

		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(capture.urls).toHaveLength(countBefore);
		expect(store.suggestions.length).toBeGreaterThan(0);
	});
});

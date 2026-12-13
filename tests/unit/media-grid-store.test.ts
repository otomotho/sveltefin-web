import { describe, expect, it, vi } from 'bun:test';
import { http, HttpResponse } from 'msw';

import { createJellyfinApiClient, type BaseItemDto } from '../../src/lib/api/index.js';
import { getMediaGridRoute, type MediaGridSort } from '../../src/lib/media-grid/routes.js';
import { createMediaGridStore } from '../../src/lib/media-grid/store.svelte.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const USER_ID = 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f';
const ROUTE = getMediaGridRoute('movies')!;
const SORT: MediaGridSort = { sortBy: ['SortName'], sortOrder: 'Ascending' };

function makeItems(count: number, offset = 0): BaseItemDto[] {
	return Array.from({ length: count }, (_, index) => ({
		Id: `movie-${offset + index}`,
		Name: `Film ${offset + index}`,
		Type: 'Movie',
		MediaType: 'Video',
		ProductionYear: 2000 + ((offset + index) % 20),
		ImageTags: { Primary: `tag-${offset + index}` }
	}));
}

interface Harness {
	readonly requests: URL[];
	readonly store: ReturnType<typeof createMediaGridStore>;
}

function harness(options: {
	items: BaseItemDto[];
	route?: ReturnType<typeof getMediaGridRoute> & object;
	total?: number;
	onPage?: (startIndex: number, request: URL) => Promise<number | void> | number | void;
	onSortChange?: (sort: MediaGridSort) => void;
}): Harness {
	const requests: URL[] = [];

	server.use(
		http.get(`${JELLYFIN_ORIGIN}/Items`, async ({ request }) => {
			const url = new URL(request.url);
			requests.push(url);
			const startIndex = Number(url.searchParams.get('startIndex') ?? '0');
			const status = await options.onPage?.(startIndex, url);
			if (typeof status === 'number') {
				return HttpResponse.json({ message: 'boom' }, { status });
			}
			const limit = Number(url.searchParams.get('limit') ?? '0');
			const page = options.items.slice(startIndex, startIndex + limit);

			return HttpResponse.json({
				Items: page,
				TotalRecordCount: options.total ?? options.items.length,
				StartIndex: startIndex
			});
		})
	);

	const client = createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'grid-token',
		deviceInfo: { id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', name: 'Bun test' },
		retry: { maxRetries: 0, delayMs: 0 }
	});

	const store = createMediaGridStore({
		client,
		userId: USER_ID,
		query: options.route ?? ROUTE,
		initialSort: SORT,
		onSortChange: options.onSortChange
	});

	return { requests, store };
}

describe('store de grille — pagination et tri', () => {
	it('page de 100, deux pages sans doublon, arrêt propre en fin de liste', async () => {
		const { requests, store } = harness({ items: makeItems(250) });

		await store.load();
		expect(store.status).toBe('ready');
		expect(store.items).toHaveLength(100);
		expect(store.total).toBe(250);
		expect(store.hasMore).toBe(true);

		await store.loadMore();
		expect(store.items).toHaveLength(200);
		expect(new Set(store.items.map((item) => item.Id)).size).toBe(200);
		expect(store.hasMore).toBe(true);

		await store.loadMore();
		expect(store.items).toHaveLength(250);
		expect(store.hasMore).toBe(false);

		await store.loadMore();
		expect(store.items).toHaveLength(250);

		expect(requests.map((url) => url.searchParams.get('startIndex'))).toEqual(['0', '100', '200']);
		const first = requests[0]!;
		expect(first.searchParams.get('limit')).toBe('100');
		expect(first.searchParams.get('recursive')).toBe('true');
		expect(first.searchParams.getAll('includeItemTypes').join(',')).toContain('Movie');
		expect(first.searchParams.get('userId')).toBe(USER_ID);
		expect(first.searchParams.getAll('sortBy').join(',')).toBe('SortName');
		expect(first.searchParams.getAll('sortOrder').join(',')).toBe('Ascending');
		expect(first.searchParams.getAll('fields').join(',')).toContain('PrimaryImageAspectRatio');
		expect(first.searchParams.getAll('enableImageTypes').join(',')).toContain('Primary');
	});

	it('n’envoie pas deux requêtes concurrentes pendant le scroll', async () => {
		let release: () => void = () => {};
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		const { requests, store } = harness({
			items: makeItems(200),
			onPage: async (startIndex) => {
				if (startIndex === 100) await gate;
			}
		});

		await store.load();
		const first = store.loadMore();
		const second = store.loadMore();
		release();
		await Promise.all([first, second]);

		expect(requests.filter((url) => url.searchParams.get('startIndex') === '100')).toHaveLength(1);
		expect(store.items).toHaveLength(200);
	});

	it('change de tri, repart à zéro et persiste le choix', async () => {
		const onSortChange = vi.fn();
		const { requests, store } = harness({ items: makeItems(150), onSortChange });

		await store.load();
		await store.setSort({
			sortBy: ['ProductionYear', 'PremiereDate', 'SortName'],
			sortOrder: 'Descending'
		});

		expect(onSortChange).toHaveBeenCalledWith({
			sortBy: ['ProductionYear', 'PremiereDate', 'SortName'],
			sortOrder: 'Descending'
		});
		expect(store.items).toHaveLength(100);
		const last = requests.at(-1)!;
		expect(last.searchParams.get('startIndex')).toBe('0');
		expect(last.searchParams.getAll('sortBy').join(',')).toBe(
			'ProductionYear,PremiereDate,SortName'
		);
		expect(last.searchParams.getAll('sortOrder').join(',')).toBe('Descending');
	});

	it('une erreur de page 2 conserve la page 1 et se réessaie localement', async () => {
		let fail = true;
		const { store } = harness({
			items: makeItems(200),
			onPage: (startIndex) => {
				if (startIndex === 100 && fail) return 500;
			}
		});

		await store.load();
		await store.loadMore();

		expect(store.status).toBe('ready');
		expect(store.items).toHaveLength(100);
		expect(store.pageError).not.toBeNull();
		expect(store.hasMore).toBe(true);

		fail = false;
		await store.retryPage();

		expect(store.items).toHaveLength(200);
		expect(store.pageError).toBeNull();
	});

	it('grille vide : état vide, sans chargement suivant', async () => {
		const { requests, store } = harness({ items: [], total: 0 });

		await store.load();
		expect(store.status).toBe('empty');
		expect(store.items).toHaveLength(0);
		expect(store.hasMore).toBe(false);

		await store.loadMore();
		expect(requests).toHaveLength(1);
	});

	it('erreur du premier chargement : état erreur et nouvelle tentative', async () => {
		let fail = true;
		const { store } = harness({
			items: makeItems(3),
			onPage: () => {
				if (fail) return 500;
			}
		});

		await store.load();
		expect(store.status).toBe('error');
		expect(store.error).not.toBeNull();

		fail = false;
		await store.retry();
		expect(store.status).toBe('ready');
		expect(store.items).toHaveLength(3);
	});
});

describe('store de grille — onglet Séries (#/tv)', () => {
	const TV_ROUTE = getMediaGridRoute('tv')!;

	function makeSeries(count: number): BaseItemDto[] {
		return Array.from({ length: count }, (_, index) => ({
			Id: `series-${index}`,
			Name: `Série ${index}`,
			Type: 'Series',
			MediaType: 'Video',
			ProductionYear: 2020,
			ImageTags: { Primary: `series-tag-${index}` }
		}));
	}

	it('demande des Series récursives avec les Fields et le tri de la référence', async () => {
		const { requests, store } = harness({ items: makeSeries(3), route: TV_ROUTE });

		await store.load();

		expect(store.status).toBe('ready');
		const first = requests[0]!;
		expect(first.searchParams.getAll('includeItemTypes').join(',')).toBe('Series');
		expect(first.searchParams.get('recursive')).toBe('true');
		expect(first.searchParams.getAll('fields').join(',')).toBe(
			'MediaSourceCount,PrimaryImageAspectRatio'
		);
		expect(first.searchParams.getAll('enableImageTypes').join(',')).toBe('Primary,Backdrop');
		expect(first.searchParams.get('imageTypeLimit')).toBe('1');
		expect(first.searchParams.getAll('sortBy').join(',')).toBe('SortName');
		expect(first.searchParams.getAll('sortOrder').join(',')).toBe('Ascending');
	});

	it('pagine les séries sans doublon et s’arrête en fin de liste', async () => {
		const { requests, store } = harness({ items: makeSeries(250), route: TV_ROUTE });

		await store.load();
		expect(store.items).toHaveLength(100);
		expect(store.hasMore).toBe(true);

		await store.loadMore();
		await store.loadMore();

		expect(store.items).toHaveLength(250);
		expect(new Set(store.items.map((item) => item.Id)).size).toBe(250);
		expect(store.hasMore).toBe(false);
		expect(requests.map((url) => url.searchParams.get('startIndex'))).toEqual([
			'0',
			'100',
			'200'
		]);
	});

	it('bibliothèque sans série : état vide, pas de page suivante', async () => {
		const { requests, store } = harness({ items: [], route: TV_ROUTE, total: 0 });

		await store.load();

		expect(store.status).toBe('empty');
		expect(store.items).toHaveLength(0);
		expect(store.hasMore).toBe(false);
		await store.loadMore();
		expect(requests).toHaveLength(1);
	});

	it('erreur du premier chargement : état erreur puis reprise', async () => {
		let fail = true;
		const { store } = harness({
			items: makeSeries(3),
			route: TV_ROUTE,
			onPage: () => {
				if (fail) return 503;
			}
		});

		await store.load();
		expect(store.status).toBe('error');

		fail = false;
		await store.retry();
		expect(store.status).toBe('ready');
		expect(store.items).toHaveLength(3);
	});
});

describe('store de grille — filtre alphabétique', () => {
	it('transmet NameStartsWith et repart de la première page', async () => {
		const { requests, store } = harness({ items: makeItems(250) });

		await store.load();
		await store.setNameStartsWith('F');

		expect(store.nameStartsWith).toBe('F');
		expect(store.items).toHaveLength(100);
		const last = requests.at(-1)!;
		expect(last.searchParams.get('nameStartsWith')).toBe('F');
		expect(last.searchParams.get('startIndex')).toBe('0');

		// Deuxième clic sur la même lettre : rien à recharger (géré par l'UI).
		const count = requests.length;
		await store.setNameStartsWith('F');
		expect(requests.length).toBe(count);
	});

	it('ignore un filtre identique et ne le transmet pas quand il est retiré', async () => {
		const { requests, store } = harness({ items: makeItems(10) });

		await store.load();
		await store.setNameStartsWith('#');
		expect(requests.at(-1)!.searchParams.get('nameStartsWith')).toBe('#');

		await store.setNameStartsWith(null);
		expect(store.nameStartsWith).toBeNull();
		expect(requests.at(-1)!.searchParams.has('nameStartsWith')).toBe(false);
	});
});

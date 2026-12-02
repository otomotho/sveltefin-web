import { describe, expect, it, vi } from 'bun:test';
import { http, HttpResponse } from 'msw';

import { createJellyfinApiClient, type BaseItemDto } from '../../src/lib/api/index.js';
import type { MediaGridFilters } from '../../src/lib/media-grid/filters.js';
import { getMediaGridRoute, type MediaGridSort } from '../../src/lib/media-grid/routes.js';
import { createMediaGridStore } from '../../src/lib/media-grid/store.svelte.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const USER_ID = 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f';
const ROUTE = getMediaGridRoute('movies')!;
const SORT: MediaGridSort = { sortBy: ['SortName'], sortOrder: 'Ascending' };

function makeItems(count: number): BaseItemDto[] {
	return Array.from({ length: count }, (_, index) => ({
		Id: `movie-${index}`,
		Name: `Film ${index}`,
		Type: 'Movie',
		MediaType: 'Video',
		ProductionYear: 2000 + (index % 20),
		Genres: ['Action'],
		ImageTags: { Primary: `tag-${index}` }
	}));
}

function harness(options: {
	items: BaseItemDto[];
	initialFilters?: MediaGridFilters;
	initialStartIndex?: number;
	onFiltersChange?: (filters: MediaGridFilters) => void;
	onPageChange?: (startIndex: number) => void;
}) {
	const requests: URL[] = [];

	server.use(
		http.get(`${JELLYFIN_ORIGIN}/Items`, ({ request }) => {
			const url = new URL(request.url);
			requests.push(url);
			const startIndex = Number(url.searchParams.get('startIndex') ?? '0');
			const limit = Number(url.searchParams.get('limit') ?? '100');
			return HttpResponse.json({
				Items: options.items.slice(startIndex, startIndex + limit),
				TotalRecordCount: options.items.length,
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
		query: ROUTE,
		initialSort: SORT,
		initialFilters: options.initialFilters,
		initialStartIndex: options.initialStartIndex,
		onFiltersChange: options.onFiltersChange,
		onPageChange: options.onPageChange
	});

	return { requests, store };
}

describe('store de grille — filtres et pagination dans l’état', () => {
	it('applique les filtres à la requête et repart de StartIndex 0', async () => {
		const onFiltersChange = vi.fn();
		const { requests, store } = harness({ items: makeItems(250), onFiltersChange });

		await store.load();
		await store.loadMore();
		expect(store.startIndex).toBe(100);

		await store.setFilters({ Genres: ['Action'], Years: [1999] });

		const last = requests.at(-1)!;
		expect(last.searchParams.getAll('genres').join(',')).toBe('Action');
		expect(last.searchParams.getAll('years').join(',')).toBe('1999');
		expect(last.searchParams.get('startIndex')).toBe('0');
		expect(store.startIndex).toBe(0);
		expect(onFiltersChange).toHaveBeenCalledWith({ Genres: ['Action'], Years: [1999] });
	});

	it('un filtre identique ne relance pas la requête', async () => {
		const { requests, store } = harness({ items: makeItems(3) });
		await store.load();
		await store.setFilters({ Genres: ['Action'] });
		const count = requests.length;

		await store.setFilters({ Genres: ['Action'] });
		expect(requests).toHaveLength(count);
	});

	it('initialStartIndex recharge les pages 0 à N pour restaurer la même vue', async () => {
		const pages: number[] = [];
		const { requests, store } = harness({
			items: makeItems(250),
			initialStartIndex: 200,
			onPageChange: (startIndex) => pages.push(startIndex)
		});

		await store.load();

		expect(requests.map((url) => url.searchParams.get('startIndex'))).toEqual(['0', '100', '200']);
		expect(store.items).toHaveLength(250);
		expect(store.startIndex).toBe(200);
		expect(store.hasMore).toBe(false);
		expect(pages).toEqual([0, 100, 200]);
	});

	it('loadMore met à jour l’origine de page exposée dans l’URL', async () => {
		const pages: number[] = [];
		const { store } = harness({
			items: makeItems(250),
			onPageChange: (startIndex) => pages.push(startIndex)
		});

		await store.load();
		expect(store.startIndex).toBe(0);
		await store.loadMore();
		expect(store.startIndex).toBe(100);
		await store.loadMore();
		expect(store.startIndex).toBe(200);
		expect(pages).toEqual([0, 100, 200]);
	});

	it('applyState restaure tri, filtres et page en une seule séquence cohérente', async () => {
		const { requests, store } = harness({ items: makeItems(250) });
		await store.load();

		await store.applyState({
			sort: { sortBy: ['DateCreated', 'SortName'], sortOrder: 'Descending' },
			filters: { Genres: ['Action'] },
			startIndex: 100
		});

		expect(requests.map((url) => url.searchParams.get('startIndex'))).toEqual(['0', '0', '100']);
		const last = requests.at(-1)!;
		expect(last.searchParams.getAll('sortBy').join(',')).toBe('DateCreated,SortName');
		expect(last.searchParams.getAll('sortOrder').join(',')).toBe('Descending');
		expect(last.searchParams.getAll('genres').join(',')).toBe('Action');
		expect(store.startIndex).toBe(100);
		expect(store.items).toHaveLength(200);
	});

	it('initialFilters part dans la première requête', async () => {
		const { requests, store } = harness({
			items: makeItems(3),
			initialFilters: { Genres: ['Action'], Status: ['IsFavorite'] }
		});

		await store.load();

		const first = requests[0]!;
		expect(first.searchParams.getAll('genres').join(',')).toBe('Action');
		expect(first.searchParams.getAll('filters').join(',')).toBe('IsFavorite');
	});
});

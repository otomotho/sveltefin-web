import { describe, expect, it, vi } from 'bun:test';
import { fireEvent, waitFor } from '@testing-library/svelte';
import { http, HttpResponse } from 'msw';

import { createJellyfinApiClient, type BaseItemDto } from '../../src/lib/api/index.js';
import MediaGridPage from '../../src/lib/media-grid/MediaGridPage.svelte';
import {
	MEDIA_GRID_ROUTES,
	buildMediaGridRequest,
	getMediaGridRoute,
	getMediaGridSortOptions,
	sortOptionId,
	type MediaGridSort
} from '../../src/lib/media-grid/routes.js';
import { autoCardShape } from '../../src/lib/media-grid/shape.js';
import { createMediaGridStore } from '../../src/lib/media-grid/store.svelte.js';
import type { PlaybackRequest } from '../../src/lib/music/playback.js';
import { createPrefsStore } from '../../src/lib/prefs/index.js';
import { memoryStorage } from '../helpers/memory-storage';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';
import { renderWithProviders } from '../helpers/render';

setupJellyfinApi();

const USER_ID = 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f';
const SORT: MediaGridSort = { sortBy: ['SortName'], sortOrder: 'Ascending' };
const ROUTE = getMediaGridRoute('musicvideos')!;

function musicVideo(index: number, overrides: Partial<BaseItemDto> = {}): BaseItemDto {
	return {
		Id: `video-${index}`,
		Name: `Clip ${index}`,
		Type: 'MusicVideo',
		MediaType: 'Video',
		ProductionYear: 2000 + index,
		RunTimeTicks: 2400000000,
		ImageTags: { Primary: `clip-tag-${index}` },
		PrimaryImageAspectRatio: 16 / 9,
		...overrides
	};
}

function client() {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'musicvideos-token',
		deviceInfo: { id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', name: 'Bun test' },
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

function serve(items: BaseItemDto[], requests: URL[]): void {
	server.use(
		http.get(`${JELLYFIN_ORIGIN}/Items`, ({ request }) => {
			const url = new URL(request.url);
			requests.push(url);
			const startIndex = Number(url.searchParams.get('startIndex') ?? '0');
			const limit = Number(url.searchParams.get('limit') ?? '100');
			return HttpResponse.json({
				Items: items.slice(startIndex, startIndex + limit),
				TotalRecordCount: items.length,
				StartIndex: startIndex
			});
		})
	);
}

function renderPage(
	onPlaybackRequest?: (request: PlaybackRequest) => void,
	storage = memoryStorage()
) {
	return renderWithProviders(MediaGridPage, {
		props: {
			routeId: 'musicvideos',
			client: client(),
			userId: USER_ID,
			prefs: createPrefsStore({ storage, userId: USER_ID }),
			storage,
			onPlaybackRequest
		}
	});
}

describe('route clips musicaux — paramètres de la référence', () => {
	it('déclare IncludeItemTypes=MusicVideo, récursif, forme auto et lecture', () => {
		expect(MEDIA_GRID_ROUTES.musicvideos).toMatchObject({
			id: 'musicvideos',
			titleKey: 'MusicVideos',
			viewType: 'musicvideos',
			includeItemTypes: ['MusicVideo'],
			recursive: true,
			defaultSortBy: ['SortName'],
			shape: 'square',
			autoShape: true,
			playable: true
		});
	});

	it('construit exactement la requête getItems de la référence', () => {
		const request = buildMediaGridRequest(ROUTE, USER_ID, SORT, 200);

		expect(request).toMatchObject({
			userId: USER_ID,
			recursive: true,
			includeItemTypes: ['MusicVideo'],
			fields: ['MediaSourceCount', 'PrimaryImageAspectRatio'],
			imageTypeLimit: 1,
			enableImageTypes: ['Primary', 'Backdrop'],
			sortBy: ['SortName'],
			sortOrder: ['Ascending'],
			limit: 100,
			startIndex: 200
		});
		expect(request).not.toHaveProperty('parentId');
		expect(request).not.toHaveProperty('enableTotalRecordCount');
	});

	it('reprend les neuf tris vidéos de la référence, dans l’ordre', () => {
		expect(getMediaGridSortOptions(ROUTE).map((option) => option.labelKey)).toEqual([
			'Name',
			'OptionRandom',
			'OptionCommunityRating',
			'OptionDateAdded',
			'OptionDatePlayed',
			'OptionParentalRating',
			'OptionPlayCount',
			'OptionReleaseDate',
			'Runtime'
		]);
		expect(sortOptionId(['DatePlayed', 'SortName'], getMediaGridSortOptions(ROUTE))).toBe(
			'datePlayed'
		);
		expect(sortOptionId(['Runtime', 'SortName'], getMediaGridSortOptions(ROUTE))).toBe('runtime');
	});
});

describe('forme automatique des cartes (CardShape.Auto de la référence)', () => {
	it('choisit 16:9, carré ou portrait selon la médiane des ratios', () => {
		expect(autoCardShape([musicVideo(0)])).toBe('backdrop');
		expect(autoCardShape([musicVideo(0, { PrimaryImageAspectRatio: 0.67 })])).toBe('portrait');
		expect(autoCardShape([musicVideo(0, { PrimaryImageAspectRatio: 1 })])).toBe('square');
	});

	it('utilise la médiane puis retombe sur le carré sans ratio', () => {
		const items = [
			musicVideo(0, { PrimaryImageAspectRatio: 1 }),
			musicVideo(1, { PrimaryImageAspectRatio: 16 / 9 }),
			musicVideo(2, { PrimaryImageAspectRatio: 16 / 9 }),
			musicVideo(3, { PrimaryImageAspectRatio: undefined })
		];

		expect(autoCardShape(items)).toBe('backdrop');
		expect(autoCardShape([musicVideo(0, { PrimaryImageAspectRatio: undefined })])).toBe('square');
		expect(autoCardShape([])).toBe('square');
	});
});

describe('page clips musicaux', () => {
	it('titre, cartes vers #/details et paramètres getItems', async () => {
		const requests: URL[] = [];
		serve([musicVideo(0), musicVideo(1)], requests);

		const view = await renderPage();

		expect(
			await view.findByRole('heading', { level: 1, name: 'Clips musicaux' })
		).toBeInTheDocument();
		const cards = await view.findAllByTestId('home-card');
		expect(cards).toHaveLength(2);
		expect(cards[0]).toHaveAttribute('href', '#/details?id=video-0');

		const request = requests[0]!;
		expect(request.searchParams.getAll('includeItemTypes')).toEqual(['MusicVideo']);
		expect(request.searchParams.get('recursive')).toBe('true');
		expect(request.searchParams.getAll('fields')).toEqual([
			'MediaSourceCount',
			'PrimaryImageAspectRatio'
		]);
		expect(request.searchParams.getAll('enableImageTypes')).toEqual(['Primary', 'Backdrop']);
		expect(request.searchParams.getAll('sortBy')).toEqual(['SortName']);
		expect(request.searchParams.getAll('sortOrder')).toEqual(['Ascending']);
		expect(request.searchParams.get('limit')).toBe('100');
		expect(request.searchParams.get('startIndex')).toBe('0');
		expect(request.searchParams.get('userId')).toBe(USER_ID);
		expect(request.searchParams.get('parentId')).toBeNull();
	});

	it('applique la forme médiane aux cartes chargées', async () => {
		serve([musicVideo(0), musicVideo(1)], []);
		const view = await renderPage();
		await view.findAllByTestId('home-card');

		const art = view.container.querySelector('.card-art');
		expect(art).not.toHaveClass('square');
		expect(art).not.toHaveClass('portrait');
	});

	it('pagine par 100 avec le store de la route, sans doublon', async () => {
		const items = Array.from({ length: 150 }, (_, index) => musicVideo(index));
		const requests: URL[] = [];
		serve(items, requests);

		const store = createMediaGridStore({
			client: client(),
			userId: USER_ID,
			query: ROUTE,
			initialSort: SORT
		});

		await store.load();
		expect(store.items).toHaveLength(100);
		await store.loadMore();
		expect(store.items).toHaveLength(150);
		expect(new Set(store.items.map((item) => item.Id)).size).toBe(150);
		expect(requests.map((url) => url.searchParams.get('startIndex'))).toEqual(['0', '100']);
		expect(requests[1]!.searchParams.getAll('includeItemTypes')).toEqual(['MusicVideo']);
	});

	it('affiche l’état vide puis l’erreur avec nouvelle tentative', async () => {
		serve([], []);
		const empty = await renderPage();
		expect(
			await empty.findByRole('heading', {
				level: 2,
				name: "Aucun article n'est actuellement disponible."
			})
		).toBeInTheDocument();

		let calls = 0;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items`, () => {
				calls += 1;
				if (calls === 1) return HttpResponse.json({ message: 'boom' }, { status: 500 });
				return HttpResponse.json({ Items: [musicVideo(0)], TotalRecordCount: 1 });
			})
		);

		const failed = await renderPage();
		expect(await failed.findByRole('alert')).toBeInTheDocument();
		await fireEvent.click(failed.getByRole('button', { name: /réessayer/i }));
		expect(await failed.findByTestId('home-card')).toBeInTheDocument();
	});

	it('change le tri vers Date de lecture et persiste la préférence de la route', async () => {
		const requests: URL[] = [];
		serve([musicVideo(0)], requests);
		const storage = memoryStorage();
		const view = await renderPage(undefined, storage);
		await view.findAllByTestId('home-card');

		const select = view.getByRole('combobox', { name: 'Trier' });
		expect([...select.querySelectorAll('option')].map((option) => option.textContent)).toEqual([
			'Nom',
			'Aléatoire',
			'Note de la communauté',
			"Date d'ajout",
			'Date de lecture',
			'Classification parentale',
			'Nombre de lectures',
			'Date de sortie',
			'Durée'
		]);

		await fireEvent.change(select, { target: { value: 'datePlayed' } });

		await waitFor(() => expect(requests).toHaveLength(2));
		expect(requests.at(-1)!.searchParams.getAll('sortBy')).toEqual(['DatePlayed', 'SortName']);
		expect(JSON.parse(storage.getItem('musicvideos - null') ?? '{}')).toEqual({
			SortBy: ['DatePlayed', 'SortName'],
			SortOrder: 'Ascending'
		});
	});

	it('Tout lire prépare un PlaybackRequest de la bibliothèque, sans lecteur', async () => {
		const onPlaybackRequest = vi.fn();
		serve([musicVideo(0), musicVideo(1)], []);
		const view = await renderPage(onPlaybackRequest);
		await view.findAllByTestId('home-card');

		await fireEvent.click(view.getByRole('button', { name: 'Tout lire' }));

		expect(onPlaybackRequest).toHaveBeenCalledWith({
			source: 'library',
			itemIds: ['video-0', 'video-1'],
			startIndex: 0,
			shuffle: false
		});
		expect(await view.findByText(/File de lecture prête/)).toBeInTheDocument();
	});

	it('Lecture aléatoire marque la file comme mélangée sans perdre d’ID', async () => {
		const onPlaybackRequest = vi.fn();
		serve([musicVideo(0), musicVideo(1), musicVideo(2)], []);
		const view = await renderPage(onPlaybackRequest);
		await view.findAllByTestId('home-card');

		await fireEvent.click(view.getByRole('button', { name: 'Lecture aléatoire' }));

		const request = onPlaybackRequest.mock.calls[0]![0] as PlaybackRequest;
		expect(request.shuffle).toBe(true);
		expect(request.source).toBe('library');
		expect(new Set(request.itemIds)).toEqual(new Set(['video-0', 'video-1', 'video-2']));
	});
});

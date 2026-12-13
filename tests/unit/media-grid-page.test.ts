import { describe, expect, it } from 'bun:test';
import { fireEvent, waitFor } from '@testing-library/svelte';
import { http, HttpResponse } from 'msw';

import { createJellyfinApiClient, type BaseItemDto } from '../../src/lib/api/index.js';
import MediaGridPage from '../../src/lib/media-grid/MediaGridPage.svelte';
import { createPrefsStore } from '../../src/lib/prefs/index.js';
import { memoryStorage } from '../helpers/memory-storage';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';
import { renderWithProviders } from '../helpers/render';

setupJellyfinApi();

const USER_ID = 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f';

function client() {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'grid-token',
		deviceInfo: { id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', name: 'Bun test' },
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

function items(count: number): BaseItemDto[] {
	return Array.from({ length: count }, (_, index) => ({
		Id: `movie-${index}`,
		Name: `Film ${index}`,
		Type: 'Movie',
		MediaType: 'Video',
		ProductionYear: 2020,
		ImageTags: { Primary: `tag-${index}` }
	}));
}

function serve(pageItems: BaseItemDto[], requests: URL[]): void {
	server.use(
		http.get(`${JELLYFIN_ORIGIN}/Items`, ({ request }) => {
			const url = new URL(request.url);
			requests.push(url);
			const startIndex = Number(url.searchParams.get('startIndex') ?? '0');
			return HttpResponse.json({
				Items: pageItems.slice(startIndex, startIndex + 100),
				TotalRecordCount: pageItems.length,
				StartIndex: startIndex
			});
		})
	);
}

function renderPage(
	routeId: 'movies' | 'mixed' | 'homevideos' | 'tv' | 'boxsets',
	storage = memoryStorage()
) {
	return renderWithProviders(MediaGridPage, {
		props: {
			routeId,
			client: client(),
			userId: USER_ID,
			prefs: createPrefsStore({ storage, userId: USER_ID }),
			storage
		}
	});
}

describe('page de grille', () => {
	it('Films : titre, cartes vers #/details et paramètres getItems', async () => {
		const requests: URL[] = [];
		serve(items(3), requests);
		const view = await renderPage('movies');

		expect(await view.findByRole('heading', { level: 1, name: 'Films' })).toBeInTheDocument();
		const cards = await view.findAllByTestId('home-card');
		expect(cards).toHaveLength(3);
		expect(cards[0]).toHaveAttribute('href', '#/details?id=movie-0');

		expect(requests[0]!.searchParams.getAll('includeItemTypes').join(',')).toBe('Movie');
		expect(requests[0]!.searchParams.get('recursive')).toBe('true');
		expect(requests[0]!.searchParams.get('limit')).toBe('100');
	});

	it('Coffrets : titre, cartes vers #/details et paramètres BoxSet de la référence', async () => {
		const requests: URL[] = [];
		serve(
			[
				{
					Id: 'boxset-1',
					Name: 'The Matrix Collection',
					Type: 'BoxSet',
					IsFolder: true,
					ImageTags: { Primary: 'boxset-tag' }
				}
			],
			requests
		);
		const view = await renderPage('boxsets');

		expect(await view.findByRole('heading', { level: 1, name: 'Collections' })).toBeInTheDocument();
		const cards = await view.findAllByTestId('home-card');
		expect(cards).toHaveLength(1);
		expect(cards[0]).toHaveAttribute('href', '#/details?id=boxset-1');

		const request = requests[0]!;
		expect(request.searchParams.getAll('includeItemTypes').join(',')).toBe('BoxSet');
		expect(request.searchParams.get('recursive')).toBe('true');
		expect(request.searchParams.getAll('fields').join(',')).toBe(
			'MediaSourceCount,PrimaryImageAspectRatio'
		);
		expect(request.searchParams.getAll('enableImageTypes').join(',')).toBe('Primary,Backdrop');
		expect(request.searchParams.getAll('sortBy').join(',')).toBe('SortName');
		expect(request.searchParams.getAll('sortOrder').join(',')).toBe('Ascending');
		expect(request.searchParams.get('limit')).toBe('100');
	});

	it('Mixte et Vidéos personnelles utilisent les types de leur onglet', async () => {
		const mixedRequests: URL[] = [];
		serve(items(1), mixedRequests);
		const mixed = await renderPage('mixed');
		expect(
			await mixed.findByRole('heading', { level: 1, name: 'Films et séries mélangés' })
		).toBeInTheDocument();
		await mixed.findAllByTestId('home-card');
		expect(mixedRequests[0]!.searchParams.getAll('includeItemTypes').join(',')).toBe(
			'Movie,Series'
		);

		const videoRequests: URL[] = [];
		serve(items(1), videoRequests);
		const videos = await renderPage('homevideos');
		expect(await videos.findByRole('heading', { level: 1, name: 'Vidéos' })).toBeInTheDocument();
		await videos.findAllByTestId('home-card');
		expect(videoRequests[0]!.searchParams.getAll('includeItemTypes').join(',')).toBe('Video');
	});

	it('Séries : titre, cartes vers #/details et paramètres getItems de la référence', async () => {
		const requests: URL[] = [];
		serve(
			[
				{
					Id: 'series-1',
					Name: 'Severance',
					Type: 'Series',
					MediaType: 'Video',
					ProductionYear: 2022,
					ImageTags: { Primary: 'series-tag' }
				}
			],
			requests
		);
		const view = await renderPage('tv');

		expect(await view.findByRole('heading', { level: 1, name: 'Séries' })).toBeInTheDocument();
		const cards = await view.findAllByTestId('home-card');
		expect(cards).toHaveLength(1);
		expect(cards[0]).toHaveAttribute('href', '#/details?id=series-1');

		const request = requests[0]!;
		expect(request.searchParams.getAll('includeItemTypes').join(',')).toBe('Series');
		expect(request.searchParams.get('recursive')).toBe('true');
		expect(request.searchParams.getAll('fields').join(',')).toBe(
			'MediaSourceCount,PrimaryImageAspectRatio'
		);
		expect(request.searchParams.getAll('enableImageTypes').join(',')).toBe('Primary,Backdrop');
		expect(request.searchParams.getAll('sortBy').join(',')).toBe('SortName');
		expect(request.searchParams.getAll('sortOrder').join(',')).toBe('Ascending');
		expect(request.searchParams.get('limit')).toBe('100');
	});

	it('bibliothèque sans série : état vide explicite', async () => {
		const requests: URL[] = [];
		serve([], requests);
		const view = await renderPage('tv');

		expect(
			await view.findByRole('heading', {
				level: 2,
				name: "Aucun article n'est actuellement disponible."
			})
		).toBeInTheDocument();
	});

	it('change le tri, recharge à StartIndex 0 et persiste la préférence', async () => {
		const requests: URL[] = [];
		serve(items(3), requests);
		const storage = memoryStorage();
		const view = await renderPage('movies', storage);
		await view.findAllByTestId('home-card');

		const select = view.getByRole('combobox', { name: 'Trier' });
		await fireEvent.change(select, { target: { value: 'dateAdded' } });

		await waitFor(() => expect(requests).toHaveLength(2));
		const last = requests.at(-1)!;
		expect(last.searchParams.get('startIndex')).toBe('0');
		expect(last.searchParams.getAll('sortBy').join(',')).toBe('DateCreated,SortName');
		expect(JSON.parse(storage.getItem('movies - null') ?? '{}')).toEqual({
			SortBy: ['DateCreated', 'SortName'],
			SortOrder: 'Ascending'
		});
	});

	it('bascule l’ordre croissant / décroissant', async () => {
		const requests: URL[] = [];
		serve(items(3), requests);
		const view = await renderPage('movies');
		await view.findAllByTestId('home-card');

		await fireEvent.click(view.getByRole('button', { name: /croissant/i }));

		await waitFor(() =>
			expect(requests.at(-1)!.searchParams.getAll('sortOrder').join(',')).toBe('Descending')
		);
		expect(view.getByRole('button', { name: /décroissant/i })).toBeInTheDocument();
	});

	it('affiche l’état vide', async () => {
		const requests: URL[] = [];
		serve([], requests);
		const view = await renderPage('movies');

		expect(
			await view.findByRole('heading', { level: 2, name: "Aucun article n'est actuellement disponible." })
		).toBeInTheDocument();
	});

	it('réserve la géométrie avec un squelette pendant le chargement', async () => {
		let release: () => void = () => {};
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items`, async () => {
				await gate;
				return HttpResponse.json({ Items: [], TotalRecordCount: 0, StartIndex: 0 });
			})
		);

		const view = await renderPage('movies');
		expect(await view.findAllByTestId('media-grid-skeleton')).not.toHaveLength(0);

		release();
		await view.findByRole('heading', { level: 2, name: "Aucun article n'est actuellement disponible." });
		expect(view.queryAllByTestId('media-grid-skeleton')).toHaveLength(0);
	});
});

describe('état de pagination', () => {
	it('affiche « 1-N sur total » quand le serveur donne le total', async () => {
		const requests: URL[] = [];
		serve(items(298), requests);

		const view = await renderPage('movies');
		const range = await view.findByTestId('media-grid-range');

		expect(range.textContent?.replace(/\s+/g, ' ').trim()).toBe('1-100 sur 298');
	});

	it('ne montre pas d’état tant que le total est inconnu', async () => {
		const view = await renderWithProviders(MediaGridPage, {
			props: {
				routeId: 'movies',
				client: client(),
				userId: USER_ID,
				prefs: createPrefsStore({ storage: memoryStorage(), userId: USER_ID }),
				storage: memoryStorage()
			}
		});

		// Le squelette est là, le compteur non (total en attente).
		await view.findByTestId('media-grid-page');
		expect(view.queryByTestId('media-grid-range')).toBeNull();
	});
});

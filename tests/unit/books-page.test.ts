import { describe, expect, it } from 'bun:test';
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
		accessToken: 'books-token',
		deviceInfo: { id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', name: 'Bun test' },
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

const books: BaseItemDto[] = [
	{
		Id: 'book-1',
		Name: 'Le Petit Serveur',
		Type: 'Book',
		MediaType: 'Book',
		ProductionYear: 2026,
		ImageTags: { Primary: 'book-tag-1' }
	},
	{
		Id: 'book-2',
		Name: 'La Bibliothèque',
		Type: 'Book',
		MediaType: 'Book',
		ProductionYear: 2025,
		ImageTags: { Primary: 'book-tag-2' }
	}
];

function renderPage(storage = memoryStorage()) {
	return renderWithProviders(MediaGridPage, {
		props: {
			routeId: 'books',
			client: client(),
			userId: USER_ID,
			prefs: createPrefsStore({ storage, userId: USER_ID }),
			storage
		}
	});
}

describe('page de bibliothèque des livres', () => {
	it('titre, cartes vers la fiche et paramètres getItems', async () => {
		const requests: URL[] = [];

		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items`, ({ request }) => {
				const url = new URL(request.url);
				requests.push(url);
				return HttpResponse.json({ Items: books, TotalRecordCount: books.length, StartIndex: 0 });
			})
		);

		const view = await renderPage();

		expect(await view.findByRole('heading', { level: 1, name: 'Livres' })).toBeInTheDocument();
		const cards = await view.findAllByTestId('home-card');
		expect(cards).toHaveLength(2);
		expect(cards[0]).toHaveAttribute('href', '#/details?id=book-1');
		expect(view.getByText('Le Petit Serveur')).toBeInTheDocument();

		expect(requests).toHaveLength(1);
		expect(requests[0]!.searchParams.getAll('includeItemTypes').join(',')).toBe(
			'Book,AudioBook'
		);
		expect(requests[0]!.searchParams.get('recursive')).toBe('true');
		expect(requests[0]!.searchParams.get('limit')).toBe('100');
	});

	it('une bibliothèque vide affiche l’état vide, pas une grille cassée', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items`, () =>
				HttpResponse.json({ Items: [], TotalRecordCount: 0, StartIndex: 0 })
			)
		);

		const view = await renderPage();

		expect(
			await view.findByText("Aucun article n'est actuellement disponible.")
		).toBeInTheDocument();
		expect(view.queryAllByTestId('home-card')).toHaveLength(0);
	});
});

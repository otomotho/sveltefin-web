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
		accessToken: 'playlists-token',
		deviceInfo: { id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', name: 'Bun test' },
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

function playlists(): BaseItemDto[] {
	return [
		{
			Id: 'playlist-1',
			Name: 'Soirée film',
			Type: 'Playlist',
			MediaType: 'Video',
			ChildCount: 3,
			ImageTags: { Primary: 'playlist-tag-1' }
		},
		{
			Id: 'playlist-2',
			Name: 'Jazz du matin',
			Type: 'Playlist',
			MediaType: 'Audio',
			ChildCount: 12,
			ImageTags: { Primary: 'playlist-tag-2' }
		}
	];
}

function serve(items: BaseItemDto[], requests: URL[]): void {
	server.use(
		http.get(`${JELLYFIN_ORIGIN}/Items`, ({ request }) => {
			const url = new URL(request.url);
			requests.push(url);
			return HttpResponse.json({
				Items: items,
				TotalRecordCount: items.length,
				StartIndex: 0
			});
		})
	);
}

function renderPage(storage = memoryStorage()) {
	return renderWithProviders(MediaGridPage, {
		props: {
			routeId: 'playlists',
			client: client(),
			userId: USER_ID,
			prefs: createPrefsStore({ storage, userId: USER_ID }),
			storage
		}
	});
}

describe('page listes de lecture', () => {
	it('liste les playlists avec les paramètres de la référence', async () => {
		const requests: URL[] = [];
		serve(playlists(), requests);
		const view = await renderPage();

		expect(
			await view.findByRole('heading', { level: 1, name: 'Listes de lecture' })
		).toBeInTheDocument();

		const cards = await view.findAllByTestId('home-card');
		expect(cards).toHaveLength(2);
		expect(cards[0]).toHaveAttribute('href', '#/details?id=playlist-1');
		expect(cards[1]).toHaveAttribute('href', '#/details?id=playlist-2');

		const request = requests[0]!;
		expect(request.searchParams.getAll('includeItemTypes')).toEqual(['Playlist']);
		expect(request.searchParams.get('recursive')).toBe('true');
		expect(request.searchParams.get('userId')).toBe(USER_ID);
		expect(request.searchParams.getAll('fields')).toEqual([
			'MediaSourceCount',
			'PrimaryImageAspectRatio'
		]);
		expect(request.searchParams.getAll('enableImageTypes')).toEqual(['Primary', 'Backdrop']);
		expect(request.searchParams.getAll('sortBy')).toEqual(['SortName']);
		expect(request.searchParams.getAll('sortOrder')).toEqual(['Ascending']);
		expect(request.searchParams.get('limit')).toBe('100');
		expect(request.searchParams.get('startIndex')).toBe('0');
	});

	it('bibliothèque sans playlist : état vide explicite', async () => {
		const requests: URL[] = [];
		serve([], requests);
		const view = await renderPage();

		expect(
			await view.findByText("Aucun article n'est actuellement disponible.")
		).toBeInTheDocument();
	});
});

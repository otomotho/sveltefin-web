import { describe, expect, it } from 'bun:test';
import { fireEvent } from '@testing-library/svelte';
import { http, HttpResponse } from 'msw';

import type { BaseItemDto, BaseItemDtoQueryResult } from '../../src/lib/api/index.js';
import { createJellyfinApiClient } from '../../src/lib/api/index.js';
import DetailsPage from '../../src/lib/details/DetailsPage.svelte';
import type { PlaybackRequest } from '../../src/lib/music/playback.js';
import { makeItem } from '../factories';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';
import { renderWithProviders } from '../helpers/render';

setupJellyfinApi();

const USER_ID = 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f';
const PLAYLIST_ID = 'playlist-1';

// Une playlist n'a pas de `MediaType` côté serveur : c'est ce qui la distingue
// de ses éléments pour `canMarkPlayed`.
const playlist: BaseItemDto = {
	...makeItem({
		Name: 'Soirée mixte',
		Id: PLAYLIST_ID,
		Type: 'Playlist',
		ChildCount: 3,
		Overview: 'Un film, un morceau et un épisode.',
		ImageTags: { Primary: 'playlist-poster' }
	}),
	MediaType: undefined
};

const items: BaseItemDto[] = [
	makeItem({
		Id: 'v-zulu',
		Name: 'Zulu',
		Type: 'Movie',
		MediaType: 'Video',
		RunTimeTicks: 54000000000
	}),
	makeItem({
		Id: 'a-alpha',
		Name: 'Alpha',
		Type: 'Audio',
		MediaType: 'Audio',
		Album: 'Premier album',
		AlbumArtist: 'Artiste',
		RunTimeTicks: 2100000000
	}),
	makeItem({
		Id: 'e-mike',
		Name: 'Mike',
		Type: 'Episode',
		MediaType: 'Video',
		SeriesName: 'Une série',
		RunTimeTicks: 18000000000
	})
];

function client() {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'playlists-token',
		deviceInfo: { id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', name: 'Bun test' },
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

function query(list: BaseItemDto[]): BaseItemDtoQueryResult {
	return { Items: list, TotalRecordCount: list.length, StartIndex: 0 };
}

function servePlaylist(list: BaseItemDto[], requests: URL[]): void {
	server.use(
		http.get(`${JELLYFIN_ORIGIN}/Items/${PLAYLIST_ID}`, () => HttpResponse.json(playlist)),
		http.get(`${JELLYFIN_ORIGIN}/Playlists/${PLAYLIST_ID}/Items`, ({ request }) => {
			requests.push(new URL(request.url));
			return HttpResponse.json(query(list));
		})
	);
}

async function renderDetails(spy: (request: PlaybackRequest) => void = () => {}) {
	return renderWithProviders(DetailsPage, {
		props: {
			itemId: PLAYLIST_ID,
			client: client(),
			userId: USER_ID,
			onPlaybackRequest: spy
		}
	});
}

describe('page détails — playlist', () => {
	it('charge les éléments via /Playlists/{id}/Items et conserve l’ordre exact', async () => {
		const requests: URL[] = [];
		servePlaylist(items, requests);
		const view = await renderDetails();

		expect(
			await view.findByRole('heading', { level: 1, name: 'Soirée mixte' })
		).toBeInTheDocument();
		expect(view.getByRole('heading', { level: 2, name: 'Éléments' })).toBeInTheDocument();

		const rows = await view.findAllByTestId('playlist-item');
		expect(rows.map((row) => row.textContent)).toEqual([
			expect.stringContaining('Zulu'),
			expect.stringContaining('Alpha'),
			expect.stringContaining('Mike')
		]);

		const request = requests[0]!;
		expect(request.pathname).toBe(`/Playlists/${PLAYLIST_ID}/Items`);
		expect(request.searchParams.get('userId')).toBe(USER_ID);
		expect(request.searchParams.getAll('fields')).toEqual([
			'PrimaryImageAspectRatio',
			'MediaSourceCount',
			'Chapters',
			'Trickplay'
		]);
		expect(request.searchParams.getAll('enableImageTypes')).toEqual([
			'Primary',
			'Backdrop',
			'Banner',
			'Thumb'
		]);
	});

	it('« Lire » produit une file depuis le premier élément', async () => {
		servePlaylist(items, []);
		const requests: PlaybackRequest[] = [];
		const view = await renderDetails((request) => requests.push(request));

		await view.findAllByTestId('playlist-item');
		await fireEvent.click(view.getByRole('button', { name: 'Lire' }));

		expect(requests).toEqual([
			{
				itemIds: ['v-zulu', 'a-alpha', 'e-mike'],
				startIndex: 0,
				shuffle: false,
				source: 'playlist'
			}
		]);
		expect(await view.findByTestId('playlist-queue-message')).toHaveAttribute(
			'data-start-index',
			'0'
		);
	});

	it('lire depuis un élément démarre au bon index', async () => {
		servePlaylist(items, []);
		const requests: PlaybackRequest[] = [];
		const view = await renderDetails((request) => requests.push(request));

		await view.findAllByTestId('playlist-item');
		const playButtons = view.getAllByRole('button', { name: "Tout lire à partir d'ici" });
		expect(playButtons).toHaveLength(3);
		await fireEvent.click(playButtons[2]!);

		expect(requests.at(-1)).toMatchObject({
			itemIds: ['v-zulu', 'a-alpha', 'e-mike'],
			startIndex: 2,
			source: 'playlist'
		});
	});

	it('playlist vide : message explicite, aucun écran blanc', async () => {
		servePlaylist([], []);
		const view = await renderDetails();

		expect(
			await view.findByRole('heading', { level: 1, name: 'Soirée mixte' })
		).toBeInTheDocument();
		expect(view.queryAllByTestId('playlist-item')).toHaveLength(0);
		expect(
			await view.findByText("Aucun article n'est actuellement disponible.")
		).toBeInTheDocument();
	});

	it('éléments inaccessibles : erreur locale, la page reste affichée', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items/${PLAYLIST_ID}`, () => HttpResponse.json(playlist)),
			http.get(`${JELLYFIN_ORIGIN}/Playlists/${PLAYLIST_ID}/Items`, () =>
				HttpResponse.json({ message: 'missing' }, { status: 404 })
			)
		);

		const view = await renderDetails();

		expect(
			await view.findByRole('heading', { level: 1, name: 'Soirée mixte' })
		).toBeInTheDocument();
		expect(await view.findByRole('alert')).toBeInTheDocument();
	});

	it('playlist supprimée entre la liste et le détail : erreur propre, pas d’écran blanc', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items/${PLAYLIST_ID}`, () =>
				HttpResponse.json({ message: 'missing' }, { status: 404 })
			)
		);

		const view = await renderDetails();

		expect(await view.findByRole('alert')).toBeInTheDocument();
		expect(view.queryByTestId('playlist-item')).not.toBeInTheDocument();
	});

	it('sans synopsis, le bloc overview disparaît (héro partagé)', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items/${PLAYLIST_ID}`, () =>
				HttpResponse.json({ ...playlist, Overview: undefined })
			),
			http.get(`${JELLYFIN_ORIGIN}/Playlists/${PLAYLIST_ID}/Items`, () =>
				HttpResponse.json(query([]))
			)
		);

		const view = await renderDetails();

		expect(
			await view.findByRole('heading', { level: 1, name: 'Soirée mixte' })
		).toBeInTheDocument();
		expect(view.queryByRole('heading', { name: 'Synopsis' })).not.toBeInTheDocument();
		expect(view.queryByText('Aucun synopsis.')).not.toBeInTheDocument();
	});

	it('playlist : favori conservé, « Marquer comme vu » masqué (canMarkPlayed)', async () => {
		servePlaylist(items, []);
		const view = await renderDetails();

		await view.findAllByTestId('playlist-item');
		await fireEvent.click(view.getByTestId('details-more'));

		expect(view.getByRole('button', { name: 'Ajouter aux favoris' })).toBeInTheDocument();
		expect(view.queryByRole('button', { name: 'Marquer comme vu' })).not.toBeInTheDocument();
	});
});

import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import { createJellyfinApiClient, type BaseItemDto } from '../../src/lib/api/index.js';
import DetailsPage from '../../src/lib/details/DetailsPage.svelte';
import { makeItem } from '../factories';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';
import { renderWithProviders } from '../helpers/render';

setupJellyfinApi();

const USER_ID = 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f';
const SERIES_ID = 'series-1';
const SEASON_ID = 'season-1';
const EPISODE_ID = 'episode-1';

const series: BaseItemDto = makeItem({
	Name: 'Severance',
	Id: SERIES_ID,
	Type: 'Series',
	ImageTags: { Primary: 'series-tag' },
	BackdropImageTags: ['series-backdrop']
});

const season: BaseItemDto = makeItem({
	Name: 'Saison 1',
	Id: SEASON_ID,
	Type: 'Season',
	SeriesId: SERIES_ID,
	SeriesName: 'Severance',
	IndexNumber: 1,
	ImageTags: {}
});

const episode: BaseItemDto = makeItem({
	Name: 'Good News About Hell',
	Id: EPISODE_ID,
	Type: 'Episode',
	SeriesId: SERIES_ID,
	SeriesName: 'Severance',
	SeasonId: SEASON_ID,
	SeasonName: 'Saison 1',
	ParentIndexNumber: 1,
	IndexNumber: 1,
	RunTimeTicks: 33_000_000_000,
	ImageTags: {},
	UserData: { PlayedPercentage: 38, Played: false }
});

const unairedEpisode: BaseItemDto = makeItem({
	Name: 'Hell of a Week',
	Id: 'episode-2',
	Type: 'Episode',
	SeriesId: SERIES_ID,
	SeriesName: 'Severance',
	SeasonId: SEASON_ID,
	SeasonName: 'Saison 1',
	ParentIndexNumber: 1,
	IndexNumber: 2,
	PremiereDate: '2999-01-01T00:00:00.0000000Z',
	ImageTags: {}
});

function client() {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'shows-token',
		deviceInfo: { id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', name: 'Bun test' },
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

function query(items: BaseItemDto[]) {
	return { Items: items, TotalRecordCount: items.length, StartIndex: 0 };
}

function serveDetails(item: BaseItemDto): void {
	server.use(
		http.get(`${JELLYFIN_ORIGIN}/Items/${item.Id}`, () => HttpResponse.json(item)),
		http.get(`${JELLYFIN_ORIGIN}/Items/${item.Id}/Similar`, () =>
			HttpResponse.json(query([]))
		),
		http.get(`${JELLYFIN_ORIGIN}/Shows/NextUp`, () => HttpResponse.json(query([]))),
		http.get(`${JELLYFIN_ORIGIN}/Shows/${SERIES_ID}/Seasons`, () =>
			HttpResponse.json(query([season]))
		),
		http.get(`${JELLYFIN_ORIGIN}/Shows/${SERIES_ID}/Episodes`, () =>
			HttpResponse.json(query([episode, unairedEpisode]))
		)
	);
}

describe('navigation séries — grille → série → saison → épisode', () => {
	it('une carte de la grille mène à la page série', async () => {
		// La carte #/tv pointe vers `#/details?id=<série>` (cf. page de grille) ;
		// ici on vérifie que ce même href charge bien la page série.
		serveDetails(series);
		const view = await renderWithProviders(DetailsPage, {
			props: { itemId: SERIES_ID, client: client(), userId: USER_ID }
		});

		expect(
			await view.findByRole('heading', { level: 1, name: 'Severance' })
		).toBeInTheDocument();
		expect(view.getByTestId('details-page')).toBeInTheDocument();
	});

	it('la page série affiche les saisons, qui mènent à la page saison', async () => {
		serveDetails(series);
		const view = await renderWithProviders(DetailsPage, {
			props: { itemId: SERIES_ID, client: client(), userId: USER_ID }
		});

		// Le nom apparaît deux fois (placeholder d'affiche + titre de carte), comme
		// dans la référence : le rôle accessible concatène les deux.
		const seasonLink = await view.findByRole('link', { name: /Saison 1/ });
		expect(seasonLink).toHaveAttribute('href', `#/details?id=${SEASON_ID}`);
	});

	it('la page saison affiche les épisodes, qui mènent à la page épisode', async () => {
		serveDetails(season);
		const view = await renderWithProviders(DetailsPage, {
			props: { itemId: SEASON_ID, client: client(), userId: USER_ID }
		});

		expect(
			await view.findByRole('heading', { level: 1, name: 'Saison 1' })
		).toBeInTheDocument();
		// Le hero s'affiche dès l'item ; les épisodes arrivent ensuite.
		expect(await view.findByRole('link', { name: 'Good News About Hell' })).toHaveAttribute(
			'href',
			`#/details?id=${EPISODE_ID}`
		);
		// Un épisode dont la première diffusion est future est signalé comme tel.
		expect(view.getByText('À venir')).toBeInTheDocument();
	});

	it('la page épisode relie la série et la saison parentes', async () => {
		serveDetails(episode);
		const view = await renderWithProviders(DetailsPage, {
			props: { itemId: EPISODE_ID, client: client(), userId: USER_ID }
		});

		expect(
			await view.findByRole('heading', { level: 1, name: 'Good News About Hell' })
		).toBeInTheDocument();
		expect(view.getByRole('link', { name: 'Severance' })).toHaveAttribute(
			'href',
			`#/details?id=${SERIES_ID}`
		);
		expect(view.getAllByText('S1:E1').length).toBeGreaterThan(0);
	});
});

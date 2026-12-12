import { afterEach, describe, expect, it, spyOn } from 'bun:test';
import { fireEvent, waitFor } from '@testing-library/svelte';
import { http, HttpResponse } from 'msw';

import type { BaseItemDto } from '../../src/lib/api/index.js';
import { createJellyfinApiClient } from '../../src/lib/api/index.js';
import DetailsPage from '../../src/lib/details/DetailsPage.svelte';
import { getAudioEngine } from '../../src/lib/playback/audio-engine.svelte.js';
import { builtinPlugins } from '../../src/lib/plugins/index.js';
import { setPluginConfig, resetPlugins } from '../../src/lib/plugins/runtime.svelte.js';
import { makeItem, makePlaybackInfo } from '../factories';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';
import { renderWithProviders } from '../helpers/render';

setupJellyfinApi();
afterEach(() => resetPlugins());

const USER_ID = 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f';

function mediaSources() {
	const source = makePlaybackInfo().MediaSources?.[0];
	return [
		{
			...source,
			MediaStreams: [
				...(source?.MediaStreams ?? []).map((stream) =>
					stream.Type === 'Audio'
						? { ...stream, DisplayTitle: 'English - Dolby Digital+ - 5.1 - Default' }
						: stream
				),
				{
					Codec: 'subrip',
					Type: 'Subtitle' as const,
					Language: 'fre',
					DisplayTitle: 'French - SUBRIP - Default',
					Index: 2,
					IsDefault: true,
					IsForced: false,
					IsExternal: false
				}
			]
		}
	];
}

const movie = makeItem({
	Name: 'Dune: Part Two',
	Id: 'movie-1',
	Type: 'Movie',
	MediaType: 'Video',
	RunTimeTicks: 99600000000,
	ProductionYear: 2024,
	OfficialRating: '12',
	CommunityRating: 8.5,
	Genres: ['Science Fiction', 'Aventure'],
	Studios: [{ Name: 'Legendary Pictures', Id: 'studio-1' }],
	Taglines: ['Long live the fighters.'],
	Overview: 'Paul Atréides affronte la conspiration.',
	LocalTrailerCount: 1,
	ImageTags: { Primary: 'poster-tag', Logo: 'logo-tag' },
	BackdropImageTags: ['backdrop-tag'],
	People: [
		{ Id: 'person-1', Name: 'Denis Villeneuve', Type: 'Director', Role: 'Director' },
		{ Id: 'person-2', Name: 'Timothée Chalamet', Type: 'Actor', Role: 'Paul Atréides' }
	],
	Chapters: [
		{ StartPositionTicks: 0, Name: 'Ouverture' },
		{ StartPositionTicks: 6000000000, Name: 'Le désert' }
	],
	MediaSources: mediaSources()
});

const series = makeItem({
	Name: 'Severance',
	Id: 'series-1',
	Type: 'Series',
	IsFolder: true,
	RunTimeTicks: 0,
	ProductionYear: 2022,
	ImageTags: { Primary: 'series-poster' },
	BackdropImageTags: ['series-backdrop']
});

const season = makeItem({
	Name: 'Saison 1',
	Id: 'season-1',
	Type: 'Season',
	SeriesId: 'series-1',
	SeriesName: 'Severance',
	IndexNumber: 1,
	IsFolder: true
});

const episode = makeItem({
	Name: 'Good News About Hell',
	Id: 'episode-1',
	Type: 'Episode',
	SeriesId: 'series-1',
	SeriesName: 'Severance',
	SeasonId: 'season-1',
	SeasonName: 'Saison 1',
	IndexNumber: 1,
	ParentIndexNumber: 1,
	RunTimeTicks: 33000000000,
	Overview: 'Mark découvre une équipe étrange.'
});

const album = makeItem({
	Name: 'Random Access Memories',
	Id: 'album-1',
	Type: 'MusicAlbum',
	MediaType: 'Audio',
	RunTimeTicks: 0,
	ProductionYear: 2013,
	AlbumArtists: [{ Name: 'Daft Punk', Id: 'artist-1' }],
	ImageTags: { Primary: 'album-cover' }
});

const track = makeItem({
	Name: 'Give Life Back to Music',
	Id: 'track-1',
	Type: 'Audio',
	MediaType: 'Audio',
	RunTimeTicks: 2760000000,
	IndexNumber: 1,
	ParentIndexNumber: 1,
	AlbumId: 'album-1',
	Album: 'Random Access Memories',
	AlbumArtists: [{ Name: 'Daft Punk', Id: 'artist-1' }]
});

const person = makeItem({
	Name: 'Denis Villeneuve',
	Id: 'person-1',
	Type: 'Person',
	RunTimeTicks: 0,
	PremiereDate: '1967-10-03T00:00:00.0000000Z',
	ProductionLocations: ['Canada'],
	ImageTags: { Primary: 'person-tag' }
});

const boxset = makeItem({
	Name: 'The Matrix Collection',
	Id: 'boxset-1',
	Type: 'BoxSet',
	IsFolder: true,
	RunTimeTicks: 0,
	ImageTags: { Primary: 'boxset-poster' }
});

function empty() {
	return { Items: [] as BaseItemDto[], TotalRecordCount: 0, StartIndex: 0 };
}

function query(items: BaseItemDto[]) {
	return { Items: items, TotalRecordCount: items.length, StartIndex: 0 };
}

function client() {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'details-token',
		deviceInfo: { id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', name: 'Bun test' },
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

function serveItem(item: BaseItemDto): void {
	server.use(http.get(`${JELLYFIN_ORIGIN}/Items/${item.Id}`, () => HttpResponse.json(item)));
}

async function renderDetails(itemId: string) {
	return renderWithProviders(DetailsPage, {
		props: { itemId, client: client(), userId: USER_ID }
	});
}

describe('page détails — rendu par type', () => {
	it('rend un film : en-tête, actions, pistes, chapitres, bande-annonce et similaires', async () => {
		serveItem(movie);
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Users/${USER_ID}/Items/movie-1/LocalTrailers`, () =>
				HttpResponse.json([{ Id: 'trailer-1', Name: 'Bande-annonce', Type: 'Trailer' }])
			),
			http.get(`${JELLYFIN_ORIGIN}/Items/movie-1/Similar`, () => HttpResponse.json(query([series])))
		);

		const view = await renderDetails('movie-1');

		expect(await view.findByRole('heading', { level: 1, name: 'Dune: Part Two' })).toBeInTheDocument();
		expect(view.getByText('Timothée Chalamet')).toBeInTheDocument();
		expect(view.getByText('Denis Villeneuve')).toBeInTheDocument();
		expect(view.getByText('2024')).toBeInTheDocument();
		expect(view.getByText(/Science Fiction/)).toBeInTheDocument();
		expect(view.getByText('Paul Atréides affronte la conspiration.')).toBeInTheDocument();
		expect(view.getByRole('link', { name: 'Lire' })).toHaveAttribute('href', '#/video?id=movie-1');
		// Le hero s'affiche dès l'item ; les sections arrivent ensuite (rendu progressif).
		await fireEvent.click(await view.findByTestId('details-more'));
		expect(await view.findByRole('link', { name: 'Bande-annonce' })).toHaveAttribute(
			'href',
			'#/video?id=trailer-1'
		);

		expect(view.getByRole('heading', { name: 'Audio' })).toBeInTheDocument();
		expect(view.getByText(/English - Dolby Digital\+/)).toBeInTheDocument();
		expect(view.getByRole('heading', { name: 'Sous-titres' })).toBeInTheDocument();
		expect(view.getByText(/French - SUBRIP/)).toBeInTheDocument();
		expect(view.getAllByText('Par défaut').length).toBeGreaterThan(0);

		expect(view.getByRole('heading', { name: 'Chapitres' })).toBeInTheDocument();
		expect(view.getByText('Ouverture')).toBeInTheDocument();
		expect(view.getByText('10:00')).toBeInTheDocument();

		expect(view.getByRole('heading', { level: 2, name: 'Bande-annonce' })).toBeInTheDocument();
		expect(view.getByRole('heading', { level: 2, name: 'Plus de ce genre' })).toBeInTheDocument();
		expect(await view.findByRole('link', { name: /Severance/ })).toHaveAttribute(
			'href',
			'#/details?id=series-1'
		);
	});

	it('rend une série avec ses saisons et l’à-suivre', async () => {
		serveItem(series);
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Shows/series-1/Seasons`, () => HttpResponse.json(query([season]))),
			http.get(`${JELLYFIN_ORIGIN}/Shows/NextUp`, () => HttpResponse.json(query([episode]))),
			http.get(`${JELLYFIN_ORIGIN}/Items/series-1/Similar`, () => HttpResponse.json(empty()))
		);

		const view = await renderDetails('series-1');

		expect(await view.findByRole('heading', { level: 1, name: 'Severance' })).toBeInTheDocument();
		expect(view.getByRole('heading', { level: 2, name: 'Saisons' })).toBeInTheDocument();
		expect(view.getByRole('heading', { level: 2, name: 'À suivre' })).toBeInTheDocument();
		expect((await view.findAllByText('Saison 1')).length).toBeGreaterThan(0);
	});

	it('sans synopsis, le bloc overview disparaît (comme la référence)', async () => {
		serveItem({ ...series, Overview: undefined });
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Shows/series-1/Seasons`, () => HttpResponse.json(empty())),
			http.get(`${JELLYFIN_ORIGIN}/Shows/NextUp`, () => HttpResponse.json(empty())),
			http.get(`${JELLYFIN_ORIGIN}/Items/series-1/Similar`, () => HttpResponse.json(empty()))
		);

		const view = await renderDetails('series-1');

		expect(await view.findByRole('heading', { level: 1, name: 'Severance' })).toBeInTheDocument();
		expect(view.queryByRole('heading', { name: 'Synopsis' })).not.toBeInTheDocument();
		expect(view.queryByText('Aucun synopsis.')).not.toBeInTheDocument();
	});

	it('rend une saison avec ses épisodes', async () => {
		serveItem(season);
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Shows/series-1/Episodes`, () =>
				HttpResponse.json(query([episode]))
			)
		);

		const view = await renderDetails('season-1');

		expect(await view.findByRole('heading', { level: 1, name: 'Saison 1' })).toBeInTheDocument();
		expect(view.getByRole('heading', { level: 2, name: 'Épisodes' })).toBeInTheDocument();
		expect(await view.findByText('Good News About Hell')).toBeInTheDocument();
	});

	it('rend un épisode avec le lien vers la série parente', async () => {
		serveItem(episode);
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Shows/series-1/Episodes`, () =>
				HttpResponse.json(query([episode]))
			)
		);

		const view = await renderDetails('episode-1');

		expect(
			await view.findByRole('heading', { level: 1, name: 'Good News About Hell' })
		).toBeInTheDocument();
		expect(view.getByRole('link', { name: 'Severance' })).toHaveAttribute(
			'href',
			'#/details?id=series-1'
		);
		expect(view.getAllByText('S1:E1').length).toBeGreaterThan(0);
	});

	it('rend un album avec ses pistes', async () => {
		serveItem(album);
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items`, () => HttpResponse.json(query([track]))),
			http.get(`${JELLYFIN_ORIGIN}/Items/album-1/Similar`, () => HttpResponse.json(empty()))
		);

		const view = await renderDetails('album-1');

		expect(
			await view.findByRole('heading', { level: 1, name: 'Random Access Memories' })
		).toBeInTheDocument();
		expect(view.getByRole('heading', { level: 2, name: 'Pistes' })).toBeInTheDocument();
		expect(await view.findByRole('link', { name: /Give Life Back to Music/ })).toHaveAttribute(
			'href',
			'#/video?id=track-1'
		);
	});

	it('lance un mix instantané depuis la fiche album', async () => {
		serveItem(album);
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items`, () => HttpResponse.json(query([track]))),
			http.get(`${JELLYFIN_ORIGIN}/Items/album-1/Similar`, () => HttpResponse.json(empty()))
		);

		const engine = getAudioEngine();
		const mix = spyOn(engine, 'instantMix').mockResolvedValue(true);

		try {
			const view = await renderDetails('album-1');
			await fireEvent.click(await view.findByTestId('details-more'));
			const button = await view.findByTestId('details-instant-mix');
			expect(button).toHaveTextContent('Mix instantané');

			await fireEvent.click(button);

			await waitFor(() => {
				expect(view.getByTestId('details-instant-mix-message')).toHaveAttribute(
					'data-kind',
					'success'
				);
			});
			expect(mix).toHaveBeenCalledWith('album-1');
		} finally {
			mix.mockRestore();
		}
	});

	it('rend une personne avec sa filmographie', async () => {
		serveItem(person);
		server.use(http.get(`${JELLYFIN_ORIGIN}/Items`, () => HttpResponse.json(query([movie]))));

		const view = await renderDetails('person-1');

		expect(
			await view.findByRole('heading', { level: 1, name: 'Denis Villeneuve' })
		).toBeInTheDocument();
		expect(view.getByRole('heading', { level: 2, name: 'Filmographie' })).toBeInTheDocument();
		expect(await view.findByRole('link', { name: /Dune: Part Two/ })).toBeInTheDocument();
	});

	it('affiche une erreur propre pour un item supprimé', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items/gone`, () =>
				HttpResponse.json({ message: 'missing' }, { status: 404 })
			)
		);

		const view = await renderDetails('gone');

		const alert = await view.findByRole('alert');
		expect(alert.textContent).toContain('Le contenu demandé n’existe pas.');
	});
});

describe('page détails — actions', () => {
	it('bascule le favori et affiche l’état immédiatement', async () => {
		serveItem({ ...movie, UserData: { ...movie.UserData!, IsFavorite: false } });
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Users/${USER_ID}/Items/movie-1/LocalTrailers`, () => HttpResponse.json([])),
			http.get(`${JELLYFIN_ORIGIN}/Items/movie-1/Similar`, () => HttpResponse.json(empty())),
			http.post(`${JELLYFIN_ORIGIN}/UserFavoriteItems/movie-1`, () =>
				HttpResponse.json({ IsFavorite: true })
			)
		);

		const view = await renderDetails('movie-1');
		const button = await view.findByRole('button', { name: 'Ajouter aux favoris' });

		await fireEvent.click(button);

		await view.findByRole('button', { name: 'Retirer des favoris' });
	});

	it('revient en arrière et alerte si le favori échoue', async () => {
		serveItem({ ...movie, UserData: { ...movie.UserData!, IsFavorite: false } });
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Users/${USER_ID}/Items/movie-1/LocalTrailers`, () => HttpResponse.json([])),
			http.get(`${JELLYFIN_ORIGIN}/Items/movie-1/Similar`, () => HttpResponse.json(empty())),
			http.post(`${JELLYFIN_ORIGIN}/UserFavoriteItems/movie-1`, () =>
				HttpResponse.json({ message: 'boom' }, { status: 500 })
			)
		);

		const view = await renderDetails('movie-1');
		const button = await view.findByRole('button', { name: 'Ajouter aux favoris' });

		await fireEvent.click(button);

		await view.findByRole('button', { name: 'Ajouter aux favoris' });
		const alert = await view.findByRole('alert');
		expect(alert.textContent).toContain('L’action n’a pas pu être enregistrée.');
	});

	it('sans plugin actif, le cœur ne rend aucun contrôle de note', async () => {
		serveItem(movie);
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Users/${USER_ID}/Items/movie-1/LocalTrailers`, () =>
				HttpResponse.json([])
			),
			http.get(`${JELLYFIN_ORIGIN}/Items/movie-1/Similar`, () => HttpResponse.json(empty()))
		);

		const view = await renderDetails('movie-1');

		expect(await view.findByRole('heading', { level: 1, name: 'Dune: Part Two' })).toBeInTheDocument();
		expect(view.queryByTestId('details-rating')).toBeNull();
		expect(view.queryByRole('slider')).toBeNull();
	});

	it('rend le plugin rating quand la config l’active', async () => {
		setPluginConfig({ sveltefin: { plugins: ['rating'] } }, builtinPlugins);
		serveItem({ ...movie, UserData: { ...movie.UserData!, Rating: 7 } });
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Users/${USER_ID}/Items/movie-1/LocalTrailers`, () =>
				HttpResponse.json([])
			),
			http.get(`${JELLYFIN_ORIGIN}/Items/movie-1/Similar`, () => HttpResponse.json(empty()))
		);

		const view = await renderDetails('movie-1');

		expect(await view.findByTestId('details-rating')).toBeInTheDocument();
		expect(view.getByRole('slider', { name: 'Votre note' })).toHaveAttribute('aria-valuenow', '7');
	});

	it('propose Reprendre avec la position de reprise', async () => {
		serveItem({
			...movie,
			UserData: { ...movie.UserData!, PlaybackPositionTicks: 4200000000 }
		});
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Users/${USER_ID}/Items/movie-1/LocalTrailers`, () => HttpResponse.json([])),
			http.get(`${JELLYFIN_ORIGIN}/Items/movie-1/Similar`, () => HttpResponse.json(empty()))
		);

		const view = await renderDetails('movie-1');

		expect(await view.findByRole('link', { name: 'Reprendre' })).toHaveAttribute(
			'href',
			'#/video?id=movie-1&startPositionTicks=4200000000'
		);
	});
});

describe('page détails — collections', () => {
	function serveMovie(): void {
		serveItem(movie);
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Users/${USER_ID}/Items/movie-1/LocalTrailers`, () => HttpResponse.json([])),
			http.get(`${JELLYFIN_ORIGIN}/Items/movie-1/Similar`, () => HttpResponse.json(empty()))
		);
	}

	it('ajoute un film à une collection existante depuis un menu', async () => {
		serveMovie();
		server.use(http.get(`${JELLYFIN_ORIGIN}/Items`, () => HttpResponse.json(query([boxset]))));
		const requests: URL[] = [];
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Collections/boxset-1/Items`, ({ request }) => {
				requests.push(new URL(request.url));
				return new HttpResponse(null, { status: 204 });
			})
		);

		const view = await renderDetails('movie-1');
		await fireEvent.click(await view.findByTestId('details-more'));
		const trigger = await view.findByRole('button', { name: 'Ajouter à la collection' });
		expect(trigger).toHaveAttribute('aria-expanded', 'false');

		await fireEvent.click(trigger);
		expect(trigger).toHaveAttribute('aria-expanded', 'true');
		const option = await view.findByRole('menuitemcheckbox', { name: /The Matrix Collection/ });
		await fireEvent.click(option);

		await waitFor(() => expect(requests).toHaveLength(1));
		expect(requests[0]!.pathname).toBe('/Collections/boxset-1/Items');
		expect(requests[0]!.searchParams.getAll('ids').join(',')).toBe('movie-1');
		await waitFor(() => expect(option).toHaveAttribute('aria-checked', 'true'));
	});

	it('n’affiche aucun menu quand aucune collection n’existe', async () => {
		serveMovie();
		let collectionsLoaded = false;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items`, () => {
				collectionsLoaded = true;
				return HttpResponse.json(empty());
			})
		);

		const view = await renderDetails('movie-1');
		await view.findByRole('heading', { level: 1, name: 'Dune: Part Two' });
		await waitFor(() => expect(collectionsLoaded).toBe(true));

		await fireEvent.click(await view.findByTestId('details-more'));
		expect(view.queryByRole('button', { name: 'Ajouter à la collection' })).toBeNull();
	});

	it('retire un item d’une collection de façon optimiste', async () => {
		serveItem(boxset);
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items`, () =>
				HttpResponse.json(query([movie, series]))
			)
		);
		const requests: URL[] = [];
		server.use(
			http.delete(`${JELLYFIN_ORIGIN}/Collections/boxset-1/Items`, ({ request }) => {
				requests.push(new URL(request.url));
				return new HttpResponse(null, { status: 204 });
			})
		);

		const view = await renderDetails('boxset-1');
		expect(
			await view.findByRole('heading', { level: 1, name: 'The Matrix Collection' })
		).toBeInTheDocument();
		const buttons = await view.findAllByRole('button', {
			name: 'Supprimer de la collection'
		});
		expect(buttons).toHaveLength(2);

		await fireEvent.click(buttons[0]!);

		await waitFor(() => expect(view.queryByText('Dune: Part Two')).toBeNull());
		expect(requests[0]!.pathname).toBe('/Collections/boxset-1/Items');
		expect(requests[0]!.searchParams.getAll('ids').join(',')).toBe('movie-1');
	});

	it('restaure l’item et alerte si le retrait échoue', async () => {
		serveItem(boxset);
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items`, () =>
				HttpResponse.json(query([movie, series]))
			),
			http.delete(`${JELLYFIN_ORIGIN}/Collections/boxset-1/Items`, () =>
				HttpResponse.json({ message: 'boom' }, { status: 500 })
			)
		);

		const view = await renderDetails('boxset-1');
		const buttons = await view.findAllByRole('button', {
			name: 'Supprimer de la collection'
		});
		await fireEvent.click(buttons[0]!);

		expect(await view.findByText('Dune: Part Two')).toBeInTheDocument();
		const alert = await view.findByRole('alert');
		expect(alert.textContent).toContain('L’action n’a pas pu être enregistrée.');
	});

	it('gère une collection vide sans menu inutile', async () => {
		serveItem(boxset);
		server.use(http.get(`${JELLYFIN_ORIGIN}/Items`, () => HttpResponse.json(empty())));

		const view = await renderDetails('boxset-1');

		expect(
			await view.findByText('Cette collection ne contient aucun élément.')
		).toBeInTheDocument();
		expect(
			view.queryByRole('button', { name: 'Supprimer de la collection' })
		).toBeNull();
	});
});

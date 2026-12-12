import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import { createJellyfinApiClient, type ApiTraceEntry } from '../../src/lib/api/index.js';
import type { BaseItemDto } from '../../src/lib/api/index.js';
import {
	audioStreams,
	detailsSections,
	episodeCode,
	isResumable,
	isUnaired,
	playbackHref,
	subtitleStreams
} from '../../src/lib/details/model.js';
import { createDetailsStore } from '../../src/lib/details/store.svelte.js';
import { makeItem, makePlaybackInfo } from '../factories';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const USER_ID = 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f';

const movie = makeItem({
	Name: 'Dune: Part Two',
	Id: 'movie-1',
	Type: 'Movie',
	MediaType: 'Video',
	RunTimeTicks: 99600000000,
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
	MediaSources: makePlaybackInfo().MediaSources
});

const series = makeItem({
	Name: 'Severance',
	Id: 'series-1',
	Type: 'Series',
	IsFolder: true,
	RunTimeTicks: 0,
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
	RunTimeTicks: 33000000000
});

const album = makeItem({
	Name: 'Random Access Memories',
	Id: 'album-1',
	Type: 'MusicAlbum',
	MediaType: 'Audio',
	RunTimeTicks: 0,
	AlbumArtists: [{ Name: 'Daft Punk', Id: 'artist-1' }],
	ImageTags: { Primary: 'album-cover' }
});

const person = makeItem({
	Name: 'Denis Villeneuve',
	Id: 'person-1',
	Type: 'Person',
	RunTimeTicks: 0,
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

function empty(): { Items: BaseItemDto[]; TotalRecordCount: number; StartIndex: number } {
	return { Items: [], TotalRecordCount: 0, StartIndex: 0 };
}

function client(traces: ApiTraceEntry[] = []) {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'details-token',
		deviceInfo: { id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', name: 'Bun test' },
		retry: { maxRetries: 0, delayMs: 0 },
		trace: (entry) => traces.push(entry)
	});
}

function withUserData(
	item: BaseItemDto,
	patch: Partial<NonNullable<BaseItemDto['UserData']>>
): BaseItemDto {
	return {
		...item,
		UserData: { ...(item.UserData as NonNullable<BaseItemDto['UserData']>), ...patch }
	};
}

function serveItem(item: BaseItemDto): void {
	server.use(http.get(`${JELLYFIN_ORIGIN}/Items/${item.Id}`, () => HttpResponse.json(item)));
}

describe('modèle détails', () => {
	it('déduit le type et les sections attendues de la référence', () => {
		expect(detailsSections(movie).map((section) => section.id)).toEqual([
			'trailers',
			'similar'
		]);
		expect(detailsSections(series).map((section) => section.id)).toEqual([
			'seasons',
			'nextup',
			'similar'
		]);
		expect(detailsSections(season).map((section) => section.id)).toEqual(['episodes']);
		expect(detailsSections(episode).map((section) => section.id)).toEqual(['episodes']);
		expect(detailsSections(album).map((section) => section.id)).toEqual(['tracks', 'similar']);
		expect(detailsSections(person).map((section) => section.id)).toEqual(['filmography']);
	});

	it('construit un lien lecteur correct, avec reprise si position', () => {
		expect(playbackHref(movie)).toBe('#/video?id=movie-1');
		expect(playbackHref(withUserData(movie, { PlaybackPositionTicks: 4200000000 }))).toBe(
			'#/video?id=movie-1&startPositionTicks=4200000000'
		);
	});

	it('lit les pistes audio et sous-titres de la première source', () => {
		const source = movie.MediaSources?.[0];
		const withSubtitle = {
			...movie,
			MediaSources: [
				{
					...source,
					MediaStreams: [
						...(source?.MediaStreams ?? []),
						{ Codec: 'subrip', Type: 'Subtitle' as const, Language: 'fre', Index: 2 }
					]
				}
			]
		};

		expect(audioStreams(movie).map((stream) => stream.Codec)).toEqual(['eac3']);
		expect(subtitleStreams(withSubtitle).map((stream) => stream.Language)).toEqual(['fre']);
	});

	it('affiche un code épisode et la reprise seulement au-delà de zéro', () => {
		expect(episodeCode(episode)).toBe('S1:E1');
		expect(isResumable(movie)).toBe(false);
		expect(
			isResumable(withUserData(movie, { PlaybackPositionTicks: 1 }))
		).toBe(true);
	});

	it('distingue un épisode non diffusé d’un épisode déjà diffusé', () => {
		const now = new Date('2026-06-01T12:00:00Z').getTime();
		const future = makeItem({
			Type: 'Episode',
			PremiereDate: '2026-07-01T00:00:00.0000000Z'
		});
		const past = makeItem({
			Type: 'Episode',
			PremiereDate: '2026-05-01T00:00:00.0000000Z'
		});

		expect(isUnaired(future, now)).toBe(true);
		expect(isUnaired(past, now)).toBe(false);
		expect(isUnaired(movie, now)).toBe(false);
	});
});

describe('store détails', () => {
	it('charge un film, sa bande-annonce et les médias similaires', async () => {
		serveItem(movie);
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Users/${USER_ID}/Items/movie-1/LocalTrailers`, () =>
				HttpResponse.json([{ Id: 'trailer-1', Name: 'Trailer', Type: 'Trailer' }])
			),
			http.get(`${JELLYFIN_ORIGIN}/Items/movie-1/Similar`, () =>
				HttpResponse.json({ Items: [series], TotalRecordCount: 1, StartIndex: 0 })
			)
		);
		const traces: ApiTraceEntry[] = [];
		const store = createDetailsStore({ client: client(traces), userId: USER_ID, itemId: 'movie-1' });

		await store.load();

		expect(store.status).toBe('ready');
		expect(store.item?.Name).toBe('Dune: Part Two');
		expect(store.sections.map((section) => section.spec.id)).toEqual(['trailers', 'similar']);
		expect(store.sections.every((section) => section.status === 'ready')).toBe(true);
		expect(traces.map((trace) => trace.path)).toEqual([
			'/Items/movie-1',
			'/Users/' + USER_ID + '/Items/movie-1/LocalTrailers',
			'/Items/movie-1/Similar'
		]);
	});

	it('rend le hero dès l’item, sans attendre les sections', async () => {
		serveItem(movie);
		let release = () => {};
		const gate = new Promise<void>((resolve) => (release = resolve));
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Users/${USER_ID}/Items/movie-1/LocalTrailers`, async () => {
				await gate;
				return HttpResponse.json([]);
			}),
			http.get(`${JELLYFIN_ORIGIN}/Items/movie-1/Similar`, () =>
				HttpResponse.json({ Items: [series], TotalRecordCount: 1, StartIndex: 0 })
			)
		);
		const store = createDetailsStore({
			client: client([]),
			userId: USER_ID,
			itemId: 'movie-1'
		});

		const loaded = store.load();

		// L'item est arrivé, les sections non : le hero doit déjà être rendu.
		for (let attempt = 0; attempt < 100 && !store.item; attempt += 1) {
			await new Promise((resolve) => setTimeout(resolve, 5));
		}
		expect(store.item?.Name).toBe('Dune: Part Two');
		expect(store.status).toBe('ready');
		expect(store.sections.some((section) => section.status !== 'ready')).toBe(true);

		release();
		await loaded;
		expect(store.sections.every((section) => section.status === 'ready')).toBe(true);
	});

	it('charge une série avec saisons, à suivre et similaires', async () => {
		serveItem(series);
		let seasonsUrl = '';
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Shows/series-1/Seasons`, ({ request }) => {
				seasonsUrl = request.url;
				return HttpResponse.json({ Items: [season], TotalRecordCount: 1, StartIndex: 0 });
			}),
			http.get(`${JELLYFIN_ORIGIN}/Shows/NextUp`, () =>
				HttpResponse.json({ Items: [episode], TotalRecordCount: 1, StartIndex: 0 })
			),
			http.get(`${JELLYFIN_ORIGIN}/Items/series-1/Similar`, () =>
				HttpResponse.json({ Items: [movie], TotalRecordCount: 1, StartIndex: 0 })
			)
		);
		const store = createDetailsStore({ client: client(), userId: USER_ID, itemId: 'series-1' });

		await store.load();

		expect(store.sections.map((section) => section.spec.id)).toEqual([
			'seasons',
			'nextup',
			'similar'
		]);
		expect(store.sections[0].items[0].Id).toBe('season-1');
		expect(store.sections[1].items[0].Id).toBe('episode-1');
		expect(new URL(seasonsUrl).searchParams.getAll('fields').join(',')).toBe(
			'ItemCounts,PrimaryImageAspectRatio,CanDelete,MediaSourceCount'
		);
	});

	it('demande les épisodes d’une saison avec le bon seasonId', async () => {
		serveItem(season);
		let requestedUrl = '';
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Shows/series-1/Episodes`, ({ request }) => {
				requestedUrl = request.url;
				return HttpResponse.json({ Items: [episode], TotalRecordCount: 1, StartIndex: 0 });
			})
		);
		const store = createDetailsStore({ client: client(), userId: USER_ID, itemId: 'season-1' });

		await store.load();

		const url = new URL(requestedUrl);
		expect(url.searchParams.get('seasonId')).toBe('season-1');
		expect(url.searchParams.getAll('fields').join(',')).toBe(
			'ItemCounts,PrimaryImageAspectRatio,CanDelete,MediaSourceCount,Overview'
		);
		expect(store.sections[0].items[0].Id).toBe('episode-1');
	});

	it('demande les autres épisodes d’un épisode depuis sa série et sa saison', async () => {
		serveItem(episode);
		let requestedUrl = '';
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Shows/series-1/Episodes`, ({ request }) => {
				requestedUrl = request.url;
				return HttpResponse.json({ Items: [episode], TotalRecordCount: 1, StartIndex: 0 });
			})
		);
		const store = createDetailsStore({ client: client(), userId: USER_ID, itemId: 'episode-1' });

		await store.load();

		const url = new URL(requestedUrl);
		expect(url.pathname).toBe('/Shows/series-1/Episodes');
		expect(url.searchParams.get('seasonId')).toBe('season-1');
	});

	it('charge les pistes d’un album avec le tri de la référence', async () => {
		serveItem(album);
		let itemsUrl = '';
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items`, ({ request }) => {
				itemsUrl = request.url;
				return HttpResponse.json({
					Items: [
						makeItem({
							Name: 'Give Life Back to Music',
							Id: 'track-1',
							Type: 'Audio',
							MediaType: 'Audio',
							ParentIndexNumber: 1,
							IndexNumber: 1
						})
					],
					TotalRecordCount: 1,
					StartIndex: 0
				});
			}),
			http.get(`${JELLYFIN_ORIGIN}/Items/album-1/Similar`, () => HttpResponse.json(empty()))
		);
		const store = createDetailsStore({ client: client(), userId: USER_ID, itemId: 'album-1' });

		await store.load();

		const url = new URL(itemsUrl);
		expect(url.searchParams.get('parentId')).toBe('album-1');
		expect(url.searchParams.getAll('sortBy').join(',')).toContain('ParentIndexNumber');
		expect(store.sections[0].items[0].Name).toBe('Give Life Back to Music');
	});

	it('charge la filmographie d’une personne par personId', async () => {
		serveItem(person);
		let itemsUrl = '';
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items`, ({ request }) => {
				itemsUrl = request.url;
				return HttpResponse.json({ Items: [movie], TotalRecordCount: 1, StartIndex: 0 });
			})
		);
		const store = createDetailsStore({ client: client(), userId: USER_ID, itemId: 'person-1' });

		await store.load();

		expect(new URL(itemsUrl).searchParams.get('personIds')).toBe('person-1');
		expect(store.sections[0].items[0].Id).toBe('movie-1');
	});

	it('un item supprimé rend une erreur notFound, pas un écran blanc', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items/gone`, () =>
				HttpResponse.json({ message: 'missing' }, { status: 404 })
			)
		);
		const store = createDetailsStore({ client: client(), userId: USER_ID, itemId: 'gone' });

		await store.load();

		expect(store.status).toBe('error');
		expect((store.error as { kind?: string }).kind).toBe('notFound');
	});

	it('bascule le favori de façon optimiste et revient en arrière sur 500', async () => {
		serveItem(withUserData(movie, { IsFavorite: false }));
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Users/${USER_ID}/Items/movie-1/LocalTrailers`, () => HttpResponse.json([])),
			http.get(`${JELLYFIN_ORIGIN}/Items/movie-1/Similar`, () => HttpResponse.json(empty())),
			http.post(`${JELLYFIN_ORIGIN}/UserFavoriteItems/movie-1`, () =>
				HttpResponse.json({ message: 'boom' }, { status: 500 })
			)
		);
		const store = createDetailsStore({ client: client(), userId: USER_ID, itemId: 'movie-1' });
		await store.load();

		const pending = store.toggleFavorite();
		expect(store.favorite).toBe(true);
		await pending;

		expect(store.favorite).toBe(false);
		expect(store.actionError).not.toBeNull();
	});

	it('bascule vu/non vu, avec date au marquage, et revient en arrière sur 500', async () => {
		serveItem(withUserData(movie, { Played: false }));
		let requestedUrl = '';
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Users/${USER_ID}/Items/movie-1/LocalTrailers`, () => HttpResponse.json([])),
			http.get(`${JELLYFIN_ORIGIN}/Items/movie-1/Similar`, () => HttpResponse.json(empty())),
			http.post(`${JELLYFIN_ORIGIN}/UserPlayedItems/movie-1`, ({ request }) => {
				requestedUrl = request.url;
				return HttpResponse.json({ message: 'boom' }, { status: 500 });
			})
		);
		const store = createDetailsStore({ client: client(), userId: USER_ID, itemId: 'movie-1' });
		await store.load();

		const pending = store.togglePlayed();
		expect(store.played).toBe(true);
		await pending;

		expect(new URL(requestedUrl).searchParams.get('datePlayed')).not.toBeNull();
		expect(store.played).toBe(false);
		expect(store.actionError).not.toBeNull();
	});

});

describe('store détails — collections', () => {
	it('charge les enfants d’une collection dans l’ordre du serveur, sans tri imposé', async () => {
		serveItem(boxset);
		let itemsUrl = '';
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items`, ({ request }) => {
				itemsUrl = request.url;
				return HttpResponse.json({
					Items: [movie, series],
					TotalRecordCount: 2,
					StartIndex: 0
				});
			})
		);
		const store = createDetailsStore({ client: client(), userId: USER_ID, itemId: 'boxset-1' });

		await store.load();

		const url = new URL(itemsUrl);
		expect(url.searchParams.get('parentId')).toBe('boxset-1');
		expect(url.searchParams.get('sortBy')).toBeNull();
		expect(url.searchParams.getAll('fields').join(',')).toBe(
			'ItemCounts,PrimaryImageAspectRatio,CanDelete,MediaSourceCount'
		);
		expect(store.sections[0].spec.kind).toBe('children');
		expect(store.sections[0].items.map((item) => item.Id)).toEqual(['movie-1', 'series-1']);
	});

	it('charge les collections du menu d’ajout avec les paramètres de la référence', async () => {
		serveItem(movie);
		let itemsUrl = '';
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Users/${USER_ID}/Items/movie-1/LocalTrailers`, () => HttpResponse.json([])),
			http.get(`${JELLYFIN_ORIGIN}/Items/movie-1/Similar`, () => HttpResponse.json(empty())),
			http.get(`${JELLYFIN_ORIGIN}/Items`, ({ request }) => {
				itemsUrl = request.url;
				return HttpResponse.json({
					Items: [boxset],
					TotalRecordCount: 1,
					StartIndex: 0
				});
			})
		);
		const store = createDetailsStore({ client: client(), userId: USER_ID, itemId: 'movie-1' });
		await store.load();

		await store.loadCollections();

		const url = new URL(itemsUrl);
		expect(url.searchParams.getAll('includeItemTypes').join(',')).toBe('BoxSet');
		expect(url.searchParams.get('recursive')).toBe('true');
		expect(url.searchParams.getAll('sortBy').join(',')).toBe('SortName');
		expect(url.searchParams.get('enableTotalRecordCount')).toBe('false');
		expect(url.searchParams.get('userId')).toBeNull();
		expect(store.collectionsStatus).toBe('ready');
		expect(store.collections.map((collection) => collection.Id)).toEqual(['boxset-1']);
	});

	it('une liste de collections vide ne laisse pas de menu inutile', async () => {
		serveItem(movie);
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Users/${USER_ID}/Items/movie-1/LocalTrailers`, () => HttpResponse.json([])),
			http.get(`${JELLYFIN_ORIGIN}/Items/movie-1/Similar`, () => HttpResponse.json(empty())),
			http.get(`${JELLYFIN_ORIGIN}/Items`, () => HttpResponse.json(empty()))
		);
		const store = createDetailsStore({ client: client(), userId: USER_ID, itemId: 'movie-1' });
		await store.load();

		await store.loadCollections();

		expect(store.collectionsStatus).toBe('empty');
		expect(store.collections).toEqual([]);
	});

	it('ajoute un item de façon optimiste puis confirme la requête exacte', async () => {
		serveItem(movie);
		let requestedUrl = '';
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Users/${USER_ID}/Items/movie-1/LocalTrailers`, () => HttpResponse.json([])),
			http.get(`${JELLYFIN_ORIGIN}/Items/movie-1/Similar`, () => HttpResponse.json(empty())),
			http.get(`${JELLYFIN_ORIGIN}/Items`, () =>
				HttpResponse.json({ Items: [boxset], TotalRecordCount: 1, StartIndex: 0 })
			),
			http.post(`${JELLYFIN_ORIGIN}/Collections/boxset-1/Items`, ({ request }) => {
				requestedUrl = request.url;
				return new HttpResponse(null, { status: 204 });
			})
		);
		const store = createDetailsStore({ client: client(), userId: USER_ID, itemId: 'movie-1' });
		await store.load();
		await store.loadCollections();

		const pending = store.addToCollection('boxset-1');
		expect(store.isCollectionAdded('boxset-1')).toBe(true);
		expect(store.addPending).toBe(true);
		await pending;

		const url = new URL(requestedUrl);
		expect(url.pathname).toBe('/Collections/boxset-1/Items');
		expect(url.searchParams.getAll('ids').join(',')).toBe('movie-1');
		expect(store.isCollectionAdded('boxset-1')).toBe(true);
		expect(store.addPending).toBe(false);
		expect(store.actionError).toBeNull();
	});

	it('annule l’ajout optimiste et alerte si le serveur refuse', async () => {
		serveItem(movie);
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Users/${USER_ID}/Items/movie-1/LocalTrailers`, () => HttpResponse.json([])),
			http.get(`${JELLYFIN_ORIGIN}/Items/movie-1/Similar`, () => HttpResponse.json(empty())),
			http.get(`${JELLYFIN_ORIGIN}/Items`, () =>
				HttpResponse.json({ Items: [boxset], TotalRecordCount: 1, StartIndex: 0 })
			),
			http.post(`${JELLYFIN_ORIGIN}/Collections/boxset-1/Items`, () =>
				HttpResponse.json({ message: 'boom' }, { status: 500 })
			)
		);
		const store = createDetailsStore({ client: client(), userId: USER_ID, itemId: 'movie-1' });
		await store.load();
		await store.loadCollections();

		const pending = store.addToCollection('boxset-1');
		expect(store.isCollectionAdded('boxset-1')).toBe(true);
		await pending;

		expect(store.isCollectionAdded('boxset-1')).toBe(false);
		expect(store.actionError).not.toBeNull();
	});

	it('retire un item de la collection de façon optimiste puis confirme la requête exacte', async () => {
		serveItem(boxset);
		let requestedUrl = '';
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items`, () =>
				HttpResponse.json({ Items: [movie, series], TotalRecordCount: 2, StartIndex: 0 })
			),
			http.delete(`${JELLYFIN_ORIGIN}/Collections/boxset-1/Items`, ({ request }) => {
				requestedUrl = request.url;
				return new HttpResponse(null, { status: 204 });
			})
		);
		const store = createDetailsStore({ client: client(), userId: USER_ID, itemId: 'boxset-1' });
		await store.load();

		const pending = store.removeFromCollection('movie-1');
		expect(store.sections[0].items.map((item) => item.Id)).toEqual(['series-1']);
		await pending;

		const url = new URL(requestedUrl);
		expect(url.pathname).toBe('/Collections/boxset-1/Items');
		expect(url.searchParams.getAll('ids').join(',')).toBe('movie-1');
		expect(store.sections[0].items.map((item) => item.Id)).toEqual(['series-1']);
		expect(store.actionError).toBeNull();
	});

	it('restaure l’item à sa place et alerte quand le retrait échoue', async () => {
		serveItem(boxset);
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items`, () =>
				HttpResponse.json({ Items: [movie, series], TotalRecordCount: 2, StartIndex: 0 })
			),
			http.delete(`${JELLYFIN_ORIGIN}/Collections/boxset-1/Items`, () =>
				HttpResponse.json({ message: 'boom' }, { status: 500 })
			)
		);
		const store = createDetailsStore({ client: client(), userId: USER_ID, itemId: 'boxset-1' });
		await store.load();

		const pending = store.removeFromCollection('movie-1');
		expect(store.sections[0].items.map((item) => item.Id)).toEqual(['series-1']);
		await pending;

		expect(store.sections[0].items.map((item) => item.Id)).toEqual(['movie-1', 'series-1']);
		expect(store.actionError).not.toBeNull();
	});
});

import type { Page } from '@playwright/test';

import type { BaseItemDto, BaseItemDtoQueryResult } from '@jellyfin/sdk/lib/generated-client/models';

import { nextUpEpisodeOne, nextUpEpisodeTwo, resumeMovie } from '../fixtures/api/home';

const SERVER_ID = '9c8f0e0a1b2c4d3e8f7a6b5c4d3e2f10';
export const MATRIX_ID = '7a6b5c4d3e2f10908172a3b4c5d6e7f8';
const SERIES_ID = '5e4d3c2b1a09182736455463728190a1';
const ALBUM_ID = 'd1c2b3a495867768594a3b2c1d0e9f8a';
const SEASON_ID = 'season-1';
const TRACK_ID = 'track-1';

export const movie: BaseItemDto = {
	...resumeMovie,
	OfficialRating: '12',
	CommunityRating: 8.7,
	Genres: ['Action', 'Science-Fiction'],
	Studios: [{ Name: 'Warner Bros.', Id: 'studio-warner' }],
	Taglines: ['Bienvenue dans le désert du réel.'],
	Overview:
		'Un programmeur informatique découvre que la réalité qu’il connaît n’est qu’une simulation nommée la Matrice, et rejoint la rébellion contre les machines.',
	LocalTrailerCount: 1,
	People: [
		{ Id: 'person-lana', Name: 'Lana Wachowski', Type: 'Director', Role: 'Director' },
		{ Id: 'person-keanu', Name: 'Keanu Reeves', Type: 'Actor', Role: 'Neo' }
	],
	Chapters: [
		{ StartPositionTicks: 0, Name: 'Ouverture' },
		{ StartPositionTicks: 6000000000, Name: 'Le lapin blanc' },
		{ StartPositionTicks: 18000000000, Name: 'La pilule rouge' }
	],
	MediaSources: [
		{
			Id: MATRIX_ID,
			Type: 'Default',
			Container: 'mkv',
			MediaStreams: [
				{
					Codec: 'h264',
					Type: 'Video',
					Index: 0,
					IsDefault: true,
					Width: 1920,
					Height: 1080
				},
				{
					Codec: 'ac3',
					Type: 'Audio',
					Index: 1,
					Language: 'eng',
					Channels: 6,
					ChannelLayout: '5.1(side)',
					IsDefault: true,
					DisplayTitle: 'English - Dolby Digital - 5.1 - Default'
				},
				{
					Codec: 'subrip',
					Type: 'Subtitle',
					Index: 2,
					Language: 'fre',
					IsDefault: true,
					DisplayTitle: 'French - SUBRIP - Default'
				}
			]
		}
	]
};

const series: BaseItemDto = {
	Name: 'Severance',
	ServerId: SERVER_ID,
	Id: SERIES_ID,
	Type: 'Series',
	MediaType: 'Video',
	IsFolder: true,
	RunTimeTicks: 0,
	ProductionYear: 2022,
	OfficialRating: '16',
	CommunityRating: 8.7,
	Genres: ['Drame', 'Mystère'],
	Studios: [{ Name: 'Apple TV+', Id: 'studio-apple' }],
	Overview:
		'Les employés de Lumon Industries subissent une procédure qui sépare leurs souvenirs professionnels de leurs souvenirs personnels.',
	ImageTags: { Primary: 'e5f60718293a4b5c6d7e8f90a1b2c3d4' },
	BackdropImageTags: ['f60718293a4b5c6d7e8f90a1b2c3d4e5'],
	People: [{ Id: 'person-ben', Name: 'Ben Stiller', Type: 'Director', Role: 'Director' }]
};

const season: BaseItemDto = {
	Name: 'Saison 1',
	Id: SEASON_ID,
	Type: 'Season',
	SeriesId: SERIES_ID,
	SeriesName: 'Severance',
	IndexNumber: 1,
	IsFolder: true,
	RunTimeTicks: 0
};

const album: BaseItemDto = {
	Name: 'Random Access Memories',
	ServerId: SERVER_ID,
	Id: ALBUM_ID,
	Type: 'MusicAlbum',
	MediaType: 'Audio',
	IsFolder: true,
	RunTimeTicks: 44520000000,
	ProductionYear: 2013,
	Genres: ['Électronique', 'Disco'],
	Studios: [{ Name: 'Columbia', Id: 'studio-columbia' }],
	AlbumArtists: [{ Name: 'Daft Punk', Id: 'artist-daft' }],
	Overview: 'Le dernier album studio de Daft Punk, entre disco et électronique.',
	ImageTags: { Primary: 'album-cover' }
};

const track: BaseItemDto = {
	Name: 'Give Life Back to Music',
	Id: TRACK_ID,
	Type: 'Audio',
	MediaType: 'Audio',
	RunTimeTicks: 2760000000,
	IndexNumber: 1,
	ParentIndexNumber: 1,
	AlbumId: ALBUM_ID,
	Album: 'Random Access Memories',
	AlbumArtists: [{ Name: 'Daft Punk', Id: 'artist-daft' }]
};

const ITEMS: ReadonlyMap<string, BaseItemDto> = new Map([
	[MATRIX_ID, movie],
	[SERIES_ID, series],
	[SEASON_ID, season],
	[ALBUM_ID, album]
]);

const EPISODES: BaseItemDto[] = [nextUpEpisodeOne, nextUpEpisodeTwo];

function query(items: BaseItemDto[]): BaseItemDtoQueryResult {
	return { Items: items, TotalRecordCount: items.length, StartIndex: 0 };
}

function similarFor(id: string): BaseItemDto[] {
	if (id === SERIES_ID) return [movie];
	return [series, movie];
}

/**
 * Routes de la page détails pour les tests e2e et la porte visuelle.
 *
 * Enregistrer **avant** `signInWithFixture` : les routes de l'accueil sont
 * ajoutées ensuite et doivent gagner pour `/Items/Latest` et les images.
 */
export async function mockDetailsRoutes(page: Page): Promise<void> {
	const json = (
		route: import('@playwright/test').Route,
		body: unknown,
		status = 200
	): Promise<void> =>
		route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

	await page.route((url) => /^\/UserFavoriteItems\/[^/]+$/.test(url.pathname), (route) =>
		json(route, { IsFavorite: true })
	);
	await page.route((url) => /^\/UserPlayedItems\/[^/]+$/.test(url.pathname), (route) =>
		json(route, { Played: true })
	);
	// Note numérique (#231) : le serveur recalcule `Likes` au seuil 6,5.
	await page.route((url) => /^\/UserItems\/[^/]+\/UserData$/.test(url.pathname), (route) => {
		const body = (route.request().postDataJSON() ?? {}) as { Rating?: number };
		const rating = body.Rating ?? 0;
		return json(route, { Rating: rating, Likes: rating >= 7 });
	});

	await page.route((url) => /^\/Users\/[^/]+\/Items\/[^/]+\/LocalTrailers$/.test(url.pathname), (route) =>
		json(route, [{ Id: 'trailer-matrix', Name: 'Bande-annonce', Type: 'Trailer' }])
	);

	await page.route((url) => /^\/Items\/[^/]+\/Similar$/.test(url.pathname), (route) => {
		const id = new URL(route.request().url()).pathname.split('/')[2] ?? '';
		return json(route, query(similarFor(id)));
	});

	await page.route((url) => /^\/Shows\/[^/]+\/Seasons$/.test(url.pathname), (route) =>
		json(route, query([season]))
	);
	await page.route((url) => /^\/Shows\/[^/]+\/Episodes$/.test(url.pathname), (route) =>
		json(route, query(EPISODES))
	);

	await page.route((url) => url.pathname === '/Items', (route) => {
		const params = new URL(route.request().url()).searchParams;
		if (params.get('parentId') === ALBUM_ID) return json(route, query([track]));
		return json(route, query([movie]));
	});

	await page.route((url) => /^\/Items\/[^/]+$/.test(url.pathname), (route) => {
		const id = new URL(route.request().url()).pathname.split('/')[2] ?? '';
		const item = ITEMS.get(id);
		if (!item) return json(route, { message: 'missing' }, 404);
		return json(route, item);
	});
}

import type {
	BaseItemDto,
	BaseItemDtoQueryResult
} from '@jellyfin/sdk/lib/generated-client/models';

/**
 * Réponses des sections d'accueil, alignées sur les appels de la référence
 * (`src/components/homesections/sections/*.ts`) et sur la médiathèque de fixtures :
 * un film en cours (Matrix), deux épisodes « à suivre » (Severance) et les derniers
 * ajouts des trois bibliothèques (`librariesResponse`).
 */

const SERVER_ID = '9c8f0e0a1b2c4d3e8f7a6b5c4d3e2f10';

const MATRIX_ID = '7a6b5c4d3e2f10908172a3b4c5d6e7f8';
const RESUME_EPISODE_ID = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
const NEXT_UP_EPISODE_ONE = 'b2c3d4e5f60718293a4b5c6d7e8f90a1';
const NEXT_UP_EPISODE_TWO = 'c3d4e5f60718293a4b5c6d7e8f90a1b2';
const SERIES_ID = '5e4d3c2b1a09182736455463728190a1';

export const resumeMovie: BaseItemDto = {
	Name: 'The Matrix',
	OriginalTitle: 'The Matrix',
	ServerId: SERVER_ID,
	Id: MATRIX_ID,
	SortName: 'matrix',
	PremiereDate: '1999-03-31T00:00:00.0000000Z',
	RunTimeTicks: 81600000000,
	ProductionYear: 1999,
	IsFolder: false,
	Type: 'Movie',
	MediaType: 'Video',
	Overview:
		'Un informaticien mène une double vie jusqu’au jour où il apprend que le monde qu’il connaît n’est qu’une simulation contrôlée par des machines. Recruté par un groupe de rebelles, il découvre l’étendue de ses pouvoirs.',
	UserData: {
		PlayedPercentage: 41.2,
		PlaybackPositionTicks: 33619200000,
		PlayCount: 1,
		IsFavorite: false,
		Played: false,
		Key: MATRIX_ID,
		ItemId: MATRIX_ID
	},
	ImageTags: { Primary: 'c3d4e5f60718293a4b5c6d7e8f90a1b2' },
	BackdropImageTags: ['d4e5f60718293a4b5c6d7e8f90a1b2c3']
};

export const resumeEpisode: BaseItemDto = {
	Name: 'Defiant Jazz',
	ServerId: SERVER_ID,
	Id: RESUME_EPISODE_ID,
	SeriesId: SERIES_ID,
	SeriesName: 'Severance',
	SeasonName: 'Season 1',
	ParentIndexNumber: 1,
	IndexNumber: 7,
	RunTimeTicks: 28800000000,
	ProductionYear: 2022,
	IsFolder: false,
	Type: 'Episode',
	MediaType: 'Video',
	UserData: {
		PlayedPercentage: 12.5,
		PlaybackPositionTicks: 3600000000,
		PlayCount: 0,
		IsFavorite: false,
		Played: false,
		Key: RESUME_EPISODE_ID,
		ItemId: RESUME_EPISODE_ID
	},
	SeriesPrimaryImageTag: 'e5f60718293a4b5c6d7e8f90a1b2c3d4',
	ImageTags: {},
	BackdropImageTags: []
};

/** `GET /UserItems/Resume?mediaTypes=Video`. */
export const resumeResponse = {
	Items: [resumeMovie, resumeEpisode],
	TotalRecordCount: 2,
	StartIndex: 0
} satisfies BaseItemDtoQueryResult;

export const resumeAudioResponse = {
	Items: [],
	TotalRecordCount: 0,
	StartIndex: 0
} satisfies BaseItemDtoQueryResult;

export const resumeBookResponse = {
	Items: [],
	TotalRecordCount: 0,
	StartIndex: 0
} satisfies BaseItemDtoQueryResult;

export const nextUpEpisodeOne: BaseItemDto = {
	Name: 'The We We Are',
	ServerId: SERVER_ID,
	Id: NEXT_UP_EPISODE_ONE,
	SeriesId: SERIES_ID,
	SeriesName: 'Severance',
	SeasonName: 'Season 1',
	ParentIndexNumber: 1,
	IndexNumber: 9,
	RunTimeTicks: 30000000000,
	ProductionYear: 2022,
	IsFolder: false,
	Type: 'Episode',
	MediaType: 'Video',
	UserData: {
		PlayedPercentage: 0,
		PlaybackPositionTicks: 0,
		PlayCount: 0,
		IsFavorite: false,
		Played: false,
		Key: NEXT_UP_EPISODE_ONE,
		ItemId: NEXT_UP_EPISODE_ONE
	},
	SeriesPrimaryImageTag: 'e5f60718293a4b5c6d7e8f90a1b2c3d4',
	ImageTags: {},
	BackdropImageTags: []
};

export const nextUpEpisodeTwo: BaseItemDto = {
	Name: 'Chikhai Bardo',
	ServerId: SERVER_ID,
	Id: NEXT_UP_EPISODE_TWO,
	SeriesId: SERIES_ID,
	SeriesName: 'Severance',
	SeasonName: 'Season 2',
	ParentIndexNumber: 2,
	IndexNumber: 7,
	RunTimeTicks: 29400000000,
	ProductionYear: 2025,
	IsFolder: false,
	Type: 'Episode',
	MediaType: 'Video',
	UserData: {
		PlayedPercentage: 0,
		PlaybackPositionTicks: 0,
		PlayCount: 0,
		IsFavorite: false,
		Played: false,
		Key: NEXT_UP_EPISODE_TWO,
		ItemId: NEXT_UP_EPISODE_TWO
	},
	SeriesPrimaryImageTag: 'e5f60718293a4b5c6d7e8f90a1b2c3d4',
	ImageTags: {},
	BackdropImageTags: []
};

/** `GET /Shows/NextUp`. */
export const nextUpResponse = {
	Items: [nextUpEpisodeOne, nextUpEpisodeTwo],
	TotalRecordCount: 2,
	StartIndex: 0
} satisfies BaseItemDtoQueryResult;

const FILMS_VIEW_ID = '11111111111111111111111111111111';
const SERIES_VIEW_ID = '22222222222222222222222222222222';
const MUSIC_VIEW_ID = '33333333333333333333333333333333';

const duneMovie: BaseItemDto = {
	Name: 'Dune: Part Two',
	ServerId: SERVER_ID,
	Id: '3f2b1a4c5d6e7f8091a2b3c4d5e6f708',
	SortName: 'dune part two',
	PremiereDate: '2024-02-27T00:00:00.0000000Z',
	RunTimeTicks: 99600000000,
	ProductionYear: 2024,
	IsFolder: false,
	Type: 'Movie',
	MediaType: 'Video',
	Overview:
		'Paul Atréides rejoint les Fremen sur Arrakis pour venger sa famille et empêcher une guerre qui ravagerait l’univers connu.',
	UserData: {
		PlayedPercentage: 0,
		PlaybackPositionTicks: 0,
		PlayCount: 0,
		IsFavorite: true,
		Played: false,
		Key: '3f2b1a4c5d6e7f8091a2b3c4d5e6f708',
		ItemId: '3f2b1a4c5d6e7f8091a2b3c4d5e6f708'
	},
	ImageTags: { Primary: 'a1b2c3d4e5f60718293a4b5c6d7e8f90' },
	BackdropImageTags: ['b2c3d4e5f60718293a4b5c6d7e8f90a1']
};

const severanceSeries: BaseItemDto = {
	Name: 'Severance',
	ServerId: SERVER_ID,
	Id: SERIES_ID,
	SortName: 'severance',
	PremiereDate: '2022-02-18T00:00:00.0000000Z',
	RunTimeTicks: 0,
	ProductionYear: 2022,
	IsFolder: true,
	Type: 'Series',
	MediaType: 'Video',
	UserData: {
		PlayedPercentage: 0,
		PlaybackPositionTicks: 0,
		PlayCount: 0,
		IsFavorite: false,
		Played: false,
		UnplayedItemCount: 5,
		Key: SERIES_ID,
		ItemId: SERIES_ID
	},
	ChildCount: 19,
	RecursiveItemCount: 19,
	ImageTags: { Primary: 'e5f60718293a4b5c6d7e8f90a1b2c3d4' },
	BackdropImageTags: ['f60718293a4b5c6d7e8f90a1b2c3d4e5']
};

const album: BaseItemDto = {
	Name: 'Random Access Memories',
	ServerId: SERVER_ID,
	Id: 'd1c2b3a495867768594a3b2c1d0e9f8a',
	SortName: 'random access memories',
	PremiereDate: '2013-05-17T00:00:00.0000000Z',
	RunTimeTicks: 44520000000,
	ProductionYear: 2013,
	IsFolder: true,
	Type: 'MusicAlbum',
	MediaType: 'Audio',
	AlbumArtist: 'Daft Punk',
	UserData: {
		PlayedPercentage: 0,
		PlaybackPositionTicks: 0,
		PlayCount: 0,
		IsFavorite: false,
		Played: false,
		Key: 'd1c2b3a495867768594a3b2c1d0e9f8a',
		ItemId: 'd1c2b3a495867768594a3b2c1d0e9f8a'
	},
	ImageTags: { Primary: '0a1b2c3d4e5f60718293a4b5c6d7e8f9' },
	BackdropImageTags: []
};

/** `GET /Items/Latest?parentId=<Films>` — la route renvoie un tableau nu. */
export const latestMoviesResponse: BaseItemDto[] = [duneMovie, resumeMovie];

/** `GET /Items/Latest?parentId=<Séries>`. */
export const latestShowsResponse: BaseItemDto[] = [severanceSeries];

/** `GET /Items/Latest?parentId=<Musique>`. */
export const latestMusicResponse: BaseItemDto[] = [album];

/** Réponse vide commune aux sections sans contenu. */
export const emptyQueryResult: BaseItemDtoQueryResult = {
	Items: [],
	TotalRecordCount: 0,
	StartIndex: 0
};

export const HOME_VIEW_IDS = {
	films: FILMS_VIEW_ID,
	series: SERIES_VIEW_ID,
	music: MUSIC_VIEW_ID
} as const;

/** Derniers ajouts par identifiant de vue, pour les handlers MSW et Playwright. */
export function latestForView(parentId: string | null): BaseItemDto[] {
	switch (parentId) {
		case FILMS_VIEW_ID:
			return latestMoviesResponse;
		case SERIES_VIEW_ID:
			return latestShowsResponse;
		case MUSIC_VIEW_ID:
			return latestMusicResponse;
		default:
			return [];
	}
}

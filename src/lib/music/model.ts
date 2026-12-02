/**
 * Modèle de la page `#/music`, aligné sur `jellyfin-web@6d967b1`
 * (`src/apps/modern/routes/music`, `features/libraries/constants/views/music.ts`,
 * `SortButton.tsx`, `useGenres.ts` et `GenresSectionContainer.tsx`).
 *
 * Le module ne fait aucun appel réseau : il décide des onglets, des tris, des
 * paramètres exacts et du contrat de file. Les stores et les composants les
 * consomment tels quels.
 */
import type {
	GenreApiGetGenresRequest,
	ItemSortBy,
	LibraryApiGetItemsRequest,
	PersonApiGetPersonsRequest,
	SortOrder
} from '../api/index.js';
import type { CardShape } from '../ui/media-card/image.js';
import type { MediaGridSort } from '../media-grid/routes.js';

export type MusicTabId = 'albums' | 'albumartists' | 'songs' | 'genres';

export interface MusicTab {
	readonly id: MusicTabId;
	/** Clé du catalogue Jellyfin (onglet de la référence). */
	readonly labelKey: string;
	/** `LibraryTab` de la référence, base de la clé de préférence. */
	readonly viewType: string;
	readonly shape: CardShape;
	readonly sortable: boolean;
	readonly playable: boolean;
}

export const MUSIC_TABS: readonly MusicTab[] = [
	{
		id: 'albums',
		labelKey: 'Albums',
		viewType: 'albums',
		shape: 'square',
		sortable: true,
		playable: true
	},
	{
		id: 'albumartists',
		labelKey: 'HeaderAlbumArtists',
		viewType: 'albumartists',
		shape: 'square',
		sortable: false,
		playable: false
	},
	{
		id: 'songs',
		labelKey: 'Songs',
		viewType: 'songs',
		shape: 'square',
		sortable: true,
		playable: true
	},
	{
		id: 'genres',
		labelKey: 'Genres',
		viewType: 'genres',
		shape: 'square',
		sortable: false,
		playable: false
	}
];

export const defaultMusicTab: MusicTab = MUSIC_TABS[0]!;

export function getMusicTab(id: string | null | undefined): MusicTab | null {
	return MUSIC_TABS.find((tab) => tab.id === id) ?? null;
}

export interface MusicSortOption {
	readonly id: string;
	readonly labelKey: string;
	readonly sortBy: readonly ItemSortBy[];
}

/** `SortButton.tsx` → `sortOptionsMapping[LibraryTab.Albums]`. */
export const ALBUMS_SORT_OPTIONS: readonly MusicSortOption[] = [
	{ id: 'name', labelKey: 'Name', sortBy: ['SortName'] },
	{ id: 'random', labelKey: 'OptionRandom', sortBy: ['Random'] },
	{ id: 'albumArtist', labelKey: 'AlbumArtist', sortBy: ['AlbumArtist', 'SortName'] },
	{
		id: 'communityRating',
		labelKey: 'OptionCommunityRating',
		sortBy: ['CommunityRating', 'SortName']
	},
	{ id: 'criticRating', labelKey: 'OptionCriticRating', sortBy: ['CriticRating', 'SortName'] },
	{
		id: 'releaseDate',
		labelKey: 'OptionReleaseDate',
		sortBy: ['ProductionYear', 'PremiereDate', 'SortName']
	},
	{ id: 'dateAdded', labelKey: 'OptionDateAdded', sortBy: ['DateCreated', 'SortName'] }
];

/** `SortButton.tsx` → `sortOptionsMapping[LibraryTab.Songs]`. */
export const SONGS_SORT_OPTIONS: readonly MusicSortOption[] = [
	{ id: 'trackName', labelKey: 'OptionTrackName', sortBy: ['Name'] },
	{ id: 'random', labelKey: 'OptionRandom', sortBy: ['Random'] },
	{ id: 'album', labelKey: 'Album', sortBy: ['Album', 'AlbumArtist', 'SortName'] },
	{ id: 'albumArtist', labelKey: 'AlbumArtist', sortBy: ['AlbumArtist', 'Album', 'SortName'] },
	{ id: 'artist', labelKey: 'Artist', sortBy: ['Artist', 'Album', 'SortName'] },
	{ id: 'dateAdded', labelKey: 'OptionDateAdded', sortBy: ['DateCreated', 'SortName'] },
	{ id: 'datePlayed', labelKey: 'OptionDatePlayed', sortBy: ['DatePlayed', 'SortName'] },
	{ id: 'playCount', labelKey: 'OptionPlayCount', sortBy: ['PlayCount', 'SortName'] },
	{
		id: 'releaseDate',
		labelKey: 'OptionReleaseDate',
		sortBy: ['ProductionYear', 'PremiereDate', 'AlbumArtist', 'Album', 'SortName']
	},
	{ id: 'runtime', labelKey: 'Runtime', sortBy: ['Runtime', 'AlbumArtist', 'Album', 'SortName'] }
];

/** Taille de page de `userSettings.libraryPageSize()` (défaut 100). */
export const MUSIC_PAGE_SIZE = 100;

/** `GENRES_PAGE_SIZE` de `useGenres.ts`. */
export const GENRES_PAGE_SIZE = 10;

/** Nombre d'albums par section de genre (`GenresSectionContainer.tsx`). */
export const GENRE_ALBUMS_LIMIT = 25;

export const MUSIC_FIELDS = ['MediaSourceCount', 'PrimaryImageAspectRatio'] as const;
export const MUSIC_IMAGE_TYPES = ['Primary', 'Backdrop'] as const;

/** Mêmes champs que la section de genre de la référence (ordre compris). */
export const GENRE_ALBUM_FIELDS = ['PrimaryImageAspectRatio', 'MediaSourceCount'] as const;

const DEFAULT_SORT: MediaGridSort = { sortBy: ['SortName'], sortOrder: 'Ascending' };

export function musicSortOptions(tab: MusicTabId): readonly MusicSortOption[] {
	if (tab === 'albums') return ALBUMS_SORT_OPTIONS;
	if (tab === 'songs') return SONGS_SORT_OPTIONS;
	return [];
}

/** Retrouve l'option correspondant à un tri, sinon `null`. */
export function musicSortOptionId(tab: MusicTabId, sortBy: readonly string[]): string | null {
	return (
		musicSortOptions(tab).find(
			(candidate) =>
				candidate.sortBy.length === sortBy.length &&
				candidate.sortBy.every((value, index) => value === sortBy[index])
		)?.id ?? null
	);
}

/**
 * Un tri stocké inconnu (ancienne préférence, version future) retombe sur le
 * défaut de la référence : `SortName` croissant.
 */
export function resolveMusicSort(
	tab: MusicTabId,
	sort: { sortBy: readonly string[]; sortOrder: SortOrder }
): MediaGridSort {
	const known = musicSortOptionId(tab, sort.sortBy) !== null;
	return {
		sortBy: (known ? [...sort.sortBy] : [...DEFAULT_SORT.sortBy]) as ItemSortBy[],
		sortOrder: sort.sortOrder
	};
}

function withParent<T extends object>(
	request: T,
	parentId?: string | null
): T & { parentId?: string } {
	if (!parentId) return request;
	return { ...request, parentId };
}

export function buildAlbumsRequest(
	userId: string,
	sort: MediaGridSort,
	startIndex: number,
	parentId?: string | null
): LibraryApiGetItemsRequest {
	return withParent(
		{
			userId,
			recursive: true,
			includeItemTypes: ['MusicAlbum'],
			fields: [...MUSIC_FIELDS],
			imageTypeLimit: 1,
			enableImageTypes: [...MUSIC_IMAGE_TYPES],
			sortBy: [...sort.sortBy],
			sortOrder: [sort.sortOrder],
			limit: MUSIC_PAGE_SIZE,
			startIndex
		},
		parentId
	);
}

export function buildSongsRequest(
	userId: string,
	sort: MediaGridSort,
	startIndex: number,
	parentId?: string | null
): LibraryApiGetItemsRequest {
	return withParent(
		{
			userId,
			recursive: true,
			includeItemTypes: ['Audio'],
			fields: [...MUSIC_FIELDS],
			imageTypeLimit: 1,
			enableImageTypes: [...MUSIC_IMAGE_TYPES],
			sortBy: [...sort.sortBy],
			sortOrder: [sort.sortOrder],
			limit: MUSIC_PAGE_SIZE,
			startIndex
		},
		parentId
	);
}

export function buildAlbumArtistsRequest(
	userId: string,
	startIndex: number,
	parentId?: string | null
): PersonApiGetPersonsRequest {
	return withParent(
		{
			userId,
			personTypes: ['AlbumArtist'],
			fields: [...MUSIC_FIELDS],
			enableImageTypes: [...MUSIC_IMAGE_TYPES],
			limit: MUSIC_PAGE_SIZE,
			startIndex
		},
		parentId
	);
}

export function buildGenresRequest(
	userId: string,
	startIndex: number,
	parentId?: string | null
): GenreApiGetGenresRequest {
	return withParent(
		{
			userId,
			includeItemTypes: ['MusicAlbum'],
			sortBy: ['SortName'],
			sortOrder: ['Ascending'],
			enableTotalRecordCount: false,
			limit: GENRES_PAGE_SIZE,
			startIndex
		},
		parentId
	);
}

export function buildGenreAlbumsRequest(
	userId: string,
	genreId: string,
	parentId?: string | null
): LibraryApiGetItemsRequest {
	return withParent(
		{
			userId,
			sortBy: ['Random'],
			sortOrder: ['Ascending'],
			includeItemTypes: ['MusicAlbum'],
			recursive: true,
			fields: [...GENRE_ALBUM_FIELDS],
			imageTypeLimit: 1,
			enableImageTypes: ['Primary'],
			limit: GENRE_ALBUMS_LIMIT,
			genreIds: [genreId],
			enableTotalRecordCount: false
		},
		parentId
	);
}

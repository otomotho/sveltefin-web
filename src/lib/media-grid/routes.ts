/**
 * Paramètres de grille des bibliothèques, calqués sur les onglets de contenu de
 * `jellyfin-web@6d967b1` :
 *
 * - `tv` → `tvShowsViews[0]` (`LibraryTab.Series`, onglet « Séries ») ;
 * - `movies` → `moviesViews[0]` (`LibraryTab.Movies`) ;
 * - `mixed` → `mixedViews[2]` (`LibraryTab.Mixed`) ;
 * - `homevideos` → `homeVideosViews[3]` (`LibraryTab.Videos`).
 *
 * Les routes nues `#/tv`, `#/movies`, `#/mixed`, `#/homevideos` n'ont pas de
 * `topParentId` : le périmètre est donc l'ensemble des médias du type demandé.
 * L'état d'URL et la bibliothèque parente sont traités par #29.
 */
import type {
	BaseItemKind,
	ItemSortBy,
	LibraryApiGetItemsRequest,
	SortOrder
} from '../api/index.js';
import type { CardShape } from '../ui/media-card/image.js';

export type MediaGridRouteId =
	| 'tv'
	| 'movies'
	| 'mixed'
	| 'homevideos'
	| 'boxsets'
	| 'playlists';

export interface MediaGridSort {
	readonly sortBy: readonly ItemSortBy[];
	readonly sortOrder: SortOrder;
}

export interface MediaGridRoute {
	readonly id: MediaGridRouteId;
	/** Clé de titre du catalogue Jellyfin. */
	readonly titleKey: string;
	/** Type d'onglet de la référence, base de la clé de préférence. */
	readonly viewType:
		| 'series'
		| 'movies'
		| 'mixed'
		| 'videos'
		| 'collections'
		| 'playlists';
	readonly includeItemTypes: readonly BaseItemKind[];
	readonly recursive: boolean;
	readonly defaultSortBy: readonly ItemSortBy[];
	readonly shape: CardShape;
}

/** Taille de page de `userSettings.libraryPageSize()` (défaut 100). */
export const GRID_PAGE_SIZE = 100;

/** Champs de `getItemFieldsEnum` pour les onglets vidéo (`ImageType.Primary`). */
export const MEDIA_GRID_FIELDS = ['MediaSourceCount', 'PrimaryImageAspectRatio'] as const;

/** `enableImageTypes: [libraryViewSettings.ImageType, ImageType.Backdrop]`. */
export const MEDIA_GRID_IMAGE_TYPES = ['Primary', 'Backdrop'] as const;

export const MEDIA_GRID_ROUTES = {
	tv: {
		id: 'tv',
		titleKey: 'Shows',
		viewType: 'series',
		includeItemTypes: ['Series'],
		recursive: true,
		defaultSortBy: ['SortName'],
		shape: 'portrait'
	},
	movies: {
		id: 'movies',
		titleKey: 'Movies',
		viewType: 'movies',
		includeItemTypes: ['Movie'],
		recursive: true,
		defaultSortBy: ['SortName'],
		shape: 'portrait'
	},
	mixed: {
		id: 'mixed',
		titleKey: 'MixedMoviesShows',
		viewType: 'mixed',
		includeItemTypes: ['Movie', 'Series'],
		recursive: true,
		defaultSortBy: ['SortName'],
		shape: 'backdrop'
	},
	homevideos: {
		id: 'homevideos',
		titleKey: 'HeaderVideos',
		viewType: 'videos',
		includeItemTypes: ['Video'],
		recursive: true,
		defaultSortBy: ['SortName'],
		shape: 'square'
	},
	/**
	 * `boxSetsViews[0]` (`LibraryTab.Collections`) : `boxsets` sans `topParentId`
	 * couvre toutes les collections du serveur.
	 */
	boxsets: {
		id: 'boxsets',
		titleKey: 'Collections',
		viewType: 'collections',
		includeItemTypes: ['BoxSet'],
		recursive: true,
		defaultSortBy: ['SortName'],
		shape: 'portrait'
	},
	playlists: {
		id: 'playlists',
		titleKey: 'Playlists',
		viewType: 'playlists',
		includeItemTypes: ['Playlist'],
		recursive: true,
		defaultSortBy: ['SortName'],
		shape: 'square'
	}
} as const satisfies Record<MediaGridRouteId, MediaGridRoute>;

export function getMediaGridRoute(id: string | null | undefined): MediaGridRoute | null {
	if (!id) return null;
	if (Object.hasOwn(MEDIA_GRID_ROUTES, id)) {
		return MEDIA_GRID_ROUTES[id as MediaGridRouteId];
	}
	return null;
}

export interface MediaGridSortOption {
	readonly id: string;
	/** Libellé du catalogue Jellyfin (mêmes options que `SortButton`). */
	readonly labelKey: string;
	readonly sortBy: readonly ItemSortBy[];
}

/** Les quatre tris de base demandés : nom, année, date d'ajout, note. */
export const MEDIA_GRID_SORT_OPTIONS: readonly MediaGridSortOption[] = [
	{ id: 'name', labelKey: 'Name', sortBy: ['SortName'] },
	{
		id: 'releaseDate',
		labelKey: 'OptionReleaseDate',
		sortBy: ['ProductionYear', 'PremiereDate', 'SortName']
	},
	{ id: 'dateAdded', labelKey: 'OptionDateAdded', sortBy: ['DateCreated', 'SortName'] },
	{
		id: 'communityRating',
		labelKey: 'OptionCommunityRating',
		sortBy: ['CommunityRating', 'SortName']
	}
];

export function sortOptionId(sortBy: readonly string[]): string | null {
	const option = MEDIA_GRID_SORT_OPTIONS.find(
		(candidate) =>
			candidate.sortBy.length === sortBy.length &&
			candidate.sortBy.every((value, index) => value === sortBy[index])
	);
	return option?.id ?? null;
}

export interface MediaGridQuery {
	readonly includeItemTypes: readonly BaseItemKind[];
	readonly recursive: boolean;
}

export function buildMediaGridRequest(
	route: MediaGridQuery,
	userId: string,
	sort: MediaGridSort,
	startIndex: number
): LibraryApiGetItemsRequest {
	return {
		userId,
		recursive: route.recursive,
		includeItemTypes: [...route.includeItemTypes],
		fields: [...MEDIA_GRID_FIELDS],
		imageTypeLimit: 1,
		enableImageTypes: [...MEDIA_GRID_IMAGE_TYPES],
		sortBy: [...sort.sortBy],
		sortOrder: [sort.sortOrder],
		limit: GRID_PAGE_SIZE,
		startIndex
	};
}

/**
 * Paramètres de grille des bibliothèques, calqués sur les onglets de contenu de
 * `jellyfin-web@6d967b1` :
 *
 * - `tv` → `tvShowsViews[0]` (`LibraryTab.Series`, onglet « Séries ») ;
 * - `movies` → `moviesViews[0]` (`LibraryTab.Movies`) ;
 * - `mixed` → `mixedViews[2]` (`LibraryTab.Mixed`) ;
 * - `homevideos` → `homeVideosViews[3]` (`LibraryTab.Videos`) ;
 * - `musicvideos` → `musicVideosViews[2]` (`LibraryTab.MusicVideos`) ;
 * - `playlists` → `playlistsViews[0]` (`LibraryTab.Playlists`) ;
 * - `books` → `booksViews[1]` (`LibraryTab.Books`, onglet « Livres »).
 *
 * La référence liste `AudioBook` et `Book` dans l'onglet livres
 * (`booksViews[1]`) : la grille demande les deux types. Un livre audio s'ouvre
 * sur sa fiche comme un livre ; c'est la fiche qui choisit le lecteur (EPUB,
 * PDF, comics, ou fichier audio pour un livre audio).
 *
 * Les routes nues `#/tv`, `#/movies`, `#/mixed`, `#/homevideos`, `#/musicvideos`,
 * `#/playlists` n'ont pas de `topParentId` : le périmètre est donc l'ensemble des
 * médias du type demandé. L'état d'URL et la bibliothèque parente sont traités
 * par #29.
 */
import type {
	BaseItemKind,
	ItemSortBy,
	LibraryApiGetItemsRequest,
	SortOrder
} from '../api/index.js';
import type { CardShape } from '../ui/media-card/image.js';
import { buildFiltersQuery, type MediaGridFilters } from './filters.js';

export type MediaGridRouteId =
	| 'tv'
	| 'movies'
	| 'mixed'
	| 'homevideos'
	| 'boxsets'
	| 'musicvideos'
	| 'playlists'
	| 'books';

export interface MediaGridSort {
	readonly sortBy: readonly ItemSortBy[];
	readonly sortOrder: SortOrder;
}

export interface MediaGridSortOption {
	readonly id: string;
	/** Libellé du catalogue Jellyfin (mêmes options que `SortButton`). */
	readonly labelKey: string;
	readonly sortBy: readonly ItemSortBy[];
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
		| 'musicvideos'
		| 'playlists'
		| 'books';
	readonly includeItemTypes: readonly BaseItemKind[];
	readonly recursive: boolean;
	readonly defaultSortBy: readonly ItemSortBy[];
	readonly shape: CardShape;
	/** Tris de la référence propres à l'onglet ; défaut : les quatre tris de base. */
	readonly sortOptions?: readonly MediaGridSortOption[];
	/** `CardShape.Auto` : la forme suit la médiane des ratios d'image des items. */
	readonly autoShape?: boolean;
	/** `isBtnPlayAllEnabled` / `isBtnShuffleEnabled` de l'onglet de la référence. */
	readonly playable?: boolean;
}

/** Taille de page de `userSettings.libraryPageSize()` (défaut 100). */
export const GRID_PAGE_SIZE = 100;

/** Champs de `getItemFieldsEnum` pour les onglets vidéo (`ImageType.Primary`). */
export const MEDIA_GRID_FIELDS = ['MediaSourceCount', 'PrimaryImageAspectRatio'] as const;

/** `enableImageTypes: [libraryViewSettings.ImageType, ImageType.Backdrop]`. */
export const MEDIA_GRID_IMAGE_TYPES = ['Primary', 'Backdrop'] as const;

/** `SortButton.tsx` → `sortOptionsMapping[LibraryTab.MusicVideos]`. */
export const MUSIC_VIDEO_SORT_OPTIONS: readonly MediaGridSortOption[] = [
	{ id: 'name', labelKey: 'Name', sortBy: ['SortName'] },
	{ id: 'random', labelKey: 'OptionRandom', sortBy: ['Random'] },
	{
		id: 'communityRating',
		labelKey: 'OptionCommunityRating',
		sortBy: ['CommunityRating', 'SortName']
	},
	{ id: 'dateAdded', labelKey: 'OptionDateAdded', sortBy: ['DateCreated', 'SortName'] },
	{ id: 'datePlayed', labelKey: 'OptionDatePlayed', sortBy: ['DatePlayed', 'SortName'] },
	{
		id: 'parentalRating',
		labelKey: 'OptionParentalRating',
		sortBy: ['OfficialRating', 'SortName']
	},
	{ id: 'playCount', labelKey: 'OptionPlayCount', sortBy: ['PlayCount', 'SortName'] },
	{
		id: 'releaseDate',
		labelKey: 'OptionReleaseDate',
		sortBy: ['ProductionYear', 'PremiereDate', 'SortName']
	},
	{ id: 'runtime', labelKey: 'Runtime', sortBy: ['Runtime', 'SortName'] }
];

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
	musicvideos: {
		id: 'musicvideos',
		titleKey: 'MusicVideos',
		viewType: 'musicvideos',
		includeItemTypes: ['MusicVideo'],
		recursive: true,
		defaultSortBy: ['SortName'],
		// `CardShape.Auto` de la référence : carré sans ratio, 16:9 dès que la
		// médiane des images est panoramique (voir `autoCardShape`).
		shape: 'square',
		autoShape: true,
		playable: true,
		sortOptions: MUSIC_VIDEO_SORT_OPTIONS
	},
	playlists: {
		id: 'playlists',
		titleKey: 'Playlists',
		viewType: 'playlists',
		includeItemTypes: ['Playlist'],
		recursive: true,
		defaultSortBy: ['SortName'],
		shape: 'square'
	},
	books: {
		id: 'books',
		titleKey: 'Books',
		viewType: 'books',
		includeItemTypes: ['Book', 'AudioBook'],
		recursive: true,
		defaultSortBy: ['SortName'],
		shape: 'portrait'
	}
} as const satisfies Record<MediaGridRouteId, MediaGridRoute>;

export function getMediaGridRoute(id: string | null | undefined): MediaGridRoute | null {
	if (!id) return null;
	if (Object.hasOwn(MEDIA_GRID_ROUTES, id)) {
		return MEDIA_GRID_ROUTES[id as MediaGridRouteId];
	}
	return null;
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

/** Tris de la route ; les quatre tris de base quand l'onglet n'en déclare pas. */
export function getMediaGridSortOptions(route: MediaGridRoute): readonly MediaGridSortOption[] {
	return route.sortOptions ?? MEDIA_GRID_SORT_OPTIONS;
}

export function sortOptionId(
	sortBy: readonly string[],
	options: readonly MediaGridSortOption[] = MEDIA_GRID_SORT_OPTIONS
): string | null {
	const option = options.find(
		(candidate) =>
			candidate.sortBy.length === sortBy.length &&
			candidate.sortBy.every((value, index) => value === sortBy[index])
	);
	return option?.id ?? null;
}

export interface MediaGridQuery {
	readonly includeItemTypes: readonly BaseItemKind[];
	readonly recursive: boolean;
	/** `topParentId` du hash : limite la requête à une bibliothèque. */
	readonly parentId?: string;
}

export function buildMediaGridRequest(
	route: MediaGridQuery,
	userId: string,
	sort: MediaGridSort,
	startIndex: number,
	filters?: MediaGridFilters,
	parentId: string | null | undefined = route.parentId,
	nameStartsWith?: string | null
): LibraryApiGetItemsRequest {
	return {
		userId,
		recursive: route.recursive,
		includeItemTypes: [...route.includeItemTypes],
		fields: [...MEDIA_GRID_FIELDS],
		imageTypeLimit: 1,
		enableImageTypes: [...MEDIA_GRID_IMAGE_TYPES],
		...buildFiltersQuery(filters),
		...(parentId ? { parentId } : {}),
		...(nameStartsWith ? { nameStartsWith } : {}),
		sortBy: [...sort.sortBy],
		sortOrder: [sort.sortOrder],
		limit: GRID_PAGE_SIZE,
		startIndex
	};
}

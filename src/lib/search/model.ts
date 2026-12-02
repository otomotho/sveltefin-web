/**
 * Modèle de la recherche, calqué sur `jellyfin-web@6d967b1`
 * (`apps/legacy/features/search`).
 *
 * La référence interroge plusieurs endpoints en parallèle : le résultat
 * principal (`getItems`), les artistes et personnes (`/Persons`), les studios
 * (`/Studios`) et les vidéos hors films/épisodes/chaînes (`getItems`,
 * `mediaTypes: Video`). Chaque section n'est affichée que si elle a des
 * éléments, puis l'ensemble est trié par `SEARCH_SECTIONS_SORT_ORDER`.
 *
 * Le Live TV (`Programs`) est volontairement absent : le client n'a pas
 * d'écran ni de configuration Live TV en M2 (divergence documentée dans la PR).
 */
import type {
	BaseItemDto,
	BaseItemDtoQueryResult,
	BaseItemKind,
	ItemFields,
	LibraryApiGetItemsRequest,
	PersonApiGetPersonsRequest,
	StudioApiGetStudiosRequest
} from '../api/index.js';
import type { CardShape } from '../ui/media-card/image.js';

/** `useDebounceValue(query, 500)` dans la référence. */
export const SEARCH_DEBOUNCE_MS = 500;

/** `QUERY_OPTIONS.limit` de la référence. */
export const SEARCH_LIMIT = 100;

/** `useSearchItems` passe `limit: 800` au résultat principal. */
export const SEARCH_MAIN_LIMIT = 800;

/** `QUERY_OPTIONS.fields`. */
export const SEARCH_FIELDS: readonly ItemFields[] = [
	'PrimaryImageAspectRatio',
	'CanDelete',
	'MediaSourceCount'
];

/** `QUERY_OPTIONS.enableTotalRecordCount`. */
export const SEARCH_ENABLE_TOTAL_RECORD_COUNT = false;

/** `QUERY_OPTIONS.imageTypeLimit`. */
export const SEARCH_IMAGE_TYPE_LIMIT = 1;

/** Types demandés hors bibliothèque (dans l'ordre de `getItemTypesFromCollectionType`). */
export const SEARCH_DEFAULT_ITEM_TYPES: readonly BaseItemKind[] = [
	'Movie',
	'Series',
	'Episode',
	'Playlist',
	'MusicAlbum',
	'Audio',
	'TvChannel',
	'PhotoAlbum',
	'Photo',
	'AudioBook',
	'Book',
	'BoxSet'
];

/** `PersonKind.Artist` + `PersonKind.AlbumArtist` de la référence. */
export const ARTIST_PERSON_TYPES: readonly string[] = ['Artist', 'AlbumArtist'];

/** Ordre d'affichage des sections (`SEARCH_SECTIONS_SORT_ORDER`). */
export const SEARCH_SECTION_ORDER: readonly string[] = [
	'Movies',
	'Shows',
	'Episodes',
	'People',
	'Studios',
	'Playlists',
	'Artists',
	'Albums',
	'Songs',
	'HeaderVideos',
	'Programs',
	'Channels',
	'HeaderPhotoAlbums',
	'Photos',
	'HeaderAudioBooks',
	'Books',
	'Collections'
];

export interface SearchSection {
	readonly id: string;
	/** Clé i18n du titre (`Movies`, `People`, …). */
	readonly titleKey: string;
	readonly items: readonly BaseItemDto[];
	readonly shape: CardShape;
}

/** `getItemTypesFromCollectionType` de la référence. */
export function itemTypesForCollectionType(
	collectionType: string | null | undefined
): readonly BaseItemKind[] {
	switch (collectionType) {
		case 'movies':
			return ['Movie'];
		case 'tvshows':
			return ['Series', 'Episode'];
		case 'music':
			return ['Playlist', 'MusicAlbum', 'Audio'];
		default:
			return SEARCH_DEFAULT_ITEM_TYPES;
	}
}

/** `isPeopleEnabled` / `isStudiosEnabled` : globaux ou films/séries. */
export function searchPeopleEnabled(collectionType: string | null | undefined): boolean {
	return !collectionType || collectionType === 'movies' || collectionType === 'tvshows';
}

/** Les vidéos globales ne sont chargées que hors bibliothèque. */
export function searchVideosEnabled(collectionType: string | null | undefined): boolean {
	return !collectionType;
}

/** `getTitleFromType` de la référence ; `null` pour les types sans section propre. */
export function titleKeyForType(type: BaseItemKind | undefined): string | null {
	switch (type) {
		case 'Movie':
			return 'Movies';
		case 'Series':
			return 'Shows';
		case 'Episode':
			return 'Episodes';
		case 'Playlist':
			return 'Playlists';
		case 'MusicAlbum':
			return 'Albums';
		case 'Audio':
			return 'Songs';
		case 'LiveTvProgram':
			return 'Programs';
		case 'TvChannel':
			return 'Channels';
		case 'PhotoAlbum':
			return 'HeaderPhotoAlbums';
		case 'Photo':
			return 'Photos';
		case 'AudioBook':
			return 'HeaderAudioBooks';
		case 'Book':
			return 'Books';
		case 'BoxSet':
			return 'Collections';
		default:
			return null;
	}
}

/**
 * Forme de carte par section. La référence utilise `AutoOverflow` (ratio des
 * images) ; nos cartes réservent une géométrie fixe, donc on choisit la forme
 * dominante du type, documentée dans la PR.
 */
export function shapeForType(type: BaseItemKind | undefined): CardShape {
	switch (type) {
		case 'Episode':
		case 'Video':
		case 'LiveTvProgram':
			return 'backdrop';
		case 'MusicAlbum':
		case 'Audio':
		case 'Playlist':
		case 'PhotoAlbum':
		case 'Photo':
		case 'TvChannel':
		case 'Studio':
			return 'square';
		default:
			return 'portrait';
	}
}

export interface SearchRequestContext {
	readonly userId: string;
	readonly searchTerm: string;
	readonly parentId?: string | null;
}

/** `useSearchSuggestions` : favoris puis aléatoire, sans terme. */
export function buildSuggestionsRequest(
	userId: string,
	parentId?: string | null
): LibraryApiGetItemsRequest {
	return {
		userId,
		sortBy: ['IsFavoriteOrLiked', 'Random'],
		includeItemTypes: ['Movie', 'Series', 'MusicArtist'],
		limit: 20,
		recursive: true,
		imageTypeLimit: 0,
		enableImages: false,
		parentId: parentId ?? undefined,
		enableTotalRecordCount: false
	};
}

/** `fetchItemsByType` avec les paramètres de `useSearchItems`. */
export function buildMainSearchRequest(
	context: SearchRequestContext,
	includeItemTypes: readonly BaseItemKind[]
): LibraryApiGetItemsRequest {
	return {
		userId: context.userId,
		recursive: true,
		includeItemTypes: [...includeItemTypes],
		parentId: context.parentId ?? undefined,
		searchTerm: context.searchTerm,
		limit: SEARCH_MAIN_LIMIT,
		fields: [...SEARCH_FIELDS],
		enableTotalRecordCount: SEARCH_ENABLE_TOTAL_RECORD_COUNT,
		imageTypeLimit: SEARCH_IMAGE_TYPE_LIMIT
	};
}

/** `useVideoSearch` : vidéos hors films, épisodes et chaînes. */
export function buildVideoSearchRequest(context: SearchRequestContext): LibraryApiGetItemsRequest {
	return {
		userId: context.userId,
		recursive: true,
		mediaTypes: ['Video'],
		excludeItemTypes: ['Movie', 'Episode', 'TvChannel'],
		parentId: context.parentId ?? undefined,
		searchTerm: context.searchTerm,
		limit: SEARCH_LIMIT,
		fields: [...SEARCH_FIELDS],
		enableTotalRecordCount: SEARCH_ENABLE_TOTAL_RECORD_COUNT,
		imageTypeLimit: SEARCH_IMAGE_TYPE_LIMIT
	};
}

/**
 * `usePeopleSearch` avec `personTypes` (artistes).
 * `enableTotalRecordCount` n'est pas exposé par le SDK généré pour `/Persons`
 * (il est ignoré par le serveur) ; les autres options sont identiques.
 */
export function buildArtistSearchRequest(
	context: SearchRequestContext
): PersonApiGetPersonsRequest {
	return {
		userId: context.userId,
		searchTerm: context.searchTerm,
		personTypes: [...ARTIST_PERSON_TYPES],
		limit: SEARCH_LIMIT,
		fields: [...SEARCH_FIELDS],
		imageTypeLimit: SEARCH_IMAGE_TYPE_LIMIT
	};
}

/** `usePeopleSearch` avec `excludePersonTypes` (autres personnes). */
export function buildPeopleSearchRequest(
	context: SearchRequestContext
): PersonApiGetPersonsRequest {
	return {
		userId: context.userId,
		searchTerm: context.searchTerm,
		excludePersonTypes: [...ARTIST_PERSON_TYPES],
		limit: SEARCH_LIMIT,
		fields: [...SEARCH_FIELDS],
		imageTypeLimit: SEARCH_IMAGE_TYPE_LIMIT
	};
}

/** `useStudiosSearch`. */
export function buildStudioSearchRequest(
	context: SearchRequestContext
): StudioApiGetStudiosRequest {
	return {
		userId: context.userId,
		searchTerm: context.searchTerm,
		parentId: context.parentId ?? undefined,
		limit: SEARCH_LIMIT,
		fields: [...SEARCH_FIELDS],
		enableTotalRecordCount: SEARCH_ENABLE_TOTAL_RECORD_COUNT,
		imageTypeLimit: SEARCH_IMAGE_TYPE_LIMIT
	};
}

export interface SearchResponses {
	readonly main: BaseItemDtoQueryResult;
	readonly artists: BaseItemDtoQueryResult | null;
	readonly people: BaseItemDtoQueryResult | null;
	readonly studios: BaseItemDtoQueryResult | null;
	readonly videos: BaseItemDtoQueryResult | null;
	readonly itemTypes: readonly BaseItemKind[];
}

function section(
	titleKey: string,
	items: readonly BaseItemDto[] | null | undefined,
	shape: CardShape
): SearchSection | null {
	if (!items || items.length === 0) return null;
	return { id: titleKey, titleKey, items, shape };
}

function sectionFromType(type: BaseItemKind, items: readonly BaseItemDto[]): SearchSection | null {
	const titleKey = titleKeyForType(type);
	if (!titleKey) return null;
	return section(titleKey, items, shapeForType(type));
}

/** Assemble et trie les sections comme `useSearchItems` (`addSection` + `sortSections`). */
export function assembleSections(responses: SearchResponses): SearchSection[] {
	const sections: SearchSection[] = [];

	const artists = section('Artists', responses.artists?.Items, 'portrait');
	if (artists) sections.push(artists);

	const people = section('People', responses.people?.Items, 'portrait');
	if (people) sections.push(people);

	const studios = section('Studios', responses.studios?.Items, 'square');
	if (studios) sections.push(studios);

	const videos = section('HeaderVideos', responses.videos?.Items, 'backdrop');
	if (videos) sections.push(videos);

	const mainItems = responses.main.Items ?? [];
	for (const type of responses.itemTypes) {
		const typed = sectionFromType(
			type,
			mainItems.filter((item) => item.Type === type)
		);
		if (typed) sections.push(typed);
	}

	return sections.sort(
		(left, right) =>
			SEARCH_SECTION_ORDER.indexOf(left.titleKey) - SEARCH_SECTION_ORDER.indexOf(right.titleKey)
	);
}

/**
 * Domaine « items » : parcours et lecture des éléments (listes, dossiers,
 * filtres, vues, reprise, favoris, « vu », fichiers de livres) et édition de
 * leurs métadonnées et images (#59 : `updateItem`, `MetadataEditor`,
 * images locales et distantes, identification).
 */
import type {
	AlbumInfoRemoteSearchQuery,
	ArtistInfoRemoteSearchQuery,
	BaseItemDto,
	BaseItemDtoQueryResult,
	BookInfoRemoteSearchQuery,
	BoxSetInfoRemoteSearchQuery,
	ImageInfo,
	ImageProviderInfo,
	ImageType,
	MetadataEditorInfo,
	MovieInfoRemoteSearchQuery,
	MusicVideoInfoRemoteSearchQuery,
	PersonLookupInfoRemoteSearchQuery,
	QueryFilters,
	QueryFiltersLegacy,
	RemoteImageResult,
	RemoteSearchResult,
	SeriesInfoRemoteSearchQuery,
	SpecialViewOptionDto,
	TrailerInfoRemoteSearchQuery,
	UserItemDataDto
} from '@jellyfin/sdk/lib/generated-client/models';
import type {
	LibraryApiGetItemRequest,
	LibraryApiGetItemsRequest,
	LibraryApiGetLatestMediaRequest,
	LibraryApiGetLocalTrailersRequest,
	LibraryApiGetResumeItemsRequest,
	LibraryApiGetSimilarItemsRequest,
	LibraryApiRefreshItemRequest
} from '@jellyfin/sdk/lib/generated-client/api/library-api';
import type {
	FilterApiGetQueryFiltersLegacyRequest,
	FilterApiGetQueryFiltersRequest
} from '@jellyfin/sdk/lib/generated-client/api/filter-api';
import type { GenreApiGetGenreRequest } from '@jellyfin/sdk/lib/generated-client/api/genre-api';
import type { MusicGenreApiGetMusicGenreRequest } from '@jellyfin/sdk/lib/generated-client/api/music-genre-api';
import type {
	PersonApiGetPersonRequest,
	PersonApiGetPersonsRequest
} from '@jellyfin/sdk/lib/generated-client/api/person-api';
import type { StudioApiGetStudiosRequest } from '@jellyfin/sdk/lib/generated-client/api/studio-api';
import type { RemoteImageApiGetRemoteImagesRequest } from '@jellyfin/sdk/lib/generated-client/api/remote-image-api';
import type { UserViewApiGetUserViewsRequest } from '@jellyfin/sdk/lib/generated-client/api/user-view-api';
import type { AxiosResponse } from 'axios';
import type { ApiContext, ApiRequestOptions } from '../types.js';
import { encodeSegment } from '../types.js';

import { lazyImport } from '../lazy-sdk.js';

const filterApiSdk = lazyImport(() => import('@jellyfin/sdk/lib/utils/api/filter-api.js'));
const genreApiSdk = lazyImport(() => import('@jellyfin/sdk/lib/utils/api/genre-api.js'));
const imageApiSdk = lazyImport(() => import('@jellyfin/sdk/lib/utils/api/image-api.js'));
const itemLookupApiSdk = lazyImport(() => import('@jellyfin/sdk/lib/utils/api/item-lookup-api.js'));
const itemUpdateApiSdk = lazyImport(() => import('@jellyfin/sdk/lib/utils/api/item-update-api.js'));
const libraryApiSdk = lazyImport(() => import('@jellyfin/sdk/lib/utils/api/library-api.js'));
const musicGenreApiSdk = lazyImport(() => import('@jellyfin/sdk/lib/utils/api/music-genre-api.js'));
const personApiSdk = lazyImport(() => import('@jellyfin/sdk/lib/utils/api/person-api.js'));
const remoteImageApiSdk = lazyImport(
	() => import('@jellyfin/sdk/lib/utils/api/remote-image-api.js')
);
const studioApiSdk = lazyImport(() => import('@jellyfin/sdk/lib/utils/api/studio-api.js'));
const userDataApiSdk = lazyImport(() => import('@jellyfin/sdk/lib/utils/api/user-data-api.js'));
const userViewApiSdk = lazyImport(() => import('@jellyfin/sdk/lib/utils/api/user-view-api.js'));

/** Champs de recherche de l'identification, communs aux types d'élément. */
export interface RemoteSearchInfo {
	Name?: string;
	Year?: number;
	ProviderIds?: Record<string, string>;
}

export interface RemoteSearchQuery {
	/** Élément à réidentifier : ses métadonnées courantes alimentent la recherche. */
	ItemId?: string;
	SearchInfo: RemoteSearchInfo;
	IncludeDisabledProviders?: boolean;
}

/** Types acceptés par `/Items/RemoteSearch/{type}` (comme `canIdentify` de la référence). */
const REMOTE_SEARCH_TYPES = new Set([
	'Book',
	'BoxSet',
	'Movie',
	'MusicAlbum',
	'MusicArtist',
	'MusicVideo',
	'Person',
	'Series',
	'Trailer'
]);

export interface ItemsDomain {
	getItems(
		params?: LibraryApiGetItemsRequest,
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
	/**
	 * `GET /Items` borné aux enfants directs d'un dossier (`parentId`,
	 * `recursive: false`).
	 *
	 * La référence navigue dans les dossiers avec `getItems` (`ParentId` +
	 * `Recursive: false`, `list.js`). L'endpoint `/Environment/DirectoryContents`
	 * n'est pas utilisé : il est réservé aux administrateurs et renvoie des
	 * chemins absolus serveur, que l'écran ne doit jamais exposer. Même pipeline
	 * que `getItems` (trace, timeout, abort, erreurs).
	 */
	getDirectoryContents(
		params: LibraryApiGetItemsRequest & { parentId: string },
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
	/**
	 * `GET /Items/Filters` — filtres legacy (genres, tags, classifications,
	 * années) de l'onglet, comme `useQueryFiltersLegacy` de la référence.
	 */
	getQueryFiltersLegacy(
		params?: FilterApiGetQueryFiltersLegacyRequest,
		options?: ApiRequestOptions
	): Promise<QueryFiltersLegacy>;
	/** `GET /Items/Filters2` — filtres modernes (langues audio/sous-titres). */
	getQueryFilters(
		params?: FilterApiGetQueryFiltersRequest,
		options?: ApiRequestOptions
	): Promise<QueryFilters>;
	getItem(
		itemId: string,
		params?: Omit<LibraryApiGetItemRequest, 'itemId'>,
		options?: ApiRequestOptions
	): Promise<BaseItemDto>;
	/** `DELETE /Items/{id}` — supprime un élément (admin, média ou playlist). */
	deleteItem(itemId: string, options?: ApiRequestOptions): Promise<void>;
	getViews(
		params?: UserViewApiGetUserViewsRequest,
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
	/**
	 * `GET /Users/{id}/GroupingOptions` — dossiers regroupés proposés à
	 * l'utilisateur (page d'accueil des préférences, #46). Chemin de la
	 * référence ; le SDK généré route par `/UserViews/GroupingOptions?userId=…`.
	 */
	getGroupingOptions(userId: string, options?: ApiRequestOptions): Promise<SpecialViewOptionDto[]>;
	/** `GET /Persons` — personnes et artistes (recherche). */
	getPersons(
		params?: PersonApiGetPersonsRequest,
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
	/** `GET /Persons/{name}` — fiche d'une personne par son nom. */
	getPerson(
		name: string,
		params?: Omit<PersonApiGetPersonRequest, 'name'>,
		options?: ApiRequestOptions
	): Promise<BaseItemDto>;
	/** `GET /Genres/{name}` — genre par son nom. */
	getGenre(
		name: string,
		params?: Omit<GenreApiGetGenreRequest, 'genreName'>,
		options?: ApiRequestOptions
	): Promise<BaseItemDto>;
	/** `GET /MusicGenres/{name}` — genre musical par son nom. */
	getMusicGenre(
		name: string,
		params?: Omit<MusicGenreApiGetMusicGenreRequest, 'genreName'>,
		options?: ApiRequestOptions
	): Promise<BaseItemDto>;
	/** `GET /Studios` — studios (recherche). */
	getStudios(
		params?: StudioApiGetStudiosRequest,
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
	/** `GET /UserItems/Resume` — reprise de lecture (vidéo, audio, livres). */
	getResumeItems(
		params?: LibraryApiGetResumeItemsRequest,
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
	/** `GET /Items/Latest` — derniers ajouts d'une vue (tableau nu). */
	getLatestMedia(
		params?: LibraryApiGetLatestMediaRequest,
		options?: ApiRequestOptions
	): Promise<BaseItemDto[]>;
	/** `GET /Items/{id}/Similar` — médias similaires (12 par défaut côté appelant). */
	getSimilarItems(
		itemId: string,
		params?: Omit<LibraryApiGetSimilarItemsRequest, 'itemId'>,
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
	/**
	 * `GET /Items/{id}/Ancestors` — chaîne de parents jusqu'à la médiathèque.
	 * Permet de vérifier `EnabledFolders` sans supposer que `ParentId` est la vue.
	 */
	getItemAncestors(
		itemId: string,
		userId?: string,
		options?: ApiRequestOptions
	): Promise<BaseItemDto[]>;
	/**
	 * `GET /Items/{id}/Download` — fichier d'un livre (EPUB, PDF…).
	 * Même pipeline que les autres appels : timeout, abort, retry, erreurs et
	 * trace. Le corps binaire est rendu tel quel, sans passer par `fetch`.
	 */
	getBookFile(itemId: string, options?: ApiRequestOptions): Promise<ArrayBuffer>;
	/**
	 * `GET /Users/{id}/Items/{id}/LocalTrailers` — bandes-annonces locales
	 * (tableau nu), chemin de la référence ; `userId` est requis.
	 */
	getLocalTrailers(
		itemId: string,
		params?: Omit<LibraryApiGetLocalTrailersRequest, 'itemId'>,
		options?: ApiRequestOptions
	): Promise<BaseItemDto[]>;
	/** `GET /Items/{id}/Intros` — générique/intro associés à un élément. */
	getIntros(
		itemId: string,
		params?: { readonly userId?: string },
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
	/** `POST|DELETE /UserFavoriteItems/{id}` — favori de l'utilisateur courant. */
	setFavorite(
		itemId: string,
		userId: string,
		favorite: boolean,
		options?: ApiRequestOptions
	): Promise<UserItemDataDto>;
	/** `POST|DELETE /UserPlayedItems/{id}` — vu/non vu, avec date au marquage. */
	setPlayed(
		itemId: string,
		userId: string,
		played: boolean,
		datePlayed?: string,
		options?: ApiRequestOptions
	): Promise<UserItemDataDto>;
	/**
	 * `POST /Users/{userId}/Items/{id}/Rating?likes=…` — like/dislike historique.
	 *
	 * La release v12.4 n'affiche plus ce couple de boutons (favori seulement) et
	 * ne l'appelle donc pas ; nos anciens écrans l'utilisent encore. Jellyfin
	 * expose par ailleurs une vraie note numérique 0–10 via
	 * `setUserItemRating` (`POST /UserItems/{id}/UserData`), mesurée sur 12.4 :
	 * c'est le chemin à préférer pour une note par étoiles.
	 */
	updateUserItemRating(
		itemId: string,
		userId: string,
		likes: boolean | null,
		options?: ApiRequestOptions
	): Promise<UserItemDataDto>;
	/**
	 * `POST /UserItems/{id}/UserData?userId=…` — note numérique de l'utilisateur.
	 *
	 * Mesuré sur Jellyfin 12.4.0 : `Rating` accepte 0–10 (entier ou décimal ;
	 * 11 et -1 rendent HTTP 400), `null` est persisté comme 0, et une note
	 * ≥ 6,5 bascule `Likes` à true côté serveur (6,4 reste false). La release
	 * n'appelle jamais cet endpoint : c'est une extension déclarée dans
	 * `parity/api-extensions.json` (ADR-0016).
	 */
	setUserItemRating(
		itemId: string,
		userId: string,
		rating: number | null,
		options?: ApiRequestOptions
	): Promise<UserItemDataDto>;

	/*
	 * Éditeur de métadonnées (#59). Même pipeline que le reste du domaine.
	 */
	/** `GET /Items/{id}/MetadataEditor` — options de l'éditeur (langues, pays, ids externes…). */
	getMetadataEditorInfo(itemId: string, options?: ApiRequestOptions): Promise<MetadataEditorInfo>;
	/** `POST /Items/{id}` — remplace le DTO de l'élément (champs métadonnées éditables). */
	updateItem(itemId: string, item: BaseItemDto, options?: ApiRequestOptions): Promise<void>;
	/** `POST /Items/{id}/ContentType?contentType=…` — type de contenu d'une médiathèque. */
	updateItemContentType(
		itemId: string,
		contentType: string,
		options?: ApiRequestOptions
	): Promise<void>;
	/**
	 * `POST /Items/{id}/Refresh` — rafraîchissement ciblé. Les modes viennent du
	 * dialogue de la référence : `None` n'actualise pas, `FullRefresh` remplace.
	 */
	refreshItem(
		itemId: string,
		params?: Omit<LibraryApiRefreshItemRequest, 'itemId'>,
		options?: ApiRequestOptions
	): Promise<void>;

	/** `GET /Items/{id}/Images` — images existantes (type, index, dimensions). */
	getItemImageInfos(itemId: string, options?: ApiRequestOptions): Promise<ImageInfo[]>;
	/** `DELETE /Items/{id}/Images/{type}[/{index}]` — supprime une image. */
	deleteItemImage(
		itemId: string,
		imageType: ImageType,
		imageIndex?: number,
		options?: ApiRequestOptions
	): Promise<void>;
	/** `POST /Items/{id}/Images/{type}/{index}/Index?newIndex=…` — réordonne les backdrops. */
	updateItemImageIndex(
		itemId: string,
		imageType: ImageType,
		imageIndex: number,
		newIndex: number,
		options?: ApiRequestOptions
	): Promise<void>;
	/**
	 * `POST /Items/{id}/Images/{type}` — envoie le fichier brut en `image/*`.
	 * Le corps est un `Blob` (un `File` en navigateur) : le SDK ne fait aucune
	 * transformation, le serveur reçoit les octets de l'image.
	 */
	uploadItemImage(
		itemId: string,
		imageType: ImageType,
		body: Blob,
		options?: ApiRequestOptions
	): Promise<void>;
	/** `GET /Items/{id}/RemoteImages/Providers` — fournisseurs d'images distantes. */
	getRemoteImageProviders(
		itemId: string,
		options?: ApiRequestOptions
	): Promise<ImageProviderInfo[]>;
	/** `GET /Items/{id}/RemoteImages` — images distantes paginées, par type et langue. */
	getAvailableRemoteImages(
		itemId: string,
		params?: Omit<RemoteImageApiGetRemoteImagesRequest, 'itemId'>,
		options?: ApiRequestOptions
	): Promise<RemoteImageResult>;
	/** `POST /Items/{id}/RemoteImages/Download?type=…&imageUrl=…` — télécharge une image distante. */
	downloadRemoteImage(
		itemId: string,
		type: ImageType,
		imageUrl: string,
		options?: ApiRequestOptions
	): Promise<void>;
	/**
	 * `POST /Items/RemoteSearch/{type}` — résultats d'identification distante.
	 * Le type d'élément choisit la route, comme `remoteSearch` de la référence ;
	 * un type sans route (épisode…) lève une erreur explicite.
	 */
	remoteSearch(
		itemType: string,
		query: RemoteSearchQuery,
		options?: ApiRequestOptions
	): Promise<RemoteSearchResult[]>;
	/** `POST /Items/RemoteSearch/Apply/{id}?replaceAllImages=…` — applique un résultat. */
	applySearchCriteria(
		itemId: string,
		result: RemoteSearchResult,
		replaceAllImages: boolean,
		options?: ApiRequestOptions
	): Promise<void>;
}

export function createItemsDomain({ api, run }: ApiContext): ItemsDomain {
	return {
		getItems(params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Items',
					query: params,
					send: async (signal) =>
						(await libraryApiSdk()).getLibraryApi(api).getItems(params, { signal })
				},
				requestOptions
			);
		},

		getDirectoryContents(params, requestOptions) {
			const request: LibraryApiGetItemsRequest = { ...params, recursive: false };

			return run(
				{
					method: 'GET',
					path: '/Items',
					query: request,
					send: async (signal) =>
						(await libraryApiSdk()).getLibraryApi(api).getItems(request, { signal })
				},
				requestOptions
			);
		},

		getQueryFiltersLegacy(params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Items/Filters',
					query: params,
					send: async (signal) =>
						(await filterApiSdk()).getFilterApi(api).getQueryFiltersLegacy(params, { signal })
				},
				requestOptions
			);
		},

		getQueryFilters(params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Items/Filters2',
					query: params,
					send: async (signal) =>
						(await filterApiSdk()).getFilterApi(api).getQueryFilters(params, { signal })
				},
				requestOptions
			);
		},

		getItem(itemId, params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: `/Items/${encodeSegment(itemId)}`,
					query: params,
					send: async (signal) =>
						(await libraryApiSdk()).getLibraryApi(api).getItem({ itemId, ...params }, { signal })
				},
				requestOptions
			);
		},

		deleteItem(itemId, requestOptions) {
			return run(
				{
					method: 'DELETE',
					path: `/Items/${encodeSegment(itemId)}`,
					send: async (signal) =>
						(await libraryApiSdk()).getLibraryApi(api).deleteItem({ itemId }, { signal })
				},
				requestOptions
			);
		},

		getViews(params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/UserViews',
					query: params,
					send: async (signal) =>
						(await userViewApiSdk()).getUserViewApi(api).getUserViews(params, { signal })
				},
				requestOptions
			);
		},

		getGroupingOptions(userId, requestOptions) {
			const path = `/Users/${encodeSegment(userId)}/GroupingOptions`;

			return run(
				{
					method: 'GET',
					path,
					// `GET Users/{userId}/GroupingOptions` dans la référence ; le SDK
					// généré route par `GET /UserViews/GroupingOptions?userId=…`.
					send: (signal) =>
						api.axiosInstance.get(`${api.basePath}${path}`, {
							headers: { Authorization: api.authorizationHeader },
							signal
						}) as unknown as Promise<AxiosResponse<SpecialViewOptionDto[]>>
				},
				requestOptions
			);
		},

		getPersons(params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Persons',
					query: params,
					send: async (signal) =>
						(await personApiSdk()).getPersonApi(api).getPersons(params, { signal })
				},
				requestOptions
			);
		},

		getPerson(name, params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: `/Persons/${encodeSegment(name)}`,
					query: params,
					send: async (signal) =>
						(await personApiSdk()).getPersonApi(api).getPerson({ name, ...params }, { signal })
				},
				requestOptions
			);
		},

		getGenre(name, params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: `/Genres/${encodeSegment(name)}`,
					query: params,
					send: async (signal) =>
						(await genreApiSdk())
							.getGenreApi(api)
							.getGenre({ genreName: name, ...params }, { signal })
				},
				requestOptions
			);
		},

		getMusicGenre(name, params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: `/MusicGenres/${encodeSegment(name)}`,
					query: params,
					send: async (signal) =>
						(await musicGenreApiSdk())
							.getMusicGenreApi(api)
							.getMusicGenre({ genreName: name, ...params }, { signal })
				},
				requestOptions
			);
		},

		getStudios(params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Studios',
					query: params,
					send: async (signal) =>
						(await studioApiSdk()).getStudioApi(api).getStudios(params, { signal })
				},
				requestOptions
			);
		},

		getResumeItems(params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/UserItems/Resume',
					query: params,
					send: async (signal) =>
						(await libraryApiSdk()).getLibraryApi(api).getResumeItems(params, { signal })
				},
				requestOptions
			);
		},

		getLatestMedia(params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Items/Latest',
					query: params,
					send: async (signal) =>
						(await libraryApiSdk()).getLibraryApi(api).getLatestMedia(params, { signal })
				},
				requestOptions
			);
		},

		getSimilarItems(itemId, params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: `/Items/${encodeSegment(itemId)}/Similar`,
					query: params,
					send: async (signal) =>
						(await libraryApiSdk())
							.getLibraryApi(api)
							.getSimilarItems({ itemId, ...params }, { signal })
				},
				requestOptions
			);
		},

		getItemAncestors(itemId, userId, requestOptions) {
			return run(
				{
					method: 'GET',
					path: `/Items/${encodeSegment(itemId)}/Ancestors`,
					query: userId ? { userId } : undefined,
					send: async (signal) =>
						(await libraryApiSdk()).getLibraryApi(api).getAncestors({ itemId, userId }, { signal })
				},
				requestOptions
			);
		},

		getBookFile(itemId, requestOptions) {
			return run(
				{
					method: 'GET',
					path: `/Items/${encodeSegment(itemId)}/Download`,
					// Le SDK type ce endpoint en `File` ; en `arraybuffer`, Axios rend
					// directement les octets du livre, sans décodage JSON.
					send: async (signal) =>
						(await libraryApiSdk())
							.getLibraryApi(api)
							.getDownload(
								{ itemId },
								{ signal, responseType: 'arraybuffer' }
							) as unknown as Promise<AxiosResponse<ArrayBuffer>>
				},
				requestOptions
			);
		},

		getLocalTrailers(itemId, params = {}, requestOptions) {
			const { userId, ...query } = params;
			if (!userId) {
				throw new TypeError('getLocalTrailers : `userId` est requis (chemin de la référence).');
			}
			const path = `/Users/${encodeSegment(userId)}/Items/${encodeSegment(itemId)}/LocalTrailers`;

			return run(
				{
					method: 'GET',
					path,
					query,
					// `GET Users/{userId}/Items/{itemId}/LocalTrailers` dans la
					// référence ; le SDK généré route par `/Items/{id}/LocalTrailers`.
					send: (signal) =>
						api.axiosInstance.get(`${api.basePath}${path}`, {
							params: query,
							headers: { Authorization: api.authorizationHeader },
							signal
						}) as unknown as Promise<AxiosResponse<BaseItemDto[]>>
				},
				requestOptions
			);
		},

		getIntros(itemId, params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: `/Items/${encodeSegment(itemId)}/Intros`,
					query: params,
					send: async (signal) =>
						(await libraryApiSdk()).getLibraryApi(api).getIntros({ itemId, ...params }, { signal })
				},
				requestOptions
			);
		},

		setFavorite(itemId, userId, favorite, requestOptions) {
			return run(
				{
					method: favorite ? 'POST' : 'DELETE',
					path: `/UserFavoriteItems/${encodeSegment(itemId)}`,
					query: { userId },
					send: async (signal) =>
						favorite
							? (await userDataApiSdk())
									.getUserDataApi(api)
									.markFavoriteItem({ itemId, userId }, { signal })
							: (await userDataApiSdk())
									.getUserDataApi(api)
									.unmarkFavoriteItem({ itemId, userId }, { signal })
				},
				requestOptions
			);
		},

		setPlayed(itemId, userId, played, datePlayed, requestOptions) {
			const query = played && datePlayed ? { userId, datePlayed } : { userId };

			return run(
				{
					method: played ? 'POST' : 'DELETE',
					path: `/UserPlayedItems/${encodeSegment(itemId)}`,
					query,
					send: async (signal) =>
						played
							? (await userDataApiSdk())
									.getUserDataApi(api)
									.markPlayedItem({ itemId, userId, datePlayed }, { signal })
							: (await userDataApiSdk())
									.getUserDataApi(api)
									.markUnplayedItem({ itemId, userId }, { signal })
				},
				requestOptions
			);
		},

		updateUserItemRating(itemId, userId, likes, requestOptions) {
			const params = likes === null ? {} : { likes };
			const path = `/Users/${encodeSegment(userId)}/Items/${encodeSegment(itemId)}/Rating`;

			return run(
				{
					method: 'POST',
					path,
					query: params,
					// `POST Users/{userId}/Items/{itemId}/Rating?likes=…` dans la
					// référence ; le SDK généré route par `/UserItems/{id}/Rating`.
					send: (signal) =>
						api.axiosInstance.post(`${api.basePath}${path}`, null, {
							params,
							headers: { Authorization: api.authorizationHeader },
							signal
						}) as unknown as Promise<AxiosResponse<UserItemDataDto>>
				},
				requestOptions
			);
		},

		setUserItemRating(itemId, userId, rating, requestOptions) {
			return run(
				{
					method: 'POST',
					path: `/UserItems/${encodeSegment(itemId)}/UserData`,
					query: { userId },
					// `Rating` absent de l'API de la release : note 0–10 mesurée sur
					// 12.4. `null` vaut 0 côté serveur (retrait de la note).
					send: async (signal) =>
						(await userDataApiSdk())
							.getUserDataApi(api)
							.updateItemUserData(
								{ itemId, updateUserItemDataDto: { Rating: rating ?? 0 }, userId },
								{ signal }
							)
				},
				requestOptions
			);
		},

		getMetadataEditorInfo(itemId, requestOptions) {
			return run(
				{
					method: 'GET',
					path: `/Items/${encodeSegment(itemId)}/MetadataEditor`,
					send: async (signal) =>
						(await itemUpdateApiSdk())
							.getItemUpdateApi(api)
							.getMetadataEditorInfo({ itemId }, { signal })
				},
				requestOptions
			);
		},

		updateItem(itemId, item, requestOptions) {
			return run(
				{
					method: 'POST',
					path: `/Items/${encodeSegment(itemId)}`,
					send: async (signal) =>
						(await itemUpdateApiSdk())
							.getItemUpdateApi(api)
							.updateItem({ itemId, baseItemDto: item }, { signal })
				},
				requestOptions
			);
		},

		updateItemContentType(itemId, contentType, requestOptions) {
			return run(
				{
					method: 'POST',
					path: `/Items/${encodeSegment(itemId)}/ContentType`,
					query: { contentType },
					send: async (signal) =>
						(await itemUpdateApiSdk())
							.getItemUpdateApi(api)
							.updateItemContentType({ itemId, contentType }, { signal })
				},
				requestOptions
			);
		},

		refreshItem(itemId, params = {}, requestOptions) {
			const request: LibraryApiRefreshItemRequest = { itemId, ...params };

			return run(
				{
					method: 'POST',
					path: `/Items/${encodeSegment(itemId)}/Refresh`,
					query: { ...params },
					send: async (signal) =>
						(await libraryApiSdk()).getLibraryApi(api).refreshItem(request, { signal })
				},
				requestOptions
			);
		},

		getItemImageInfos(itemId, requestOptions) {
			return run(
				{
					method: 'GET',
					path: `/Items/${encodeSegment(itemId)}/Images`,
					send: async (signal) =>
						(await imageApiSdk()).getImageApi(api).getItemImageInfos({ itemId }, { signal })
				},
				requestOptions
			);
		},

		deleteItemImage(itemId, imageType, imageIndex, requestOptions) {
			const hasIndex = imageIndex !== undefined && imageIndex !== null;

			return run(
				{
					method: 'DELETE',
					path: `/Items/${encodeSegment(itemId)}/Images/${encodeSegment(imageType)}${
						hasIndex ? `/${imageIndex}` : ''
					}`,
					send: async (signal) =>
						hasIndex
							? (await imageApiSdk())
									.getImageApi(api)
									.deleteItemImageByIndex(
										{ itemId, imageType, imageIndex: imageIndex as number },
										{ signal }
									)
							: (await imageApiSdk())
									.getImageApi(api)
									.deleteItemImage({ itemId, imageType }, { signal })
				},
				requestOptions
			);
		},

		updateItemImageIndex(itemId, imageType, imageIndex, newIndex, requestOptions) {
			return run(
				{
					method: 'POST',
					path: `/Items/${encodeSegment(itemId)}/Images/${encodeSegment(imageType)}/${imageIndex}/Index`,
					query: { newIndex },
					send: async (signal) =>
						(await imageApiSdk())
							.getImageApi(api)
							.updateItemImageIndex({ itemId, imageType, imageIndex, newIndex }, { signal })
				},
				requestOptions
			);
		},

		uploadItemImage(itemId, imageType, body, requestOptions) {
			return run(
				{
					method: 'POST',
					path: `/Items/${encodeSegment(itemId)}/Images/${encodeSegment(imageType)}`,
					// Le SDK type le corps en `File` (navigateur) ; le domaine expose
					// `Blob` pour que les tests puissent fournir un corps synthétique.
					send: async (signal) =>
						(await imageApiSdk())
							.getImageApi(api)
							.setItemImage({ itemId, imageType, body: body as unknown as File }, { signal })
				},
				requestOptions
			);
		},

		getRemoteImageProviders(itemId, requestOptions) {
			return run(
				{
					method: 'GET',
					path: `/Items/${encodeSegment(itemId)}/RemoteImages/Providers`,
					send: async (signal) =>
						(await remoteImageApiSdk())
							.getRemoteImageApi(api)
							.getRemoteImageProviders({ itemId }, { signal })
				},
				requestOptions
			);
		},

		getAvailableRemoteImages(itemId, params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: `/Items/${encodeSegment(itemId)}/RemoteImages`,
					query: { ...params },
					send: async (signal) =>
						(await remoteImageApiSdk())
							.getRemoteImageApi(api)
							.getRemoteImages({ itemId, ...params }, { signal })
				},
				requestOptions
			);
		},

		downloadRemoteImage(itemId, type, imageUrl, requestOptions) {
			return run(
				{
					method: 'POST',
					path: `/Items/${encodeSegment(itemId)}/RemoteImages/Download`,
					query: { type, imageUrl },
					send: async (signal) =>
						(await remoteImageApiSdk())
							.getRemoteImageApi(api)
							.downloadRemoteImage({ itemId, type, imageUrl }, { signal })
				},
				requestOptions
			);
		},

		remoteSearch(itemType, query, requestOptions) {
			if (!REMOTE_SEARCH_TYPES.has(itemType)) {
				throw new Error(`Aucune route de recherche distante pour le type « ${itemType} ».`);
			}

			return run(
				{
					method: 'POST',
					path: `/Items/RemoteSearch/${encodeSegment(itemType)}`,
					send: async (signal) => {
						const lookup = (await itemLookupApiSdk()).getItemLookupApi(api);

						switch (itemType) {
							case 'Book':
								return lookup.getBookRemoteSearchResults(
									{ bookInfoRemoteSearchQuery: query as unknown as BookInfoRemoteSearchQuery },
									{ signal }
								);
							case 'BoxSet':
								return lookup.getBoxSetRemoteSearchResults(
									{ boxSetInfoRemoteSearchQuery: query as unknown as BoxSetInfoRemoteSearchQuery },
									{ signal }
								);
							case 'MusicAlbum':
								return lookup.getMusicAlbumRemoteSearchResults(
									{ albumInfoRemoteSearchQuery: query as unknown as AlbumInfoRemoteSearchQuery },
									{ signal }
								);
							case 'MusicArtist':
								return lookup.getMusicArtistRemoteSearchResults(
									{ artistInfoRemoteSearchQuery: query as unknown as ArtistInfoRemoteSearchQuery },
									{ signal }
								);
							case 'MusicVideo':
								return lookup.getMusicVideoRemoteSearchResults(
									{
										musicVideoInfoRemoteSearchQuery:
											query as unknown as MusicVideoInfoRemoteSearchQuery
									},
									{ signal }
								);
							case 'Person':
								return lookup.getPersonRemoteSearchResults(
									{
										personLookupInfoRemoteSearchQuery:
											query as unknown as PersonLookupInfoRemoteSearchQuery
									},
									{ signal }
								);
							case 'Series':
								return lookup.getSeriesRemoteSearchResults(
									{ seriesInfoRemoteSearchQuery: query as unknown as SeriesInfoRemoteSearchQuery },
									{ signal }
								);
							case 'Trailer':
								return lookup.getTrailerRemoteSearchResults(
									{
										trailerInfoRemoteSearchQuery: query as unknown as TrailerInfoRemoteSearchQuery
									},
									{ signal }
								);
							default:
								return lookup.getMovieRemoteSearchResults(
									{ movieInfoRemoteSearchQuery: query as unknown as MovieInfoRemoteSearchQuery },
									{ signal }
								);
						}
					}
				},
				requestOptions
			);
		},

		applySearchCriteria(itemId, result, replaceAllImages, requestOptions) {
			return run(
				{
					method: 'POST',
					path: `/Items/RemoteSearch/Apply/${encodeSegment(itemId)}`,
					query: { replaceAllImages },
					send: async (signal) =>
						(await itemLookupApiSdk())
							.getItemLookupApi(api)
							.applySearchCriteria(
								{ itemId, remoteSearchResult: result, replaceAllImages },
								{ signal }
							)
				},
				requestOptions
			);
		}
	};
}

export type {
	BaseItemDto,
	BaseItemDtoQueryResult,
	QueryFilters,
	QueryFiltersLegacy,
	UserItemDataDto
};
export type { ImageInfo, ImageProviderInfo, ImageType, MetadataEditorInfo, RemoteImageResult };
export type { RemoteImageInfo } from '@jellyfin/sdk/lib/generated-client/models/remote-image-info';
export type { BaseItemPerson } from '@jellyfin/sdk/lib/generated-client/models/base-item-person';
export type { RemoteSearchResult } from '@jellyfin/sdk/lib/generated-client/models/remote-search-result';
export type { ExternalIdInfo } from '@jellyfin/sdk/lib/generated-client/models/external-id-info';
export type {
	LibraryApiGetItemRequest,
	LibraryApiGetItemsRequest,
	LibraryApiGetLatestMediaRequest,
	LibraryApiGetLocalTrailersRequest,
	LibraryApiGetResumeItemsRequest,
	LibraryApiGetSimilarItemsRequest,
	LibraryApiRefreshItemRequest
} from '@jellyfin/sdk/lib/generated-client/api/library-api';
export type { RemoteImageApiGetRemoteImagesRequest } from '@jellyfin/sdk/lib/generated-client/api/remote-image-api';
export type {
	FilterApiGetQueryFiltersLegacyRequest,
	FilterApiGetQueryFiltersRequest
} from '@jellyfin/sdk/lib/generated-client/api/filter-api';
export type {
	PersonApiGetPersonRequest,
	PersonApiGetPersonsRequest
} from '@jellyfin/sdk/lib/generated-client/api/person-api';
export type { GenreApiGetGenreRequest } from '@jellyfin/sdk/lib/generated-client/api/genre-api';
export type { MusicGenreApiGetMusicGenreRequest } from '@jellyfin/sdk/lib/generated-client/api/music-genre-api';
export type { StudioApiGetStudiosRequest } from '@jellyfin/sdk/lib/generated-client/api/studio-api';
export type { UserViewApiGetUserViewsRequest } from '@jellyfin/sdk/lib/generated-client/api/user-view-api';

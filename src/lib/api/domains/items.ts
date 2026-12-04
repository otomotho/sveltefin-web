/**
 * Domaine « items » : parcours et lecture des éléments (listes, dossiers,
 * filtres, vues, reprise, favoris, « vu », fichiers de livres).
 */
import type {
	BaseItemDto,
	BaseItemDtoQueryResult,
	QueryFilters,
	QueryFiltersLegacy,
	UserItemDataDto
} from '@jellyfin/sdk/lib/generated-client/models';
import type {
	LibraryApiGetItemRequest,
	LibraryApiGetItemsRequest,
	LibraryApiGetLatestMediaRequest,
	LibraryApiGetLocalTrailersRequest,
	LibraryApiGetResumeItemsRequest,
	LibraryApiGetSimilarItemsRequest
} from '@jellyfin/sdk/lib/generated-client/api/library-api';
import type {
	FilterApiGetQueryFiltersLegacyRequest,
	FilterApiGetQueryFiltersRequest
} from '@jellyfin/sdk/lib/generated-client/api/filter-api';
import type { PersonApiGetPersonsRequest } from '@jellyfin/sdk/lib/generated-client/api/person-api';
import type { StudioApiGetStudiosRequest } from '@jellyfin/sdk/lib/generated-client/api/studio-api';
import type { UserViewApiGetUserViewsRequest } from '@jellyfin/sdk/lib/generated-client/api/user-view-api';
import {
	getFilterApi,
	getLibraryApi,
	getPersonApi,
	getStudioApi,
	getUserDataApi,
	getUserViewApi
} from '@jellyfin/sdk/lib/utils/api/index.js';
import type { AxiosResponse } from 'axios';
import type { ApiContext, ApiRequestOptions } from '../types.js';
import { encodeSegment } from '../types.js';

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
	getViews(
		params?: UserViewApiGetUserViewsRequest,
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
	/** `GET /Persons` — personnes et artistes (recherche). */
	getPersons(
		params?: PersonApiGetPersonsRequest,
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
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
	/** `GET /Items/{id}/LocalTrailers` — bandes-annonces locales (tableau nu). */
	getLocalTrailers(
		itemId: string,
		params?: Omit<LibraryApiGetLocalTrailersRequest, 'itemId'>,
		options?: ApiRequestOptions
	): Promise<BaseItemDto[]>;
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
}

export function createItemsDomain({ api, run }: ApiContext): ItemsDomain {
	return {
		getItems(params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Items',
					query: params,
					send: (signal) => getLibraryApi(api).getItems(params, { signal })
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
					send: (signal) => getLibraryApi(api).getItems(request, { signal })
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
					send: (signal) => getFilterApi(api).getQueryFiltersLegacy(params, { signal })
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
					send: (signal) => getFilterApi(api).getQueryFilters(params, { signal })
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
					send: (signal) => getLibraryApi(api).getItem({ itemId, ...params }, { signal })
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
					send: (signal) => getUserViewApi(api).getUserViews(params, { signal })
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
					send: (signal) => getPersonApi(api).getPersons(params, { signal })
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
					send: (signal) => getStudioApi(api).getStudios(params, { signal })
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
					send: (signal) => getLibraryApi(api).getResumeItems(params, { signal })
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
					send: (signal) => getLibraryApi(api).getLatestMedia(params, { signal })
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
					send: (signal) => getLibraryApi(api).getSimilarItems({ itemId, ...params }, { signal })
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
					send: (signal) => getLibraryApi(api).getAncestors({ itemId, userId }, { signal })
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
					send: (signal) =>
						getLibraryApi(api).getDownload(
							{ itemId },
							{ signal, responseType: 'arraybuffer' }
						) as unknown as Promise<AxiosResponse<ArrayBuffer>>
				},
				requestOptions
			);
		},

		getLocalTrailers(itemId, params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: `/Items/${encodeSegment(itemId)}/LocalTrailers`,
					query: params,
					send: (signal) => getLibraryApi(api).getLocalTrailers({ itemId, ...params }, { signal })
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
					send: (signal) =>
						favorite
							? getUserDataApi(api).markFavoriteItem({ itemId, userId }, { signal })
							: getUserDataApi(api).unmarkFavoriteItem({ itemId, userId }, { signal })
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
					send: (signal) =>
						played
							? getUserDataApi(api).markPlayedItem({ itemId, userId, datePlayed }, { signal })
							: getUserDataApi(api).markUnplayedItem({ itemId, userId }, { signal })
				},
				requestOptions
			);
		}
	};
}

export type { BaseItemDto, BaseItemDtoQueryResult, QueryFilters, QueryFiltersLegacy, UserItemDataDto };
export type {
	LibraryApiGetItemRequest,
	LibraryApiGetItemsRequest,
	LibraryApiGetLatestMediaRequest,
	LibraryApiGetLocalTrailersRequest,
	LibraryApiGetResumeItemsRequest,
	LibraryApiGetSimilarItemsRequest
} from '@jellyfin/sdk/lib/generated-client/api/library-api';
export type {
	FilterApiGetQueryFiltersLegacyRequest,
	FilterApiGetQueryFiltersRequest
} from '@jellyfin/sdk/lib/generated-client/api/filter-api';
export type { PersonApiGetPersonsRequest } from '@jellyfin/sdk/lib/generated-client/api/person-api';
export type { StudioApiGetStudiosRequest } from '@jellyfin/sdk/lib/generated-client/api/studio-api';
export type { UserViewApiGetUserViewsRequest } from '@jellyfin/sdk/lib/generated-client/api/user-view-api';

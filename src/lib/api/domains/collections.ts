/**
 * Domaine « collections et playlists » : listes, ajout/retrait d'items et
 * contenu ordonné d'une playlist.
 */
import type {
	BaseItemDtoQueryResult,
	BaseItemKind,
	ItemSortBy
} from '@jellyfin/sdk/lib/generated-client/models';
import type { LibraryApiGetItemsRequest } from '@jellyfin/sdk/lib/generated-client/api/library-api';
import type { PlaylistApiGetPlaylistItemsRequest } from '@jellyfin/sdk/lib/generated-client/api/playlist-api';
import type { ApiContext, ApiRequestOptions } from '../types.js';
import { encodeSegment } from '../types.js';

import { lazyImport } from '../lazy-sdk.js';

const collectionApiSdk = lazyImport(() => import('@jellyfin/sdk/lib/utils/api/collection-api.js'));
const libraryApiSdk = lazyImport(() => import('@jellyfin/sdk/lib/utils/api/library-api.js'));
const playlistApiSdk = lazyImport(() => import('@jellyfin/sdk/lib/utils/api/playlist-api.js'));

export interface CollectionsDomain {
	/**
	 * `GET /Items` limité aux collections (`BoxSet`), mêmes défauts que
	 * `populateCollections` de la référence : récursif, tri par nom, sans total.
	 */
	getCollections(
		params?: LibraryApiGetItemsRequest,
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
	/** `POST /Collections/{id}/Items?ids=…` — ajout d'items à une collection. */
	addToCollection(
		collectionId: string,
		ids: readonly string[],
		options?: ApiRequestOptions
	): Promise<void>;
	/** `DELETE /Collections/{id}/Items?ids=…` — retrait d'items d'une collection. */
	removeFromCollection(
		collectionId: string,
		ids: readonly string[],
		options?: ApiRequestOptions
	): Promise<void>;
	/** `GET /Items` limité aux playlists (`Playlist`), récursif, même pipeline. */
	getPlaylists(
		params?: LibraryApiGetItemsRequest,
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
	/** `GET /Playlists/{id}/Items` — éléments dans l'ordre exact de la playlist. */
	getPlaylistItems(
		playlistId: string,
		params?: Omit<PlaylistApiGetPlaylistItemsRequest, 'playlistId'>,
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
}

export function createCollectionsDomain({ api, run }: ApiContext): CollectionsDomain {
	return {
		getCollections(params = {}, requestOptions) {
			const request: LibraryApiGetItemsRequest = {
				enableTotalRecordCount: false,
				includeItemTypes: ['BoxSet'] as BaseItemKind[],
				recursive: true,
				sortBy: ['SortName'] as ItemSortBy[],
				...params
			};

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

		addToCollection(collectionId, ids, requestOptions) {
			const query = { ids: [...ids] };

			return run(
				{
					method: 'POST',
					path: `/Collections/${encodeSegment(collectionId)}/Items`,
					query,
					send: async (signal) =>
						(await collectionApiSdk())
							.getCollectionApi(api)
							.addToCollection({ collectionId, ids: [...ids] }, { signal })
				},
				requestOptions
			);
		},

		removeFromCollection(collectionId, ids, requestOptions) {
			const query = { ids: [...ids] };

			return run(
				{
					method: 'DELETE',
					path: `/Collections/${encodeSegment(collectionId)}/Items`,
					query,
					send: async (signal) =>
						(await collectionApiSdk())
							.getCollectionApi(api)
							.removeFromCollection({ collectionId, ids: [...ids] }, { signal })
				},
				requestOptions
			);
		},

		getPlaylists(params = {}, requestOptions) {
			const request: LibraryApiGetItemsRequest = {
				includeItemTypes: ['Playlist'] as BaseItemKind[],
				recursive: true,
				...params
			};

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

		getPlaylistItems(playlistId, params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: `/Playlists/${encodeSegment(playlistId)}/Items`,
					query: params,
					send: async (signal) =>
						(await playlistApiSdk())
							.getPlaylistApi(api)
							.getPlaylistItems({ playlistId, ...params }, { signal })
				},
				requestOptions
			);
		}
	};
}

export type { PlaylistApiGetPlaylistItemsRequest } from '@jellyfin/sdk/lib/generated-client/api/playlist-api';

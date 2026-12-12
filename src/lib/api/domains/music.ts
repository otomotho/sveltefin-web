/**
 * Domaine « musique » : albums, morceaux, artistes, genres et mix instantané.
 */
import type {
	BaseItemDtoQueryResult,
	BaseItemKind
} from '@jellyfin/sdk/lib/generated-client/models';
import type { LibraryApiGetItemsRequest } from '@jellyfin/sdk/lib/generated-client/api/library-api';
import type { PersonApiGetPersonsRequest } from '@jellyfin/sdk/lib/generated-client/api/person-api';
import type { GenreApiGetGenresRequest } from '@jellyfin/sdk/lib/generated-client/api/genre-api';
import type { InstantMixApiGetInstantMixFromItemRequest } from '@jellyfin/sdk/lib/generated-client/api/instant-mix-api';
import type { ApiContext, ApiRequestOptions } from '../types.js';
import { encodeSegment } from '../types.js';

import { lazyImport } from '../lazy-sdk.js';

const genreApiSdk = lazyImport(() => import('@jellyfin/sdk/lib/utils/api/genre-api.js'));
const instantMixApiSdk = lazyImport(() => import('@jellyfin/sdk/lib/utils/api/instant-mix-api.js'));
const libraryApiSdk = lazyImport(() => import('@jellyfin/sdk/lib/utils/api/library-api.js'));
const personApiSdk = lazyImport(() => import('@jellyfin/sdk/lib/utils/api/person-api.js'));

export interface MusicDomain {
	/**
	 * `GET /Items` limité aux albums de musique.
	 * Même pipeline que `getItems` ; `includeItemTypes` et `recursive` par défaut.
	 */
	getAlbums(
		params?: LibraryApiGetItemsRequest,
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
	/** `GET /Items` limité aux morceaux (`Audio`), même pipeline que `getItems`. */
	getSongs(
		params?: LibraryApiGetItemsRequest,
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
	/** `GET /Persons` — artistes, avec `personTypes` fourni par l'appelant. */
	getArtists(
		params?: PersonApiGetPersonsRequest,
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
	/** `GET /Genres` — genres musicaux (ou autres types inclus). */
	getGenres(
		params?: GenreApiGetGenresRequest,
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
	/** `GET /Items/{id}/InstantMix` — file instantanée autour d'un item. */
	getInstantMix(
		itemId: string,
		params?: Omit<InstantMixApiGetInstantMixFromItemRequest, 'itemId'>,
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
}

export function createMusicDomain({ api, run }: ApiContext): MusicDomain {
	return {
		getAlbums(params = {}, requestOptions) {
			const request: LibraryApiGetItemsRequest = {
				includeItemTypes: ['MusicAlbum'] as BaseItemKind[],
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

		getSongs(params = {}, requestOptions) {
			const request: LibraryApiGetItemsRequest = {
				includeItemTypes: ['Audio'] as BaseItemKind[],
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

		getArtists(params = {}, requestOptions) {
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

		getGenres(params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Genres',
					query: params,
					send: async (signal) =>
						(await genreApiSdk()).getGenreApi(api).getGenres(params, { signal })
				},
				requestOptions
			);
		},

		getInstantMix(itemId, params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: `/Items/${encodeSegment(itemId)}/InstantMix`,
					query: params,
					send: async (signal) =>
						(await instantMixApiSdk())
							.getInstantMixApi(api)
							.getInstantMixFromItem({ itemId, ...params }, { signal })
				},
				requestOptions
			);
		}
	};
}

export type { PersonApiGetPersonsRequest } from '@jellyfin/sdk/lib/generated-client/api/person-api';
export type { GenreApiGetGenresRequest } from '@jellyfin/sdk/lib/generated-client/api/genre-api';
export type { InstantMixApiGetInstantMixFromItemRequest } from '@jellyfin/sdk/lib/generated-client/api/instant-mix-api';

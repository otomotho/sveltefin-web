/**
 * Domaine « séries » : épisodes à suivre, saisons et épisodes.
 */
import type { BaseItemDtoQueryResult } from '@jellyfin/sdk/lib/generated-client/models';
import type {
	ShowApiGetEpisodesRequest,
	ShowApiGetNextUpRequest,
	ShowApiGetSeasonsRequest
} from '@jellyfin/sdk/lib/generated-client/api/show-api';
import type { ApiContext, ApiRequestOptions } from '../types.js';
import { encodeSegment } from '../types.js';

import { lazyImport } from '../lazy-sdk.js';

const showApiSdk = lazyImport(() => import('@jellyfin/sdk/lib/utils/api/show-api.js'));

export interface ShowsDomain {
	/** `GET /Shows/NextUp` — épisodes à suivre. */
	getNextUp(
		params?: ShowApiGetNextUpRequest,
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
	/** `GET /Shows/{id}/Seasons` — saisons d'une série. */
	getSeasons(
		seriesId: string,
		params?: Omit<ShowApiGetSeasonsRequest, 'seriesId'>,
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
	/** `GET /Shows/{id}/Episodes` — épisodes d'une série ou d'une saison. */
	getEpisodes(
		seriesId: string,
		params?: Omit<ShowApiGetEpisodesRequest, 'seriesId'>,
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
}

export function createShowsDomain({ api, run }: ApiContext): ShowsDomain {
	return {
		getNextUp(params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Shows/NextUp',
					query: params,
					send: async (signal) => (await showApiSdk()).getShowApi(api).getNextUp(params, { signal })
				},
				requestOptions
			);
		},

		getSeasons(seriesId, params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: `/Shows/${encodeSegment(seriesId)}/Seasons`,
					query: params,
					send: async (signal) =>
						(await showApiSdk()).getShowApi(api).getSeasons({ seriesId, ...params }, { signal })
				},
				requestOptions
			);
		},

		getEpisodes(seriesId, params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: `/Shows/${encodeSegment(seriesId)}/Episodes`,
					query: params,
					send: async (signal) =>
						(await showApiSdk()).getShowApi(api).getEpisodes({ seriesId, ...params }, { signal })
				},
				requestOptions
			);
		}
	};
}

export type {
	ShowApiGetEpisodesRequest,
	ShowApiGetNextUpRequest,
	ShowApiGetSeasonsRequest
} from '@jellyfin/sdk/lib/generated-client/api/show-api';

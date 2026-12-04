/**
 * Domaine « TV en direct » : chaînes, programmes du guide et fenêtre du guide.
 */
import type {
	BaseItemDtoQueryResult,
	GuideInfo
} from '@jellyfin/sdk/lib/generated-client/models';
import type {
	LiveTvApiGetLiveTvChannelsRequest,
	LiveTvApiGetLiveTvProgramsRequest
} from '@jellyfin/sdk/lib/generated-client/api/live-tv-api';
import { getLiveTvApi } from '@jellyfin/sdk/lib/utils/api/index.js';
import type { ApiContext, ApiRequestOptions } from '../types.js';

export interface LivestreamDomain {
	/**
	 * `GET /LiveTv/Channels` — chaînes configurées sur le serveur.
	 * Même pipeline que les autres appels (`run()`) ; un serveur sans tuner
	 * renvoie `Items: []`, pas une erreur.
	 */
	getLiveTvChannels(
		params?: LiveTvApiGetLiveTvChannelsRequest,
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
	/**
	 * `GET /LiveTv/Programs` — programmes du guide sur une fenêtre temporelle.
	 * La référence (`src/components/guide/guide.js:330-347`) borne avec
	 * `MinEndDate` / `MaxStartDate` ; l'appelant fournit les mêmes bornes.
	 */
	getLiveTvPrograms(
		params?: LiveTvApiGetLiveTvProgramsRequest,
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
	/** `GET /LiveTv/GuideInfo` — premières et dernières dates du guide. */
	getLiveTvGuideInfo(options?: ApiRequestOptions): Promise<GuideInfo>;
}

export function createLivestreamDomain({ api, run }: ApiContext): LivestreamDomain {
	return {
		getLiveTvChannels(params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/LiveTv/Channels',
					query: params,
					send: (signal) => getLiveTvApi(api).getLiveTvChannels(params, { signal })
				},
				requestOptions
			);
		},

		getLiveTvPrograms(params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/LiveTv/Programs',
					query: params,
					send: (signal) => getLiveTvApi(api).getLiveTvPrograms(params, { signal })
				},
				requestOptions
			);
		},

		getLiveTvGuideInfo(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/LiveTv/GuideInfo',
					send: (signal) => getLiveTvApi(api).getGuideInfo({ signal })
				},
				requestOptions
			);
		}
	};
}

export type {
	LiveTvApiGetLiveTvChannelsRequest,
	LiveTvApiGetLiveTvProgramsRequest
} from '@jellyfin/sdk/lib/generated-client/api/live-tv-api';

/**
 * Domaine « TV en direct » : chaînes et programmes du guide (côté utilisateur) et
 * administration des tuners, des fournisseurs de guide et du mappage des chaînes
 * (#69). Les écrans d'administration n'ajoutent rien à `client.ts` : tout passe par
 * le même pipeline `run()` et les appels SDK typés.
 */
import type {
	BaseItemDto,
	BaseItemDtoQueryResult,
	ChannelMappingOptionsDto,
	GuideInfo,
	ListingsProviderInfo,
	NameIdPair,
	SeriesTimerInfoDto,
	SeriesTimerInfoDtoQueryResult,
	SetChannelMappingDto,
	TimerInfoDto,
	TimerInfoDtoQueryResult,
	TunerChannelMapping,
	TunerHostInfo
} from '@jellyfin/sdk/lib/generated-client/models';
import type {
	LiveTvApiGetChannelRequest,
	LiveTvApiGetDefaultTimerRequest,
	LiveTvApiGetLiveTvChannelsRequest,
	LiveTvApiGetLiveTvProgramsRequest,
	LiveTvApiGetProgramRequest,
	LiveTvApiGetRecommendedProgramsRequest,
	LiveTvApiGetRecordingFoldersRequest,
	LiveTvApiGetRecordingsRequest,
	LiveTvApiGetSeriesTimersRequest,
	LiveTvApiGetTimersRequest
} from '@jellyfin/sdk/lib/generated-client/api/live-tv-api';
import type { AxiosResponse } from 'axios';
import type { ApiContext, ApiRequestOptions } from '../types.js';
import { encodeSegment } from '../types.js';

import { lazyImport } from '../lazy-sdk.js';

const liveTvApiSdk = lazyImport(() => import('@jellyfin/sdk/lib/utils/api/live-tv-api.js'));

/** Entrée de la réponse `GET /LiveTv/ListingProviders/SchedulesDirect/Countries`. */
export interface SchedulesDirectCountry {
	readonly fullName: string;
	readonly shortName: string;
}

/** Pays Schedules Direct groupés par région (`Europe`, `NorthAmerica`, …). */
export type SchedulesDirectCountries = Record<string, readonly SchedulesDirectCountry[]>;

export interface AddListingProviderOptions {
	readonly validateListings?: boolean;
	readonly validateLogin?: boolean;
}

export interface ListingsLineupRequest {
	readonly id?: string;
	readonly type?: string;
	readonly location?: string;
	readonly country?: string;
}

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

	/** `GET /LiveTv/Channels/{id}` — détail d'une chaîne. */
	getLiveTvChannel(
		channelId: string,
		params?: Omit<LiveTvApiGetChannelRequest, 'channelId'>,
		options?: ApiRequestOptions
	): Promise<BaseItemDto>;
	/** `GET /LiveTv/Programs/{id}` — détail d'un programme du guide. */
	getLiveTvProgram(
		programId: string,
		params?: Omit<LiveTvApiGetProgramRequest, 'programId'>,
		options?: ApiRequestOptions
	): Promise<BaseItemDto>;
	/** `GET /LiveTv/Programs/Recommended` — programmes recommandés. */
	getLiveTvRecommendedPrograms(
		params?: LiveTvApiGetRecommendedProgramsRequest,
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
	/** `GET /LiveTv/Recordings` — enregistrements du serveur. */
	getLiveTvRecordings(
		params?: LiveTvApiGetRecordingsRequest,
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
	/** `GET /LiveTv/Recordings/Folders` — dossiers d'enregistrement par utilisateur. */
	getRecordingFolders(
		params?: LiveTvApiGetRecordingFoldersRequest,
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
	/** `GET /LiveTv/SeriesTimers` — minuteurs de série. */
	getLiveTvSeriesTimers(
		params?: LiveTvApiGetSeriesTimersRequest,
		options?: ApiRequestOptions
	): Promise<SeriesTimerInfoDtoQueryResult>;
	/** `GET /LiveTv/SeriesTimers/{id}` — détail d'un minuteur de série. */
	getLiveTvSeriesTimer(timerId: string, options?: ApiRequestOptions): Promise<SeriesTimerInfoDto>;
	/** `GET /LiveTv/Timers` — minuteurs planifiés. */
	getLiveTvTimers(
		params?: LiveTvApiGetTimersRequest,
		options?: ApiRequestOptions
	): Promise<TimerInfoDtoQueryResult>;
	/** `GET /LiveTv/Timers/{id}` — détail d'un minuteur. */
	getLiveTvTimer(timerId: string, options?: ApiRequestOptions): Promise<TimerInfoDto>;
	/** `GET /LiveTv/Timers/Defaults` — valeurs par défaut d'un nouveau minuteur. */
	getNewLiveTvTimerDefaults(
		params?: LiveTvApiGetDefaultTimerRequest,
		options?: ApiRequestOptions
	): Promise<SeriesTimerInfoDto>;
	/** `POST /LiveTv/SeriesTimers` — crée un minuteur de série. */
	createLiveTvSeriesTimer(timer: SeriesTimerInfoDto, options?: ApiRequestOptions): Promise<void>;
	/** `POST /LiveTv/Timers` — crée un minuteur. */
	createLiveTvTimer(timer: TimerInfoDto, options?: ApiRequestOptions): Promise<void>;
	/** `DELETE /LiveTv/SeriesTimers/{id}` — annule un minuteur de série. */
	cancelLiveTvSeriesTimer(timerId: string, options?: ApiRequestOptions): Promise<void>;
	/** `DELETE /LiveTv/Timers/{id}` — annule un minuteur. */
	cancelLiveTvTimer(timerId: string, options?: ApiRequestOptions): Promise<void>;
	/** `POST /LiveTv/SeriesTimers/{id}` — met à jour un minuteur de série. */
	updateLiveTvSeriesTimer(
		timer: SeriesTimerInfoDto & { readonly Id: string },
		options?: ApiRequestOptions
	): Promise<void>;
	/** `POST /LiveTv/Timers/{id}` — met à jour un minuteur. */
	updateLiveTvTimer(
		timer: TimerInfoDto & { readonly Id: string },
		options?: ApiRequestOptions
	): Promise<void>;

	/** `GET /LiveTv/TunerHosts/Types` — types de tuner acceptés par le serveur. */
	getTunerHostTypes(options?: ApiRequestOptions): Promise<NameIdPair[]>;
	/** `POST /LiveTv/TunerHosts` — ajoute ou met à jour un tuner (l'`Id` porte l'édition). */
	addTunerHost(tunerHost: TunerHostInfo, options?: ApiRequestOptions): Promise<TunerHostInfo>;
	/** `DELETE /LiveTv/TunerHosts?id=` — supprime un tuner. */
	deleteTunerHost(id: string, options?: ApiRequestOptions): Promise<void>;
	/** `GET /LiveTv/Tuners/Discover` — détecte les tuners du réseau. */
	discoverTuners(newDevicesOnly: boolean, options?: ApiRequestOptions): Promise<TunerHostInfo[]>;

	/**
	 * `POST /LiveTv/ListingProviders` — ajoute ou met à jour un fournisseur de guide.
	 * `validateListings` valide le fichier/la programmation, `validateLogin` les
	 * identifiants Schedules Direct ; les deux sont exclusifs dans la référence.
	 */
	addListingProvider(
		provider: ListingsProviderInfo,
		validation?: AddListingProviderOptions,
		options?: ApiRequestOptions
	): Promise<ListingsProviderInfo>;
	/** `DELETE /LiveTv/ListingProviders?id=` — supprime un fournisseur de guide. */
	deleteListingProvider(id: string, options?: ApiRequestOptions): Promise<void>;
	/** `GET /LiveTv/ListingProviders/Default` — modèle de fournisseur XMLTV. */
	getDefaultListingProvider(options?: ApiRequestOptions): Promise<ListingsProviderInfo>;
	/** `GET /LiveTv/ListingProviders/SchedulesDirect/Countries` — pays disponibles. */
	getSchedulesDirectCountries(options?: ApiRequestOptions): Promise<SchedulesDirectCountries>;
	/** `GET /LiveTv/ListingProviders/Lineups` — programmations d'un code postal. */
	getLineups(params: ListingsLineupRequest, options?: ApiRequestOptions): Promise<NameIdPair[]>;
	/** `GET /LiveTv/ChannelMappingOptions?providerId=` — chaînes à mapper. */
	getChannelMappingOptions(
		providerId: string,
		options?: ApiRequestOptions
	): Promise<ChannelMappingOptionsDto>;
	/** `POST /LiveTv/ChannelMappings` — associe une chaîne du tuner à celle du guide. */
	setChannelMapping(
		mapping: SetChannelMappingDto,
		options?: ApiRequestOptions
	): Promise<TunerChannelMapping>;
}

export function createLivestreamDomain({ api, run }: ApiContext): LivestreamDomain {
	return {
		getLiveTvChannels(params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/LiveTv/Channels',
					query: params,
					send: async (signal) =>
						(await liveTvApiSdk()).getLiveTvApi(api).getLiveTvChannels(params, { signal })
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
					send: async (signal) =>
						(await liveTvApiSdk()).getLiveTvApi(api).getLiveTvPrograms(params, { signal })
				},
				requestOptions
			);
		},

		getLiveTvGuideInfo(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/LiveTv/GuideInfo',
					send: async (signal) => (await liveTvApiSdk()).getLiveTvApi(api).getGuideInfo({ signal })
				},
				requestOptions
			);
		},

		getLiveTvChannel(channelId, params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: `/LiveTv/Channels/${encodeSegment(channelId)}`,
					query: params,
					send: async (signal) =>
						(await liveTvApiSdk())
							.getLiveTvApi(api)
							.getChannel({ channelId, ...params }, { signal })
				},
				requestOptions
			);
		},

		getLiveTvProgram(programId, params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: `/LiveTv/Programs/${encodeSegment(programId)}`,
					query: params,
					send: async (signal) =>
						(await liveTvApiSdk())
							.getLiveTvApi(api)
							.getProgram({ programId, ...params }, { signal })
				},
				requestOptions
			);
		},

		getLiveTvRecommendedPrograms(params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/LiveTv/Programs/Recommended',
					query: params,
					send: async (signal) =>
						(await liveTvApiSdk()).getLiveTvApi(api).getRecommendedPrograms(params, { signal })
				},
				requestOptions
			);
		},

		getLiveTvRecordings(params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/LiveTv/Recordings',
					query: params,
					send: async (signal) =>
						(await liveTvApiSdk()).getLiveTvApi(api).getRecordings(params, { signal })
				},
				requestOptions
			);
		},

		getRecordingFolders(params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/LiveTv/Recordings/Folders',
					query: params,
					send: async (signal) =>
						(await liveTvApiSdk()).getLiveTvApi(api).getRecordingFolders(params, { signal })
				},
				requestOptions
			);
		},

		getLiveTvSeriesTimers(params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/LiveTv/SeriesTimers',
					query: params,
					send: async (signal) =>
						(await liveTvApiSdk()).getLiveTvApi(api).getSeriesTimers(params, { signal })
				},
				requestOptions
			);
		},

		getLiveTvSeriesTimer(timerId, requestOptions) {
			return run(
				{
					method: 'GET',
					path: `/LiveTv/SeriesTimers/${encodeSegment(timerId)}`,
					send: async (signal) =>
						(await liveTvApiSdk()).getLiveTvApi(api).getSeriesTimer({ timerId }, { signal })
				},
				requestOptions
			);
		},

		getLiveTvTimers(params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/LiveTv/Timers',
					query: params,
					send: async (signal) =>
						(await liveTvApiSdk()).getLiveTvApi(api).getTimers(params, { signal })
				},
				requestOptions
			);
		},

		getLiveTvTimer(timerId, requestOptions) {
			return run(
				{
					method: 'GET',
					path: `/LiveTv/Timers/${encodeSegment(timerId)}`,
					send: async (signal) =>
						(await liveTvApiSdk()).getLiveTvApi(api).getTimer({ timerId }, { signal })
				},
				requestOptions
			);
		},

		getNewLiveTvTimerDefaults(params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/LiveTv/Timers/Defaults',
					query: params,
					send: async (signal) =>
						(await liveTvApiSdk()).getLiveTvApi(api).getDefaultTimer(params, { signal })
				},
				requestOptions
			);
		},

		createLiveTvSeriesTimer(timer, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/LiveTv/SeriesTimers',
					send: async (signal) =>
						(await liveTvApiSdk())
							.getLiveTvApi(api)
							.createSeriesTimer({ seriesTimerInfoDto: timer }, { signal })
				},
				requestOptions
			);
		},

		createLiveTvTimer(timer, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/LiveTv/Timers',
					send: async (signal) =>
						(await liveTvApiSdk())
							.getLiveTvApi(api)
							.createTimer({ timerInfoDto: timer }, { signal })
				},
				requestOptions
			);
		},

		cancelLiveTvSeriesTimer(timerId, requestOptions) {
			return run(
				{
					method: 'DELETE',
					path: `/LiveTv/SeriesTimers/${encodeSegment(timerId)}`,
					send: async (signal) =>
						(await liveTvApiSdk()).getLiveTvApi(api).cancelSeriesTimer({ timerId }, { signal })
				},
				requestOptions
			);
		},

		cancelLiveTvTimer(timerId, requestOptions) {
			return run(
				{
					method: 'DELETE',
					path: `/LiveTv/Timers/${encodeSegment(timerId)}`,
					send: async (signal) =>
						(await liveTvApiSdk()).getLiveTvApi(api).cancelTimer({ timerId }, { signal })
				},
				requestOptions
			);
		},

		updateLiveTvSeriesTimer(timer, requestOptions) {
			const { Id, ...seriesTimerInfoDto } = timer;

			return run(
				{
					method: 'POST',
					path: `/LiveTv/SeriesTimers/${encodeSegment(Id)}`,
					send: async (signal) =>
						(await liveTvApiSdk())
							.getLiveTvApi(api)
							.updateSeriesTimer({ timerId: Id, seriesTimerInfoDto }, { signal })
				},
				requestOptions
			);
		},

		updateLiveTvTimer(timer, requestOptions) {
			const { Id, ...timerInfoDto } = timer;

			return run(
				{
					method: 'POST',
					path: `/LiveTv/Timers/${encodeSegment(Id)}`,
					send: async (signal) =>
						(await liveTvApiSdk())
							.getLiveTvApi(api)
							.updateTimer({ timerId: Id, timerInfoDto }, { signal })
				},
				requestOptions
			);
		},

		getTunerHostTypes(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/LiveTv/TunerHosts/Types',
					send: async (signal) =>
						(await liveTvApiSdk()).getLiveTvApi(api).getTunerHostTypes({ signal })
				},
				requestOptions
			);
		},

		addTunerHost(tunerHost, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/LiveTv/TunerHosts',
					send: async (signal) =>
						(await liveTvApiSdk())
							.getLiveTvApi(api)
							.addTunerHost({ tunerHostInfo: tunerHost }, { signal })
				},
				requestOptions
			);
		},

		deleteTunerHost(id, requestOptions) {
			return run(
				{
					method: 'DELETE',
					path: '/LiveTv/TunerHosts',
					query: { id },
					send: async (signal) =>
						(await liveTvApiSdk()).getLiveTvApi(api).deleteTunerHost({ id }, { signal })
				},
				requestOptions
			);
		},

		discoverTuners(newDevicesOnly, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/LiveTv/Tuners/Discover',
					query: { newDevicesOnly },
					send: async (signal) =>
						(await liveTvApiSdk()).getLiveTvApi(api).discoverTuners({ newDevicesOnly }, { signal })
				},
				requestOptions
			);
		},

		addListingProvider(provider, validation = {}, requestOptions) {
			const query = {
				validateListings: validation.validateListings,
				validateLogin: validation.validateLogin
			};

			return run(
				{
					method: 'POST',
					path: '/LiveTv/ListingProviders',
					query,
					send: async (signal) =>
						(await liveTvApiSdk()).getLiveTvApi(api).addListingProvider(
							{
								listingsProviderInfo: provider,
								validateListings: validation.validateListings,
								validateLogin: validation.validateLogin
							},
							{ signal }
						)
				},
				requestOptions
			);
		},

		deleteListingProvider(id, requestOptions) {
			return run(
				{
					method: 'DELETE',
					path: '/LiveTv/ListingProviders',
					query: { id },
					send: async (signal) =>
						(await liveTvApiSdk()).getLiveTvApi(api).deleteListingProvider({ id }, { signal })
				},
				requestOptions
			);
		},

		getDefaultListingProvider(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/LiveTv/ListingProviders/Default',
					send: async (signal) =>
						(await liveTvApiSdk()).getLiveTvApi(api).getDefaultListingProvider({ signal })
				},
				requestOptions
			);
		},

		async getSchedulesDirectCountries(requestOptions): Promise<SchedulesDirectCountries> {
			const data = await run<unknown>(
				{
					method: 'GET',
					path: '/LiveTv/ListingProviders/SchedulesDirect/Countries',
					send: async (signal) =>
						(await liveTvApiSdk())
							.getLiveTvApi(api)
							.getSchedulesDirectCountries({ signal }) as unknown as Promise<AxiosResponse<unknown>>
				},
				requestOptions
			);

			return data as SchedulesDirectCountries;
		},

		getLineups(params, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/LiveTv/ListingProviders/Lineups',
					query: params,
					send: async (signal) =>
						(await liveTvApiSdk()).getLiveTvApi(api).getLineups({ ...params }, { signal })
				},
				requestOptions
			);
		},

		getChannelMappingOptions(providerId, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/LiveTv/ChannelMappingOptions',
					query: { providerId },
					send: async (signal) =>
						(await liveTvApiSdk())
							.getLiveTvApi(api)
							.getChannelMappingOptions({ providerId }, { signal })
				},
				requestOptions
			);
		},

		setChannelMapping(mapping, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/LiveTv/ChannelMappings',
					send: async (signal) =>
						(await liveTvApiSdk())
							.getLiveTvApi(api)
							.setChannelMapping({ setChannelMappingDto: mapping }, { signal })
				},
				requestOptions
			);
		}
	};
}

export type {
	ChannelMappingOptionsDto,
	ListingsProviderInfo,
	SetChannelMappingDto,
	TunerChannelMapping,
	TunerHostInfo
} from '@jellyfin/sdk/lib/generated-client/models';
export type { LiveTvOptions } from '@jellyfin/sdk/lib/generated-client/models/live-tv-options';
export type {
	LiveTvApiCancelSeriesTimerRequest,
	LiveTvApiCancelTimerRequest,
	LiveTvApiCreateSeriesTimerRequest,
	LiveTvApiCreateTimerRequest,
	LiveTvApiGetChannelRequest,
	LiveTvApiGetDefaultTimerRequest,
	LiveTvApiGetLiveTvChannelsRequest,
	LiveTvApiGetLiveTvProgramsRequest,
	LiveTvApiGetProgramRequest,
	LiveTvApiGetRecommendedProgramsRequest,
	LiveTvApiGetRecordingFoldersRequest,
	LiveTvApiGetRecordingsRequest,
	LiveTvApiGetSeriesTimerRequest,
	LiveTvApiGetSeriesTimersRequest,
	LiveTvApiGetTimerRequest,
	LiveTvApiGetTimersRequest,
	LiveTvApiUpdateSeriesTimerRequest,
	LiveTvApiUpdateTimerRequest
} from '@jellyfin/sdk/lib/generated-client/api/live-tv-api';
export type {
	BaseItemDto,
	SeriesTimerInfoDto,
	SeriesTimerInfoDtoQueryResult,
	TimerInfoDto,
	TimerInfoDtoQueryResult
} from '@jellyfin/sdk/lib/generated-client/models';

/**
 * Domaine « TV en direct » : chaînes et programmes du guide (côté utilisateur) et
 * administration des tuners, des fournisseurs de guide et du mappage des chaînes
 * (#69). Les écrans d'administration n'ajoutent rien à `client.ts` : tout passe par
 * le même pipeline `run()` et les appels SDK typés.
 */
import type {
	BaseItemDtoQueryResult,
	ChannelMappingOptionsDto,
	GuideInfo,
	ListingsProviderInfo,
	NameIdPair,
	SetChannelMappingDto,
	TunerChannelMapping,
	TunerHostInfo
} from '@jellyfin/sdk/lib/generated-client/models';
import type {
	LiveTvApiGetLiveTvChannelsRequest,
	LiveTvApiGetLiveTvProgramsRequest
} from '@jellyfin/sdk/lib/generated-client/api/live-tv-api';
import { getLiveTvApi } from '@jellyfin/sdk/lib/utils/api/index.js';
import type { AxiosResponse } from 'axios';
import type { ApiContext, ApiRequestOptions } from '../types.js';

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
	getLineups(
		params: ListingsLineupRequest,
		options?: ApiRequestOptions
	): Promise<NameIdPair[]>;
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
		},

		getTunerHostTypes(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/LiveTv/TunerHosts/Types',
					send: (signal) => getLiveTvApi(api).getTunerHostTypes({ signal })
				},
				requestOptions
			);
		},

		addTunerHost(tunerHost, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/LiveTv/TunerHosts',
					send: (signal) => getLiveTvApi(api).addTunerHost({ tunerHostInfo: tunerHost }, { signal })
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
					send: (signal) => getLiveTvApi(api).deleteTunerHost({ id }, { signal })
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
					send: (signal) =>
						getLiveTvApi(api).discoverTuners({ newDevicesOnly }, { signal })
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
					send: (signal) =>
						getLiveTvApi(api).addListingProvider(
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
					send: (signal) => getLiveTvApi(api).deleteListingProvider({ id }, { signal })
				},
				requestOptions
			);
		},

		getDefaultListingProvider(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/LiveTv/ListingProviders/Default',
					send: (signal) => getLiveTvApi(api).getDefaultListingProvider({ signal })
				},
				requestOptions
			);
		},

		async getSchedulesDirectCountries(requestOptions): Promise<SchedulesDirectCountries> {
			const data = await run<unknown>(
				{
					method: 'GET',
					path: '/LiveTv/ListingProviders/SchedulesDirect/Countries',
					send: (signal) =>
						getLiveTvApi(api).getSchedulesDirectCountries({ signal }) as unknown as Promise<
							AxiosResponse<unknown>
						>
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
					send: (signal) => getLiveTvApi(api).getLineups({ ...params }, { signal })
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
					send: (signal) => getLiveTvApi(api).getChannelMappingOptions({ providerId }, { signal })
				},
				requestOptions
			);
		},

		setChannelMapping(mapping, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/LiveTv/ChannelMappings',
					send: (signal) =>
						getLiveTvApi(api).setChannelMapping({ setChannelMappingDto: mapping }, { signal })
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
export type { LiveTvApiGetLiveTvChannelsRequest, LiveTvApiGetLiveTvProgramsRequest } from '@jellyfin/sdk/lib/generated-client/api/live-tv-api';

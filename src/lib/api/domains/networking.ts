/**
 * Domaine « réseau » : configuration réseau du serveur (`/System/Configuration/network`).
 */
import type { NetworkConfiguration } from '@jellyfin/sdk/lib/generated-client/models';
import { getSystemApi } from '@jellyfin/sdk/lib/utils/api/index.js';
import type { AxiosResponse } from 'axios';
import type { ApiContext, ApiRequestOptions } from '../types.js';

export interface NetworkingDomain {
	/**
	 * `GET /System/Configuration/network` — configuration réseau du serveur
	 * (`NetworkConfiguration`), même pipeline que `getNamedConfiguration`.
	 */
	getNetworkConfiguration(options?: ApiRequestOptions): Promise<NetworkConfiguration>;
	/** `POST /System/Configuration/network` — écrit la configuration réseau (§2 ter). */
	updateNetworkConfiguration(
		configuration: NetworkConfiguration,
		options?: ApiRequestOptions
	): Promise<void>;
}

export function createNetworkingDomain({ api, run }: ApiContext): NetworkingDomain {
	return {
		getNetworkConfiguration(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/System/Configuration/network',
					send: (signal) =>
						getSystemApi(api).getNamedConfiguration({ key: 'network' }, { signal }) as unknown as Promise<
							AxiosResponse<NetworkConfiguration>
						>
				},
				requestOptions
			);
		},

		updateNetworkConfiguration(configuration, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/System/Configuration/network',
					send: (signal) =>
						getSystemApi(api).updateNamedConfiguration(
							{ key: 'network', body: configuration },
							{ signal }
						)
				},
				requestOptions
			);
		}
	};
}

export type { NetworkConfiguration };

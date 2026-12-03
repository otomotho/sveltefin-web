/**
 * Domaine « système » : configuration serveur complète et nommée, horloge.
 */
import type {
	ServerConfiguration,
	UtcTimeResponse
} from '@jellyfin/sdk/lib/generated-client/models';
import { getSystemApi } from '@jellyfin/sdk/lib/utils/api/index.js';
import type { AxiosResponse } from 'axios';
import type { ApiContext, ApiRequestOptions } from '../types.js';
import { encodeSegment } from '../types.js';

export interface SystemDomain {
	/** `GET /System/Configuration` — configuration serveur complète (admin). */
	getConfiguration(options?: ApiRequestOptions): Promise<ServerConfiguration>;
	/** `POST /System/Configuration` — écrit la configuration serveur complète. */
	updateConfiguration(
		configuration: ServerConfiguration,
		options?: ApiRequestOptions
	): Promise<void>;
	/**
	 * `GET /System/Configuration/{key}` — configuration nommée (`metadata`,
	 * `xbmcmetadata`…). Le SDK type la réponse `File` alors qu'Axios la décode
	 * déjà en JSON : le cast est porté par cette seule fonction générique.
	 */
	getNamedConfiguration<T>(key: string, options?: ApiRequestOptions): Promise<T>;
	/** `POST /System/Configuration/{key}` — écrit une configuration nommée. */
	updateNamedConfiguration(
		key: string,
		body: unknown,
		options?: ApiRequestOptions
	): Promise<void>;
	/** `GET /GetUtcTime` — horloge serveur (ping d'offset SyncPlay). */
	getUtcTime(options?: ApiRequestOptions): Promise<UtcTimeResponse>;
}

export function createSystemDomain({ api, run }: ApiContext): SystemDomain {
	return {
		getConfiguration(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/System/Configuration',
					send: (signal) => getSystemApi(api).getConfiguration({ signal })
				},
				requestOptions
			);
		},

		updateConfiguration(configuration, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/System/Configuration',
					send: (signal) =>
						getSystemApi(api).updateConfiguration(
							{ serverConfiguration: configuration },
							{ signal }
						)
				},
				requestOptions
			);
		},

		async getNamedConfiguration<T>(key: string, requestOptions?: ApiRequestOptions): Promise<T> {
			const data = await run<unknown>(
				{
					method: 'GET',
					path: `/System/Configuration/${encodeSegment(key)}`,
					send: (signal) =>
						getSystemApi(api).getNamedConfiguration({ key }, { signal }) as unknown as Promise<
							AxiosResponse<unknown>
						>
				},
				requestOptions
			);

			return data as T;
		},

		updateNamedConfiguration(key, body, requestOptions) {
			return run(
				{
					method: 'POST',
					path: `/System/Configuration/${encodeSegment(key)}`,
					send: (signal) =>
						getSystemApi(api).updateNamedConfiguration({ key, body }, { signal })
				},
				requestOptions
			);
		},

		getUtcTime(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/GetUtcTime',
					send: (signal) => getSystemApi(api).getUtcTime({ signal })
				},
				requestOptions
			);
		}
	};
}

export type { ServerConfiguration, UtcTimeResponse };

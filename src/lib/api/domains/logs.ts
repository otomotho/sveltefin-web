/**
 * Domaine « journaux » : journal d'activité et fichiers de log du serveur,
 * en texte ou en octets pour téléchargement.
 */
import type {
	ActivityLogEntryQueryResult,
	LogFile
} from '@jellyfin/sdk/lib/generated-client/models';
import type { SystemApiGetLogEntriesRequest } from '@jellyfin/sdk/lib/generated-client/api/system-api';
import type { AxiosResponse } from 'axios';
import type { ApiContext, ApiRequestOptions } from '../types.js';

import { lazyImport } from '../lazy-sdk.js';

const systemApiSdk = lazyImport(() => import('@jellyfin/sdk/lib/utils/api/system-api.js'));

export interface LogsDomain {
	/**
	 * `GET /System/ActivityLog/Entries` — journal d'activité paginé (#55).
	 * Reprend `useLogEntries` de la référence : `startIndex`/`limit`,
	 * `hasUserId` pour la vue Tout/Utilisateur/Système, filtres de colonne,
	 * `sortBy`/`sortOrder` en tableaux répétés.
	 */
	getLogEntries(
		params?: SystemApiGetLogEntriesRequest,
		options?: ApiRequestOptions
	): Promise<ActivityLogEntryQueryResult>;
	/**
	 * `GET /System/Logs` — fichiers de journal du serveur (nom, taille, dates).
	 * Même endpoint que `useServerLogs` de la référence.
	 */
	getServerLogs(options?: ApiRequestOptions): Promise<LogFile[]>;
	/**
	 * `GET /System/Logs/Log?name=…` — contenu d'un fichier de journal en texte
	 * brut. Le SDK type la réponse en `File` alors que le serveur rend du texte
	 * (`text/plain`), comme le constate `useServerLog` de la référence.
	 */
	getLogFile(name: string, options?: ApiRequestOptions): Promise<string>;
	/**
	 * Même endpoint que `getLogFile`, mais en octets bruts (`arraybuffer`) pour
	 * un téléchargement fidèle au fichier serveur, sans réencodage texte.
	 */
	downloadLogFile(name: string, options?: ApiRequestOptions): Promise<ArrayBuffer>;
}

export function createLogsDomain({ api, run }: ApiContext): LogsDomain {
	return {
		getLogEntries(params, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/System/ActivityLog/Entries',
					query: params,
					send: async (signal) =>
						(await systemApiSdk()).getSystemApi(api).getLogEntries(params, { signal })
				},
				requestOptions
			);
		},

		getServerLogs(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/System/Logs',
					send: async (signal) => (await systemApiSdk()).getSystemApi(api).getServerLogs({ signal })
				},
				requestOptions
			);
		},

		getLogFile(name, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/System/Logs/Log',
					query: { name },
					// Le SDK type la réponse en `File` ; le serveur rend du texte brut.
					send: async (signal) =>
						(await systemApiSdk())
							.getSystemApi(api)
							.getLogFile({ name }, { signal, responseType: 'text' }) as unknown as Promise<
							AxiosResponse<string>
						>
				},
				requestOptions
			);
		},

		downloadLogFile(name, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/System/Logs/Log',
					query: { name },
					// `arraybuffer` conserve les octets exacts du fichier serveur.
					send: async (signal) =>
						(await systemApiSdk())
							.getSystemApi(api)
							.getLogFile({ name }, { signal, responseType: 'arraybuffer' }) as unknown as Promise<
							AxiosResponse<ArrayBuffer>
						>
				},
				requestOptions
			);
		}
	};
}

export type { ActivityLogEntryQueryResult, LogFile };
export type { SystemApiGetLogEntriesRequest } from '@jellyfin/sdk/lib/generated-client/api/system-api';

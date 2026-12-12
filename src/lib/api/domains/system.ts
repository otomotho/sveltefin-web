/**
 * Domaine « système » : informations et chemins du serveur (issue 155), configuration
 * complète et nommée, horloge, redémarrage et extinction, et sauvegardes du serveur
 * (#66 — `createBackupDomain` serait un module d'une seule responsabilité, mais trois
 * appels très liés à l'administration système ne justifient pas un domaine à part).
 */
import type {
	BackupManifestDto,
	BackupOptionsDto,
	EndPointInfo,
	ServerConfiguration,
	SystemInfo,
	SystemStorageDto,
	UtcTimeResponse
} from '@jellyfin/sdk/lib/generated-client/models';
import type { AxiosResponse } from 'axios';
import type { ApiContext, ApiRequestOptions } from '../types.js';
import { encodeSegment } from '../types.js';

import { lazyImport } from '../lazy-sdk.js';

const backupApiSdk = lazyImport(() => import('@jellyfin/sdk/lib/utils/api/backup-api.js'));
const systemApiSdk = lazyImport(() => import('@jellyfin/sdk/lib/utils/api/system-api.js'));

export interface SystemDomain {
	/** `GET /System/Info` — informations du serveur affichées par l'accueil (issue 155). */
	getSystemInfo(options?: ApiRequestOptions): Promise<SystemInfo>;
	/** `GET /System/Info/Storage` — chemins et espaces disque du serveur (issue 155). */
	getSystemStorage(options?: ApiRequestOptions): Promise<SystemStorageDto>;
	/**
	 * `GET /System/Endpoint` — le client est-il sur le réseau local du serveur ?
	 * Choisit la qualité de lecture affichée par les préférences (#46).
	 */
	getEndpointInfo(options?: ApiRequestOptions): Promise<EndPointInfo>;
	/** `POST /System/Restart` — redémarre le serveur (`ServerInfoWidget`). */
	restartServer(options?: ApiRequestOptions): Promise<void>;
	/** `POST /System/Shutdown` — éteint le serveur (`ServerInfoWidget`). */
	shutdownServer(options?: ApiRequestOptions): Promise<void>;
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
	updateNamedConfiguration(key: string, body: unknown, options?: ApiRequestOptions): Promise<void>;
	/** `GET /GetUtcTime` — horloge serveur (ping d'offset SyncPlay). */
	getUtcTime(options?: ApiRequestOptions): Promise<UtcTimeResponse>;
	/**
	 * `GET /Backup` — sauvegardes présentes dans le dossier de sauvegarde (#66).
	 * Le serveur rend un tableau nu de manifestes (chemin, version, date, options).
	 */
	listBackups(options?: ApiRequestOptions): Promise<BackupManifestDto[]>;
	/**
	 * `POST /Backup/Create` — crée une sauvegarde et rend son manifeste. Le POST
	 * peut durer longtemps (archive du serveur) : la progression n'a pas de
	 * pourcentage côté API, l'écran affiche donc une barre indéterminée.
	 */
	createBackup(
		backupOptions: BackupOptionsDto,
		options?: ApiRequestOptions
	): Promise<BackupManifestDto>;
	/**
	 * `POST /Backup/Restore` — remplace les données du serveur par l'archive
	 * désignée puis redémarre le serveur. Action destructive : l'écran exige deux
	 * confirmations explicites avant cet appel.
	 */
	startRestoreBackup(archiveFileName: string, options?: ApiRequestOptions): Promise<void>;
}

export function createSystemDomain({ api, run }: ApiContext): SystemDomain {
	return {
		getSystemInfo(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/System/Info',
					send: async (signal) => (await systemApiSdk()).getSystemApi(api).getSystemInfo({ signal })
				},
				requestOptions
			);
		},

		getSystemStorage(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/System/Info/Storage',
					send: async (signal) =>
						(await systemApiSdk()).getSystemApi(api).getSystemStorage({ signal })
				},
				requestOptions
			);
		},

		getEndpointInfo(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/System/Endpoint',
					send: async (signal) =>
						(await systemApiSdk()).getSystemApi(api).getEndpointInfo({ signal })
				},
				requestOptions
			);
		},

		restartServer(requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/System/Restart',
					send: async (signal) =>
						(await systemApiSdk()).getSystemApi(api).restartApplication({ signal })
				},
				requestOptions
			);
		},

		shutdownServer(requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/System/Shutdown',
					send: async (signal) =>
						(await systemApiSdk()).getSystemApi(api).shutdownApplication({ signal })
				},
				requestOptions
			);
		},

		getConfiguration(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/System/Configuration',
					send: async (signal) =>
						(await systemApiSdk()).getSystemApi(api).getConfiguration({ signal })
				},
				requestOptions
			);
		},

		updateConfiguration(configuration, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/System/Configuration',
					send: async (signal) =>
						(await systemApiSdk())
							.getSystemApi(api)
							.updateConfiguration({ serverConfiguration: configuration }, { signal })
				},
				requestOptions
			);
		},

		async getNamedConfiguration<T>(key: string, requestOptions?: ApiRequestOptions): Promise<T> {
			const data = await run<unknown>(
				{
					method: 'GET',
					path: `/System/Configuration/${encodeSegment(key)}`,
					send: async (signal) =>
						(await systemApiSdk())
							.getSystemApi(api)
							.getNamedConfiguration({ key }, { signal }) as unknown as Promise<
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
					send: async (signal) =>
						(await systemApiSdk())
							.getSystemApi(api)
							.updateNamedConfiguration({ key, body }, { signal })
				},
				requestOptions
			);
		},

		getUtcTime(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/GetUtcTime',
					send: async (signal) => (await systemApiSdk()).getSystemApi(api).getUtcTime({ signal })
				},
				requestOptions
			);
		},

		listBackups(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Backup',
					send: async (signal) => (await backupApiSdk()).getBackupApi(api).listBackups({ signal })
				},
				requestOptions
			);
		},

		createBackup(backupOptions, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/Backup/Create',
					send: async (signal) =>
						(await backupApiSdk())
							.getBackupApi(api)
							.createBackup({ backupOptionsDto: backupOptions }, { signal })
				},
				requestOptions
			);
		},

		startRestoreBackup(archiveFileName, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/Backup/Restore',
					send: async (signal) =>
						(await backupApiSdk())
							.getBackupApi(api)
							.startRestoreBackup(
								{ backupRestoreRequestDto: { ArchiveFileName: archiveFileName } },
								{ signal }
							)
				},
				requestOptions
			);
		}
	};
}

export type {
	BackupManifestDto,
	BackupOptionsDto,
	EndPointInfo,
	ServerConfiguration,
	SystemInfo,
	SystemStorageDto,
	UtcTimeResponse
};

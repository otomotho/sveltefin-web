/**
 * Domaine « plugins » : plugins installés, catalogue de paquets, dépôts et
 * pages de configuration fournies par les plugins.
 */
import type {
	ConfigurationPageInfo,
	PackageInfo,
	PluginInfo,
	RepositoryInfo
} from '@jellyfin/sdk/lib/generated-client/models';
import type {
	PluginApiGetConfigurationPagesRequest,
	PluginApiGetPackageInfoRequest,
	PluginApiInstallPackageRequest
} from '@jellyfin/sdk/lib/generated-client/api/plugin-api';
import type { ApiContext, ApiRequestOptions } from '../types.js';
import { encodeSegment } from '../types.js';

import { lazyImport } from '../lazy-sdk.js';

const pluginApiSdk = lazyImport(() => import('@jellyfin/sdk/lib/utils/api/plugin-api.js'));

export interface PluginsDomain {
	/**
	 * `GET /Plugins` — plugins installés, avec leur statut (actif, redémarrage
	 * requis, désactivé…).
	 */
	getPlugins(options?: ApiRequestOptions): Promise<PluginInfo[]>;
	/** `GET /Packages` — catalogue agrégé de tous les dépôts activés. */
	getPackages(options?: ApiRequestOptions): Promise<PackageInfo[]>;
	/** `GET /Packages/{name}` — fiche d'un paquet et ses versions disponibles. */
	getPackageInfo(
		params: PluginApiGetPackageInfoRequest,
		options?: ApiRequestOptions
	): Promise<PackageInfo>;
	/** `GET /Repositories` — dépôts de plugins configurés sur le serveur. */
	getRepositories(options?: ApiRequestOptions): Promise<RepositoryInfo[]>;
	/**
	 * `POST /Repositories` — remplace la liste complète.
	 * L'API serveur n'expose ni ajout ni suppression unitaire : l'appelant envoie
	 * l'état voulu, comme la référence (`setRepositories`).
	 */
	setRepositories(
		repositories: readonly RepositoryInfo[],
		options?: ApiRequestOptions
	): Promise<void>;
	/** `GET /Plugins/ConfigurationPages` — pages fournies par les plugins. */
	getConfigurationPages(
		params?: PluginApiGetConfigurationPagesRequest,
		options?: ApiRequestOptions
	): Promise<ConfigurationPageInfo[]>;
	/**
	 * `POST /Packages/Installed/{name}` — installe une version (dernière par
	 * défaut). Le serveur marque le plugin `Restart` jusqu'au redémarrage.
	 */
	installPackage(
		request: PluginApiInstallPackageRequest,
		options?: ApiRequestOptions
	): Promise<void>;
	/** `DELETE /Plugins/{pluginId}/{version}` — désinstalle une version installée. */
	uninstallPlugin(pluginId: string, version: string, options?: ApiRequestOptions): Promise<void>;
	/** `POST /Plugins/{pluginId}/{version}/Enable` — réactive sans redémarrage. */
	enablePlugin(pluginId: string, version: string, options?: ApiRequestOptions): Promise<void>;
	/** `POST /Plugins/{pluginId}/{version}/Disable` — désactive sans redémarrage. */
	disablePlugin(pluginId: string, version: string, options?: ApiRequestOptions): Promise<void>;
}

export function createPluginsDomain({ api, run }: ApiContext): PluginsDomain {
	return {
		getPlugins(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Plugins',
					send: async (signal) => (await pluginApiSdk()).getPluginApi(api).getPlugins({ signal })
				},
				requestOptions
			);
		},

		getPackages(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Packages',
					send: async (signal) => (await pluginApiSdk()).getPluginApi(api).getPackages({ signal })
				},
				requestOptions
			);
		},

		getPackageInfo(params, requestOptions) {
			const path = `/Packages/${encodeSegment(params.name)}`;

			return run(
				{
					method: 'GET',
					path,
					query: params,
					send: async (signal) =>
						(await pluginApiSdk()).getPluginApi(api).getPackageInfo(params, { signal })
				},
				requestOptions
			);
		},

		getRepositories(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Repositories',
					send: async (signal) =>
						(await pluginApiSdk()).getPluginApi(api).getRepositories({ signal })
				},
				requestOptions
			);
		},

		setRepositories(repositories, requestOptions) {
			const body = [...repositories];
			// `query: {}` explicite : la trace reste lisible (aucun secret dans le
			// corps, seulement des URLs de dépôts).
			return run(
				{
					method: 'POST',
					path: '/Repositories',
					query: {},
					send: async (signal) =>
						(await pluginApiSdk())
							.getPluginApi(api)
							.setRepositories({ repositoryInfo: body }, { signal })
				},
				requestOptions
			);
		},

		getConfigurationPages(params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					// Le SDK 1.0.2 appelle `/web/ConfigurationPages` (endpoint servi par
					// le montage web du serveur), comme la référence.
					path: '/web/ConfigurationPages',
					query: params,
					send: async (signal) =>
						(await pluginApiSdk()).getPluginApi(api).getConfigurationPages(params, { signal })
				},
				requestOptions
			);
		},

		installPackage(request, requestOptions) {
			const query = {
				assemblyGuid: request.assemblyGuid,
				version: request.version,
				repositoryUrl: request.repositoryUrl
			};

			return run(
				{
					method: 'POST',
					path: `/Packages/Installed/${encodeSegment(request.name)}`,
					query,
					send: async (signal) =>
						(await pluginApiSdk()).getPluginApi(api).installPackage(request, { signal })
				},
				requestOptions
			);
		},

		uninstallPlugin(pluginId, version, requestOptions) {
			return run(
				{
					method: 'DELETE',
					path: `/Plugins/${encodeSegment(pluginId)}/${encodeSegment(version)}`,
					send: async (signal) =>
						(await pluginApiSdk())
							.getPluginApi(api)
							.uninstallPluginByVersion({ pluginId, version }, { signal })
				},
				requestOptions
			);
		},

		enablePlugin(pluginId, version, requestOptions) {
			return run(
				{
					method: 'POST',
					path: `/Plugins/${encodeSegment(pluginId)}/${encodeSegment(version)}/Enable`,
					send: async (signal) =>
						(await pluginApiSdk()).getPluginApi(api).enablePlugin({ pluginId, version }, { signal })
				},
				requestOptions
			);
		},

		disablePlugin(pluginId, version, requestOptions) {
			return run(
				{
					method: 'POST',
					path: `/Plugins/${encodeSegment(pluginId)}/${encodeSegment(version)}/Disable`,
					send: async (signal) =>
						(await pluginApiSdk())
							.getPluginApi(api)
							.disablePlugin({ pluginId, version }, { signal })
				},
				requestOptions
			);
		}
	};
}

export type { ConfigurationPageInfo, PackageInfo, PluginInfo, RepositoryInfo };
export type {
	PluginApiGetConfigurationPagesRequest,
	PluginApiGetPackageInfoRequest,
	PluginApiInstallPackageRequest
} from '@jellyfin/sdk/lib/generated-client/api/plugin-api';

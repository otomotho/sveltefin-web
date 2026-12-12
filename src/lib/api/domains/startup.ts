/**
 * Domaine « premier lancement » : assistant de configuration initiale
 * (`/Startup/*`), appelable sans jeton tant que l'assistant n'est pas terminé.
 */
import type {
	StartupConfigurationDto,
	StartupUserDto
} from '@jellyfin/sdk/lib/generated-client/models';
import type { ApiContext, ApiRequestOptions } from '../types.js';

import { lazyImport } from '../lazy-sdk.js';

const startupApiSdk = lazyImport(() => import('@jellyfin/sdk/lib/utils/api/startup-api.js'));

export interface StartupDomain {
	/**
	 * `GET /Startup/Configuration` — configuration du premier lancement.
	 * Ces endpoints sont publics tant que l'assistant n'est pas terminé ; le
	 * client peut les appeler sans jeton, comme `jellyfin-web@6d967b1`.
	 */
	getStartupConfiguration(options?: ApiRequestOptions): Promise<StartupConfigurationDto>;
	/** `POST /Startup/Configuration` — nom, langue d'interface et métadonnées. */
	updateStartupConfiguration(
		configuration: StartupConfigurationDto,
		options?: ApiRequestOptions
	): Promise<void>;
	/** `GET /Startup/User` — premier utilisateur (placeholder `root` avant création). */
	getStartupUser(options?: ApiRequestOptions): Promise<StartupUserDto>;
	/** `POST /Startup/User` — crée le compte administrateur du premier lancement. */
	updateStartupUser(user: StartupUserDto, options?: ApiRequestOptions): Promise<void>;
	/** `POST /Startup/RemoteAccess` — active ou bloque les connexions distantes. */
	setStartupRemoteAccess(enabled: boolean, options?: ApiRequestOptions): Promise<void>;
	/** `POST /Startup/Complete` — clôt l'assistant de premier lancement. */
	completeStartup(options?: ApiRequestOptions): Promise<void>;
}

export function createStartupDomain({ api, run }: ApiContext): StartupDomain {
	return {
		getStartupConfiguration(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Startup/Configuration',
					send: async (signal) =>
						(await startupApiSdk()).getStartupApi(api).getStartupConfiguration({ signal })
				},
				requestOptions
			);
		},

		updateStartupConfiguration(configuration, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/Startup/Configuration',
					query: configuration,
					send: async (signal) =>
						(await startupApiSdk())
							.getStartupApi(api)
							.updateInitialConfiguration({ startupConfigurationDto: configuration }, { signal })
				},
				requestOptions
			);
		},

		getStartupUser(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Startup/User',
					send: async (signal) =>
						(await startupApiSdk()).getStartupApi(api).getFirstUser({ signal })
				},
				requestOptions
			);
		},

		updateStartupUser(user, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/Startup/User',
					query: user,
					send: async (signal) =>
						(await startupApiSdk())
							.getStartupApi(api)
							.updateStartupUser({ startupUserDto: user }, { signal })
				},
				requestOptions
			);
		},

		setStartupRemoteAccess(enabled, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/Startup/RemoteAccess',
					query: { enabled },
					send: async (signal) =>
						(await startupApiSdk())
							.getStartupApi(api)
							.setRemoteAccess(
								{ startupRemoteAccessDto: { EnableRemoteAccess: enabled } },
								{ signal }
							)
				},
				requestOptions
			);
		},

		completeStartup(requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/Startup/Complete',
					send: async (signal) =>
						(await startupApiSdk()).getStartupApi(api).completeWizard({ signal })
				},
				requestOptions
			);
		}
	};
}

export type { StartupConfigurationDto, StartupUserDto };

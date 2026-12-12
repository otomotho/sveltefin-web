/**
 * Point d'entrée HTTP unique du client.
 *
 * Le SDK officiel reste la source des types et des URLs ; cette couche ajoute
 * seulement ce qu'il ne fournit pas : en-têtes X-Emby, timeout, annulation,
 * retry borné, erreurs discriminées et trace comparable par le harnais
 * dual-run. Aucun composant ne doit importer `@jellyfin/sdk` ni appeler
 * `fetch` directement (règle ESLint).
 *
 * Depuis le découpage par domaine (issue 161), ce fichier ne contient plus que le
 * transversal (contexte HTTP, auth/session, `run`, erreurs) et compose les
 * modules de `src/lib/api/domains/`. Ajouter un écran admin ne touche donc plus
 * ce fichier : il ajoute ses méthodes dans son domaine.
 *
 * Les getters du client généré (`getUserApi`, `getSystemApi`…) ne sont importés
 * qu'au premier appel, par `lazyImport` (voir `lazy-sdk.ts`) : chargés
 * statiquement, ils entraient le client généré entier (~50 Ko gzip) dans le
 * shell initial alors qu'aucun appel d'API n'a lieu avant l'hydratation.
 */
import { Api } from '@jellyfin/sdk/lib/api.js';
import type { ClientInfo, DeviceInfo } from '@jellyfin/sdk';
import type { AxiosInstance } from 'axios';
import axios from 'axios';
import type {
	AuthenticationResult,
	PublicSystemInfo,
	UserDto
} from '@jellyfin/sdk/lib/generated-client/models';
import { ApiRequestError, normalizeApiError } from './errors.js';
import { sanitizeQuery, type ApiTraceEntry, type ApiTraceSink } from './trace.js';
import type { ApiContext, ApiOperation, ApiRequestOptions } from './types.js';
import { createBrandingDomain } from './domains/branding.js';
import { createCollectionsDomain } from './domains/collections.js';
import { createDevicesDomain } from './domains/devices.js';
import { createItemsDomain } from './domains/items.js';
import { createKeysDomain } from './domains/keys.js';
import { createLibrariesDomain } from './domains/libraries.js';
import { createLivestreamDomain } from './domains/livestream.js';
import { createLocalizationDomain } from './domains/localization.js';
import { createLogsDomain } from './domains/logs.js';
import { createMusicDomain } from './domains/music.js';
import { createNetworkingDomain } from './domains/networking.js';
import { createPlaybackDomain } from './domains/playback.js';
import { createPlaylistsDomain } from './domains/playlists.js';
import { createPluginsDomain } from './domains/plugins.js';
import { createQuickConnectDomain } from './domains/quickconnect.js';
import { createSessionsDomain } from './domains/sessions.js';
import { createShowsDomain } from './domains/shows.js';
import { createStartupDomain } from './domains/startup.js';
import { createSystemDomain } from './domains/system.js';
import { createTasksDomain } from './domains/tasks.js';
import { createUsersDomain } from './domains/users.js';

import type { BrandingDomain } from './domains/branding.js';
import type { CollectionsDomain } from './domains/collections.js';
import type { DevicesDomain } from './domains/devices.js';
import type { ItemsDomain } from './domains/items.js';
import type { KeysDomain } from './domains/keys.js';
import type { LibrariesDomain } from './domains/libraries.js';
import type { LivestreamDomain } from './domains/livestream.js';
import type { LocalizationDomain } from './domains/localization.js';
import type { LogsDomain } from './domains/logs.js';
import type { MusicDomain } from './domains/music.js';
import type { NetworkingDomain } from './domains/networking.js';
import type { PlaybackDomain } from './domains/playback.js';
import type { PlaylistsDomain } from './domains/playlists.js';
import type { PluginsDomain } from './domains/plugins.js';
import type { QuickConnectDomain } from './domains/quickconnect.js';
import type { SessionsDomain } from './domains/sessions.js';
import type { ShowsDomain } from './domains/shows.js';
import type { StartupDomain } from './domains/startup.js';
import type { SystemDomain } from './domains/system.js';
import type { TasksDomain } from './domains/tasks.js';
import type { UsersDomain } from './domains/users.js';

import { lazyImport } from './lazy-sdk.js';

const authenticationApiSdk = lazyImport(
	() => import('@jellyfin/sdk/lib/utils/api/authentication-api.js')
);
const sessionApiSdk = lazyImport(() => import('@jellyfin/sdk/lib/utils/api/session-api.js'));
const systemApiSdk = lazyImport(() => import('@jellyfin/sdk/lib/utils/api/system-api.js'));
const userApiSdk = lazyImport(() => import('@jellyfin/sdk/lib/utils/api/user-api.js'));

export type { ApiErrorKind, ApiRequestError } from './errors.js';
export { isApiError } from './errors.js';
export type { ApiTraceEntry, ApiTraceQueryValue, ApiTraceSink } from './trace.js';
export type { ApiRequestOptions } from './types.js';
export type { ApiContext, ApiOperation, ApiRun } from './types.js';
export type { CreateUserRequest } from './domains/users.js';
export type { PlaybackProgressReport } from './domains/playback.js';
export type { SyncPlaySocketHandlers } from './domains/sessions.js';
export type {
	AddVirtualFolderRequest,
	RemoveVirtualFolderRequest,
	RenameVirtualFolderRequest
} from './domains/libraries.js';

const DEFAULT_CLIENT_INFO: ClientInfo = { name: 'sveltefin-web', version: '0.0.0' };
const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_RETRIES = 2;
const DEFAULT_RETRY_DELAY_MS = 200;
const IDEMPOTENT_METHODS = new Set(['GET', 'HEAD', 'OPTIONS', 'DELETE']);

export interface ApiRetryOptions {
	/** Nombre de réessais après l'essaie initial. `0` désactive le retry. */
	readonly maxRetries?: number;
	/** Délai de base en ms ; doublé à chaque réessai. */
	readonly delayMs?: number;
}

export interface CreateApiClientOptions {
	readonly baseUrl: string;
	readonly accessToken?: string;
	readonly clientInfo?: Partial<ClientInfo>;
	readonly deviceInfo: DeviceInfo;
	/** Timeout Axios par tentative, en ms. */
	readonly timeoutMs?: number;
	readonly retry?: ApiRetryOptions;
	/** Active la trace ; sans sink, la couche reste muette. */
	readonly trace?: ApiTraceSink;
}

/**
 * Façade publique du client : le transversal (base, jeton, auth/session) plus
 * la composition des domaines. Chaque domaine porte ses propres signatures
 * dans `src/lib/api/domains/`.
 */
export interface JellyfinApiClient
	extends
		UsersDomain,
		DevicesDomain,
		KeysDomain,
		PluginsDomain,
		LogsDomain,
		TasksDomain,
		LibrariesDomain,
		NetworkingDomain,
		SessionsDomain,
		SystemDomain,
		PlaybackDomain,
		LivestreamDomain,
		ItemsDomain,
		MusicDomain,
		CollectionsDomain,
		PlaylistsDomain,
		ShowsDomain,
		StartupDomain,
		LocalizationDomain,
		BrandingDomain,
		QuickConnectDomain {
	readonly baseUrl: string;
	readonly accessToken: string | undefined;
	setAccessToken(token: string | null | undefined): void;
	getCurrentUser(options?: ApiRequestOptions): Promise<UserDto>;
	/** `GET /System/Info/Public` — découverte d'un serveur, sans authentification. */
	getPublicSystemInfo(options?: ApiRequestOptions): Promise<PublicSystemInfo>;
	/**
	 * `POST /Sessions/Logout` — ferme la session côté serveur.
	 * Le jeton courant reste sur le client ; c'est à l'appelant de l'effacer.
	 */
	logoutSession(options?: ApiRequestOptions): Promise<void>;
	authenticate(
		username: string,
		password: string,
		options?: ApiRequestOptions
	): Promise<AuthenticationResult>;
}

function createHttpClient(
	clientInfo: ClientInfo,
	deviceInfo: DeviceInfo,
	timeoutMs: number
): AxiosInstance {
	const http = axios.create({ timeout: timeoutMs });
	const headers = http.defaults.headers.common as Record<string, string>;

	headers['X-Emby-Client'] = clientInfo.name;
	headers['X-Emby-Device'] = deviceInfo.name;
	headers['X-Emby-DeviceId'] = deviceInfo.id;
	headers['X-Emby-Version'] = clientInfo.version;

	return http;
}

export function createJellyfinApiClient(options: CreateApiClientOptions): JellyfinApiClient {
	if (!options.baseUrl) {
		throw new TypeError('createJellyfinApiClient : `baseUrl` est requis.');
	}
	if (!options.deviceInfo?.id || !options.deviceInfo.name) {
		throw new TypeError(
			'createJellyfinApiClient : `deviceInfo.id` et `deviceInfo.name` sont requis.'
		);
	}

	const clientInfo: ClientInfo = {
		name: options.clientInfo?.name ?? DEFAULT_CLIENT_INFO.name,
		version: options.clientInfo?.version ?? DEFAULT_CLIENT_INFO.version
	};
	const deviceInfo = options.deviceInfo;
	const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
	const maxRetries = options.retry?.maxRetries ?? DEFAULT_MAX_RETRIES;
	const retryDelayMs = options.retry?.delayMs ?? DEFAULT_RETRY_DELAY_MS;
	const trace = options.trace;

	const http = createHttpClient(clientInfo, deviceInfo, timeoutMs);
	let accessToken = options.accessToken ?? '';

	function updateTokenHeader(): void {
		const headers = http.defaults.headers.common as Record<string, string | undefined>;
		if (accessToken) headers['X-Emby-Token'] = accessToken;
		else delete headers['X-Emby-Token'];
	}

	updateTokenHeader();

	// `new Api(…)` plutôt que `new Jellyfin(…).createApi(…)` : même instance, mais
	// le constructeur `Jellyfin` instancie en plus un `DiscoveryService` qui tire
	// `system-api` (~14 Ko) dans le shell alors que la découverte n'est pas utilisée.
	const api = new Api(options.baseUrl, clientInfo, deviceInfo, accessToken, http);

	function setAccessToken(token: string | null | undefined): void {
		accessToken = token ?? '';
		api.update({ accessToken });
		updateTokenHeader();
	}

	function emit(entry: ApiTraceEntry): void {
		if (!trace) return;

		try {
			trace(entry);
		} catch {
			// Une trace défaillante ne doit jamais faire échouer une requête.
		}
	}

	function shouldRetry(error: ApiRequestError, method: string): boolean {
		if (!IDEMPOTENT_METHODS.has(method)) return false;
		if (error.kind === 'network' || error.kind === 'timeout') return true;

		return error.kind === 'server' && (error.status ?? 0) >= 500;
	}

	async function run<T>(
		operation: ApiOperation<T>,
		requestOptions?: ApiRequestOptions
	): Promise<T> {
		const query = sanitizeQuery(operation.query);

		for (let attempt = 0; ; attempt += 1) {
			const startedAt = Date.now();
			const controller = new AbortController();
			const externalSignal = requestOptions?.signal;
			const onExternalAbort = () => controller.abort();
			let timedOut = false;

			if (externalSignal?.aborted) controller.abort();
			externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

			// Le timeout est piloté ici, pas seulement par Axios : selon l'adaptateur
			// choisi par le runtime, `timeout` peut ne pas être appliqué (vécu sous Bun).
			const timer =
				timeoutMs > 0
					? setTimeout(() => {
							timedOut = true;
							controller.abort();
						}, timeoutMs)
					: undefined;

			try {
				const response = await operation.send(controller.signal);
				emit({
					method: operation.method,
					path: operation.path,
					query,
					status: response.status,
					durationMs: Date.now() - startedAt
				});
				return response.data;
			} catch (caught) {
				const error = timedOut
					? new ApiRequestError('timeout', operation.path)
					: normalizeApiError(caught, operation.path, externalSignal);
				emit({
					method: operation.method,
					path: operation.path,
					query,
					status: error.status ?? null,
					durationMs: Date.now() - startedAt
				});

				if (attempt < maxRetries && shouldRetry(error, operation.method)) {
					const delay = retryDelayMs * 2 ** attempt;
					if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
					continue;
				}

				throw error;
			} finally {
				clearTimeout(timer);
				externalSignal?.removeEventListener('abort', onExternalAbort);
			}
		}
	}

	const context: ApiContext = { api, run, setAccessToken };

	return {
		baseUrl: options.baseUrl,
		get accessToken() {
			return accessToken || undefined;
		},
		setAccessToken,

		getCurrentUser(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Users/Me',
					send: async (signal) => (await userApiSdk()).getUserApi(api).getCurrentUser({ signal })
				},
				requestOptions
			);
		},

		getPublicSystemInfo(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/System/Info/Public',
					send: async (signal) =>
						(await systemApiSdk()).getSystemApi(api).getPublicSystemInfo({ signal })
				},
				requestOptions
			);
		},

		logoutSession(requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/Sessions/Logout',
					send: async (signal) =>
						(await sessionApiSdk()).getSessionApi(api).reportSessionEnded({ signal })
				},
				requestOptions
			);
		},

		async authenticate(username, password, requestOptions) {
			const result = await run(
				{
					method: 'POST',
					path: '/Users/AuthenticateByName',
					send: async (signal) =>
						(await authenticationApiSdk())
							.getAuthenticationApi(api)
							.authenticateUserByName(
								{ authenticateUserByName: { Username: username, Pw: password } },
								{ signal }
							)
				},
				requestOptions
			);

			setAccessToken(result.AccessToken);
			return result;
		},

		...createQuickConnectDomain(context),
		...createUsersDomain(context),
		...createDevicesDomain(context),
		...createKeysDomain(context),
		...createPluginsDomain(context),
		...createLogsDomain(context),
		...createTasksDomain(context),
		...createLibrariesDomain(context),
		...createNetworkingDomain(context),
		...createSessionsDomain(context),
		...createSystemDomain(context),
		...createPlaybackDomain(context),
		...createLivestreamDomain(context),
		...createItemsDomain(context),
		...createMusicDomain(context),
		...createCollectionsDomain(context),
		...createPlaylistsDomain(context),
		...createShowsDomain(context),
		...createStartupDomain(context),
		...createLocalizationDomain(context),
		...createBrandingDomain(context)
	};
}

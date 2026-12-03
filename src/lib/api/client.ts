/**
 * Point d'entrée HTTP unique du client.
 *
 * Le SDK officiel reste la source des types et des URLs ; cette couche ajoute
 * seulement ce qu'il ne fournit pas : en-têtes X-Emby, timeout, annulation,
 * retry borné, erreurs discriminées et trace comparable par le harnais
 * dual-run. Aucun composant ne doit importer `@jellyfin/sdk` ni appeler
 * `fetch` directement (règle ESLint).
 */
import { Jellyfin, type ClientInfo, type DeviceInfo } from '@jellyfin/sdk';
import type { AxiosInstance, AxiosResponse } from 'axios';
import axios from 'axios';
import type {
	AuthenticationResult,
	BaseItemDto,
	BaseItemDtoQueryResult,
	BaseItemKind,
	ItemSortBy,
	PlaybackInfoResponse,
	PlaybackInfoDto,
	PublicSystemInfo,
	QueryFilters,
	QueryFiltersLegacy,
	QuickConnectResult,
	UserDto,
	UserItemDataDto
} from '@jellyfin/sdk/lib/generated-client/models';
import type {
	LibraryApiGetItemRequest,
	LibraryApiGetItemsRequest,
	LibraryApiGetLatestMediaRequest,
	LibraryApiGetLocalTrailersRequest,
	LibraryApiGetResumeItemsRequest,
	LibraryApiGetSimilarItemsRequest
} from '@jellyfin/sdk/lib/generated-client/api/library-api';
import type {
	FilterApiGetQueryFiltersLegacyRequest,
	FilterApiGetQueryFiltersRequest
} from '@jellyfin/sdk/lib/generated-client/api/filter-api';
import type { MediaInfoApiGetPlaybackInfoRequest } from '@jellyfin/sdk/lib/generated-client/api/media-info-api';
import type { PersonApiGetPersonsRequest } from '@jellyfin/sdk/lib/generated-client/api/person-api';
import type { PlaylistApiGetPlaylistItemsRequest } from '@jellyfin/sdk/lib/generated-client/api/playlist-api';
import type { GenreApiGetGenresRequest } from '@jellyfin/sdk/lib/generated-client/api/genre-api';
import type { InstantMixApiGetInstantMixFromItemRequest } from '@jellyfin/sdk/lib/generated-client/api/instant-mix-api';
import type {
	ShowApiGetEpisodesRequest,
	ShowApiGetNextUpRequest,
	ShowApiGetSeasonsRequest
} from '@jellyfin/sdk/lib/generated-client/api/show-api';
import type { StudioApiGetStudiosRequest } from '@jellyfin/sdk/lib/generated-client/api/studio-api';
import type { UserViewApiGetUserViewsRequest } from '@jellyfin/sdk/lib/generated-client/api/user-view-api';
import {
	getAuthenticationApi,
	getCollectionApi,
	getFilterApi,
	getGenreApi,
	getInstantMixApi,
	getLibraryApi,
	getMediaInfoApi,
	getPersonApi,
	getPlaylistApi,
	getShowApi,
	getStudioApi,
	getSystemApi,
	getUserApi,
	getUserViewApi,
	getSessionApi,
	getUserDataApi
} from '@jellyfin/sdk/lib/utils/api/index.js';
import { ApiRequestError, normalizeApiError } from './errors.js';
import { sanitizeQuery, type ApiTraceEntry, type ApiTraceSink } from './trace.js';

export type { ApiErrorKind, ApiRequestError } from './errors.js';
export { isApiError } from './errors.js';
export type { ApiTraceEntry, ApiTraceQueryValue, ApiTraceSink } from './trace.js';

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

export interface ApiRequestOptions {
	readonly signal?: AbortSignal;
}

export interface JellyfinApiClient {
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
	/**
	 * `POST /QuickConnect/Initiate` — ouvre une demande de connexion rapide.
	 * Rend le code à six chiffres (montré à l'utilisateur) et le secret qui
	 * identifie la demande pendant le polling.
	 */
	initiateQuickConnect(options?: ApiRequestOptions): Promise<QuickConnectResult>;
	/**
	 * `GET /QuickConnect/Connect?secret=…` — état d'une demande.
	 * Le secret est une clé sensible : la trace ne le contient jamais.
	 */
	getQuickConnectState(secret: string, options?: ApiRequestOptions): Promise<QuickConnectResult>;
	/**
	 * `POST /Users/AuthenticateWithQuickConnect` — échange le secret d'une
	 * demande approuvée contre une session. Le jeton est adopté par le client,
	 * comme `authenticate`.
	 */
	authenticateWithQuickConnect(
		secret: string,
		options?: ApiRequestOptions
	): Promise<AuthenticationResult>;
	getItems(
		params?: LibraryApiGetItemsRequest,
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
	/**
	 * `GET /Items` borné aux enfants directs d'un dossier (`parentId`,
	 * `recursive: false`).
	 *
	 * La référence navigue dans les dossiers avec `getItems` (`ParentId` +
	 * `Recursive: false`, `list.js`). L'endpoint `/Environment/DirectoryContents`
	 * n'est pas utilisé : il est réservé aux administrateurs et renvoie des
	 * chemins absolus serveur, que l'écran ne doit jamais exposer. Même pipeline
	 * que `getItems` (trace, timeout, abort, erreurs).
	 */
	getDirectoryContents(
		params: LibraryApiGetItemsRequest & { parentId: string },
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
	/**
	 * `GET /Items/Filters` — filtres legacy (genres, tags, classifications,
	 * années) de l'onglet, comme `useQueryFiltersLegacy` de la référence.
	 */
	getQueryFiltersLegacy(
		params?: FilterApiGetQueryFiltersLegacyRequest,
		options?: ApiRequestOptions
	): Promise<QueryFiltersLegacy>;
	/** `GET /Items/Filters2` — filtres modernes (langues audio/sous-titres). */
	getQueryFilters(
		params?: FilterApiGetQueryFiltersRequest,
		options?: ApiRequestOptions
	): Promise<QueryFilters>;
	/**
	 * `GET /Items` limité aux albums de musique.
	 * Même pipeline que `getItems` ; `includeItemTypes` et `recursive` par défaut.
	 */
	getAlbums(
		params?: LibraryApiGetItemsRequest,
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
	/** `GET /Items` limité aux morceaux (`Audio`), même pipeline que `getItems`. */
	getSongs(
		params?: LibraryApiGetItemsRequest,
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
	/**
	 * `GET /Items` limité aux collections (`BoxSet`), mêmes défauts que
	 * `populateCollections` de la référence : récursif, tri par nom, sans total.
	 */
	getCollections(
		params?: LibraryApiGetItemsRequest,
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
	/** `POST /Collections/{id}/Items?ids=…` — ajout d'items à une collection. */
	addToCollection(
		collectionId: string,
		ids: readonly string[],
		options?: ApiRequestOptions
	): Promise<void>;
	/** `DELETE /Collections/{id}/Items?ids=…` — retrait d'items d'une collection. */
	removeFromCollection(
		collectionId: string,
		ids: readonly string[],
		options?: ApiRequestOptions
	): Promise<void>;
	/** `GET /Items` limité aux playlists (`Playlist`), récursif, même pipeline. */
	getPlaylists(
		params?: LibraryApiGetItemsRequest,
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
	/** `GET /Playlists/{id}/Items` — éléments dans l'ordre exact de la playlist. */
	getPlaylistItems(
		playlistId: string,
		params?: Omit<PlaylistApiGetPlaylistItemsRequest, 'playlistId'>,
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
	/** `GET /Persons` — artistes, avec `personTypes` fourni par l'appelant. */
	getArtists(
		params?: PersonApiGetPersonsRequest,
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
	/** `GET /Genres` — genres musicaux (ou autres types inclus). */
	getGenres(
		params?: GenreApiGetGenresRequest,
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
	/** `GET /Items/{id}/InstantMix` — file instantanée autour d'un item. */
	getInstantMix(
		itemId: string,
		params?: Omit<InstantMixApiGetInstantMixFromItemRequest, 'itemId'>,
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
	getItem(
		itemId: string,
		params?: Omit<LibraryApiGetItemRequest, 'itemId'>,
		options?: ApiRequestOptions
	): Promise<BaseItemDto>;
	/**
	 * `GET /Items/{id}/Download` — fichier d'un livre (EPUB, PDF…).
	 * Même pipeline que les autres appels : timeout, abort, retry, erreurs et
	 * trace. Le corps binaire est rendu tel quel, sans passer par `fetch`.
	 */
	getBookFile(itemId: string, options?: ApiRequestOptions): Promise<ArrayBuffer>;
	getViews(
		params?: UserViewApiGetUserViewsRequest,
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
	/** `GET /Persons` — personnes et artistes (recherche). */
	getPersons(
		params?: PersonApiGetPersonsRequest,
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
	/** `GET /Studios` — studios (recherche). */
	getStudios(
		params?: StudioApiGetStudiosRequest,
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
	/** `GET /UserItems/Resume` — reprise de lecture (vidéo, audio, livres). */
	getResumeItems(
		params?: LibraryApiGetResumeItemsRequest,
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
	/** `GET /Shows/NextUp` — épisodes à suivre. */
	getNextUp(
		params?: ShowApiGetNextUpRequest,
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
	/** `GET /Items/Latest` — derniers ajouts d'une vue (tableau nu). */
	getLatestMedia(
		params?: LibraryApiGetLatestMediaRequest,
		options?: ApiRequestOptions
	): Promise<BaseItemDto[]>;
	getPlaybackInfo(
		itemId: string,
		params?: Omit<MediaInfoApiGetPlaybackInfoRequest, 'itemId'>,
		options?: ApiRequestOptions
	): Promise<PlaybackInfoResponse>;
	/**
	 * `POST /Items/{id}/PlaybackInfo` — négociation de lecture avec `DeviceProfile`
	 * dans le corps, comme `jellyfin-web@6d967b1` (`getPostedPlaybackInfo`).
	 */
	getPostedPlaybackInfo(
		itemId: string,
		playbackInfo: PlaybackInfoDto,
		options?: ApiRequestOptions
	): Promise<PlaybackInfoResponse>;
	/**
	 * `GET /Playback/BitrateTest?size=…` — octets de mesure du débit réseau,
	 * utilisés par la détection de bande passante de la référence.
	 */
	getBitrateTestBytes(size: number, options?: ApiRequestOptions): Promise<ArrayBuffer>;
	/** `GET /Items/{id}/Similar` — médias similaires (12 par défaut côté appelant). */
	getSimilarItems(
		itemId: string,
		params?: Omit<LibraryApiGetSimilarItemsRequest, 'itemId'>,
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
	/** `GET /Shows/{id}/Seasons` — saisons d'une série. */
	getSeasons(
		seriesId: string,
		params?: Omit<ShowApiGetSeasonsRequest, 'seriesId'>,
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
	/** `GET /Shows/{id}/Episodes` — épisodes d'une série ou d'une saison. */
	getEpisodes(
		seriesId: string,
		params?: Omit<ShowApiGetEpisodesRequest, 'seriesId'>,
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
	/** `GET /Items/{id}/LocalTrailers` — bandes-annonces locales (tableau nu). */
	getLocalTrailers(
		itemId: string,
		params?: Omit<LibraryApiGetLocalTrailersRequest, 'itemId'>,
		options?: ApiRequestOptions
	): Promise<BaseItemDto[]>;
	/** `POST|DELETE /UserFavoriteItems/{id}` — favori de l'utilisateur courant. */
	setFavorite(
		itemId: string,
		userId: string,
		favorite: boolean,
		options?: ApiRequestOptions
	): Promise<UserItemDataDto>;
	/** `POST|DELETE /UserPlayedItems/{id}` — vu/non vu, avec date au marquage. */
	setPlayed(
		itemId: string,
		userId: string,
		played: boolean,
		datePlayed?: string,
		options?: ApiRequestOptions
	): Promise<UserItemDataDto>;
}

interface Operation<T> {
	readonly method: 'GET' | 'POST' | 'DELETE';
	readonly path: string;
	readonly query?: object;
	readonly send: (signal?: AbortSignal) => Promise<AxiosResponse<T>>;
}

function encodeSegment(value: string): string {
	return encodeURIComponent(value);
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
	const jellyfin = new Jellyfin({ clientInfo, deviceInfo });
	let accessToken = options.accessToken ?? '';

	function updateTokenHeader(): void {
		const headers = http.defaults.headers.common as Record<string, string | undefined>;
		if (accessToken) headers['X-Emby-Token'] = accessToken;
		else delete headers['X-Emby-Token'];
	}

	updateTokenHeader();

	const api = jellyfin.createApi(options.baseUrl, accessToken, http);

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

	async function run<T>(operation: Operation<T>, requestOptions?: ApiRequestOptions): Promise<T> {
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
					send: (signal) => getUserApi(api).getCurrentUser({ signal })
				},
				requestOptions
			);
		},

		getPublicSystemInfo(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/System/Info/Public',
					send: (signal) => getSystemApi(api).getPublicSystemInfo({ signal })
				},
				requestOptions
			);
		},

		logoutSession(requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/Sessions/Logout',
					send: (signal) => getSessionApi(api).reportSessionEnded({ signal })
				},
				requestOptions
			);
		},

		async authenticate(username, password, requestOptions) {
			const result = await run(
				{
					method: 'POST',
					path: '/Users/AuthenticateByName',
					send: (signal) =>
						getAuthenticationApi(api).authenticateUserByName(
							{ authenticateUserByName: { Username: username, Pw: password } },
							{ signal }
						)
				},
				requestOptions
			);

			setAccessToken(result.AccessToken);
			return result;
		},

		initiateQuickConnect(requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/QuickConnect/Initiate',
					send: (signal) => getAuthenticationApi(api).initiateQuickConnect({ signal })
				},
				requestOptions
			);
		},

		getQuickConnectState(secret, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/QuickConnect/Connect',
					query: { secret },
					send: (signal) => getAuthenticationApi(api).getQuickConnectState({ secret }, { signal })
				},
				requestOptions
			);
		},

		async authenticateWithQuickConnect(secret, requestOptions) {
			const result = await run(
				{
					method: 'POST',
					path: '/Users/AuthenticateWithQuickConnect',
					// `Secret` est filtré de la trace par `sanitizeQuery`.
					query: { Secret: secret },
					send: (signal) =>
						getAuthenticationApi(api).authenticateWithQuickConnect(
							{ quickConnectDto: { Secret: secret } },
							{ signal }
						)
				},
				requestOptions
			);

			setAccessToken(result.AccessToken);
			return result;
		},

		getItems(params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Items',
					query: params,
					send: (signal) => getLibraryApi(api).getItems(params, { signal })
				},
				requestOptions
			);
		},

		getDirectoryContents(params, requestOptions) {
			const request: LibraryApiGetItemsRequest = { ...params, recursive: false };

			return run(
				{
					method: 'GET',
					path: '/Items',
					query: request,
					send: (signal) => getLibraryApi(api).getItems(request, { signal })
				},
				requestOptions
			);
		},

		getQueryFiltersLegacy(params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Items/Filters',
					query: params,
					send: (signal) => getFilterApi(api).getQueryFiltersLegacy(params, { signal })
				},
				requestOptions
			);
		},

		getQueryFilters(params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Items/Filters2',
					query: params,
					send: (signal) => getFilterApi(api).getQueryFilters(params, { signal })
				},
				requestOptions
			);
		},

		getAlbums(params = {}, requestOptions) {
			const request: LibraryApiGetItemsRequest = {
				includeItemTypes: ['MusicAlbum'] as BaseItemKind[],
				recursive: true,
				...params
			};

			return run(
				{
					method: 'GET',
					path: '/Items',
					query: request,
					send: (signal) => getLibraryApi(api).getItems(request, { signal })
				},
				requestOptions
			);
		},

		getSongs(params = {}, requestOptions) {
			const request: LibraryApiGetItemsRequest = {
				includeItemTypes: ['Audio'] as BaseItemKind[],
				recursive: true,
				...params
			};

			return run(
				{
					method: 'GET',
					path: '/Items',
					query: request,
					send: (signal) => getLibraryApi(api).getItems(request, { signal })
				},
				requestOptions
			);
		},

		getCollections(params = {}, requestOptions) {
			const request: LibraryApiGetItemsRequest = {
				enableTotalRecordCount: false,
				includeItemTypes: ['BoxSet'] as BaseItemKind[],
				recursive: true,
				sortBy: ['SortName'] as ItemSortBy[],
				...params
			};

			return run(
				{
					method: 'GET',
					path: '/Items',
					query: request,
					send: (signal) => getLibraryApi(api).getItems(request, { signal })
				},
				requestOptions
			);
		},

		getPlaylists(params = {}, requestOptions) {
			const request: LibraryApiGetItemsRequest = {
				includeItemTypes: ['Playlist'] as BaseItemKind[],
				recursive: true,
				...params
			};

			return run(
				{
					method: 'GET',
					path: '/Items',
					query: request,
					send: (signal) => getLibraryApi(api).getItems(request, { signal })
				},
				requestOptions
			);
		},

		addToCollection(collectionId, ids, requestOptions) {
			const query = { ids: [...ids] };

			return run(
				{
					method: 'POST',
					path: `/Collections/${encodeSegment(collectionId)}/Items`,
					query,
					send: (signal) =>
						getCollectionApi(api).addToCollection({ collectionId, ids: [...ids] }, { signal })
				},
				requestOptions
			);
		},

		removeFromCollection(collectionId, ids, requestOptions) {
			const query = { ids: [...ids] };

			return run(
				{
					method: 'DELETE',
					path: `/Collections/${encodeSegment(collectionId)}/Items`,
					query,
					send: (signal) =>
						getCollectionApi(api).removeFromCollection({ collectionId, ids: [...ids] }, { signal })
				},
				requestOptions
			);
		},

		getPlaylistItems(playlistId, params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: `/Playlists/${encodeSegment(playlistId)}/Items`,
					query: params,
					send: (signal) =>
						getPlaylistApi(api).getPlaylistItems({ playlistId, ...params }, { signal })
				},
				requestOptions
			);
		},

		getArtists(params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Persons',
					query: params,
					send: (signal) => getPersonApi(api).getPersons(params, { signal })
				},
				requestOptions
			);
		},

		getGenres(params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Genres',
					query: params,
					send: (signal) => getGenreApi(api).getGenres(params, { signal })
				},
				requestOptions
			);
		},

		getInstantMix(itemId, params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: `/Items/${encodeSegment(itemId)}/InstantMix`,
					query: params,
					send: (signal) =>
						getInstantMixApi(api).getInstantMixFromItem({ itemId, ...params }, { signal })
				},
				requestOptions
			);
		},

		getItem(itemId, params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: `/Items/${encodeSegment(itemId)}`,
					query: params,
					send: (signal) => getLibraryApi(api).getItem({ itemId, ...params }, { signal })
				},
				requestOptions
			);
		},

		getBookFile(itemId, requestOptions) {
			return run(
				{
					method: 'GET',
					path: `/Items/${encodeSegment(itemId)}/Download`,
					// Le SDK type ce endpoint en `File` ; en `arraybuffer`, Axios rend
					// directement les octets du livre, sans décodage JSON.
					send: (signal) =>
						getLibraryApi(api).getDownload(
							{ itemId },
							{ signal, responseType: 'arraybuffer' }
						) as unknown as Promise<AxiosResponse<ArrayBuffer>>
				},
				requestOptions
			);
		},

		getViews(params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/UserViews',
					query: params,
					send: (signal) => getUserViewApi(api).getUserViews(params, { signal })
				},
				requestOptions
			);
		},

		getPersons(params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Persons',
					query: params,
					send: (signal) => getPersonApi(api).getPersons(params, { signal })
				},
				requestOptions
			);
		},

		getStudios(params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Studios',
					query: params,
					send: (signal) => getStudioApi(api).getStudios(params, { signal })
				},
				requestOptions
			);
		},

		getResumeItems(params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/UserItems/Resume',
					query: params,
					send: (signal) => getLibraryApi(api).getResumeItems(params, { signal })
				},
				requestOptions
			);
		},

		getNextUp(params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Shows/NextUp',
					query: params,
					send: (signal) => getShowApi(api).getNextUp(params, { signal })
				},
				requestOptions
			);
		},

		getLatestMedia(params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Items/Latest',
					query: params,
					send: (signal) => getLibraryApi(api).getLatestMedia(params, { signal })
				},
				requestOptions
			);
		},

		getPlaybackInfo(itemId, params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: `/Items/${encodeSegment(itemId)}/PlaybackInfo`,
					query: params,
					send: (signal) => getMediaInfoApi(api).getPlaybackInfo({ itemId, ...params }, { signal })
				},
				requestOptions
			);
		},

		getPostedPlaybackInfo(itemId, playbackInfo, requestOptions) {
			return run(
				{
					method: 'POST',
					path: `/Items/${encodeSegment(itemId)}/PlaybackInfo`,
					query: playbackInfo,
					send: (signal) =>
						getMediaInfoApi(api).getPostedPlaybackInfo(
							{ itemId, playbackInfoDto: playbackInfo },
							{ signal }
						)
				},
				requestOptions
			);
		},

		getBitrateTestBytes(size, requestOptions) {
			return run<ArrayBuffer>(
				{
					method: 'GET',
					path: '/Playback/BitrateTest',
					query: { size },
					send: (signal) =>
						getMediaInfoApi(api).getBitrateTestBytes(
							{ size },
							{
								signal,
								responseType: 'arraybuffer'
							}
						) as unknown as Promise<AxiosResponse<ArrayBuffer>>
				},
				requestOptions
			);
		},

		getSimilarItems(itemId, params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: `/Items/${encodeSegment(itemId)}/Similar`,
					query: params,
					send: (signal) => getLibraryApi(api).getSimilarItems({ itemId, ...params }, { signal })
				},
				requestOptions
			);
		},

		getSeasons(seriesId, params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: `/Shows/${encodeSegment(seriesId)}/Seasons`,
					query: params,
					send: (signal) => getShowApi(api).getSeasons({ seriesId, ...params }, { signal })
				},
				requestOptions
			);
		},

		getEpisodes(seriesId, params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: `/Shows/${encodeSegment(seriesId)}/Episodes`,
					query: params,
					send: (signal) => getShowApi(api).getEpisodes({ seriesId, ...params }, { signal })
				},
				requestOptions
			);
		},

		getLocalTrailers(itemId, params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: `/Items/${encodeSegment(itemId)}/LocalTrailers`,
					query: params,
					send: (signal) => getLibraryApi(api).getLocalTrailers({ itemId, ...params }, { signal })
				},
				requestOptions
			);
		},

		setFavorite(itemId, userId, favorite, requestOptions) {
			return run(
				{
					method: favorite ? 'POST' : 'DELETE',
					path: `/UserFavoriteItems/${encodeSegment(itemId)}`,
					query: { userId },
					send: (signal) =>
						favorite
							? getUserDataApi(api).markFavoriteItem({ itemId, userId }, { signal })
							: getUserDataApi(api).unmarkFavoriteItem({ itemId, userId }, { signal })
				},
				requestOptions
			);
		},

		setPlayed(itemId, userId, played, datePlayed, requestOptions) {
			const query = played && datePlayed ? { userId, datePlayed } : { userId };

			return run(
				{
					method: played ? 'POST' : 'DELETE',
					path: `/UserPlayedItems/${encodeSegment(itemId)}`,
					query,
					send: (signal) =>
						played
							? getUserDataApi(api).markPlayedItem({ itemId, userId, datePlayed }, { signal })
							: getUserDataApi(api).markUnplayedItem({ itemId, userId }, { signal })
				},
				requestOptions
			);
		}
	};
}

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
	ActivityLogEntryQueryResult,
	AddVirtualFolderDto,
	AuthenticationInfoQueryResult,
	AuthenticationResult,
	BaseItemDto,
	BaseItemDtoQueryResult,
	BaseItemKind,
	CollectionTypeOptions,
	ConfigurationPageInfo,
	CountryInfo,
	CultureDto,
	DeviceInfoDtoQueryResult,
	DeviceOptionsDto,
	GroupInfoDto,
	GroupUpdate,
	GuideInfo,
	ItemSortBy,
	LocalizationOption,
	LogFile,
	NameIdPair,
	NetworkConfiguration,
	PackageInfo,
	ParentalRating,
	PlaybackInfoResponse,
	PlaybackInfoDto,
	PlaybackProgressInfo,
	PlaybackStartInfo,
	PlaybackStopInfo,
	PluginInfo,
	PublicSystemInfo,
	QueryFilters,
	QueryFiltersLegacy,
	ReadyRequestDto,
	RepositoryInfo,
	SendCommand,
	ServerConfiguration,
	StartupConfigurationDto,
	StartupUserDto,
	TaskInfo,
	TaskTriggerInfo,
	UpdateUserPassword,
	UserDto,
	UserPolicy,
	UserItemDataDto,
	UtcTimeResponse,
	VirtualFolderInfo
} from '@jellyfin/sdk/lib/generated-client/models';
import type {
	LibraryApiGetItemRequest,
	LibraryApiGetItemsRequest,
	LibraryApiGetLatestMediaRequest,
	LibraryApiGetLocalTrailersRequest,
	LibraryApiGetMediaFoldersRequest,
	LibraryApiGetResumeItemsRequest,
	LibraryApiGetSimilarItemsRequest
} from '@jellyfin/sdk/lib/generated-client/api/library-api';
import type { ChannelApiGetChannelsRequest } from '@jellyfin/sdk/lib/generated-client/api/channel-api';
import type {
	FilterApiGetQueryFiltersLegacyRequest,
	FilterApiGetQueryFiltersRequest
} from '@jellyfin/sdk/lib/generated-client/api/filter-api';
import type { MediaInfoApiGetPlaybackInfoRequest } from '@jellyfin/sdk/lib/generated-client/api/media-info-api';
import type { PersonApiGetPersonsRequest } from '@jellyfin/sdk/lib/generated-client/api/person-api';
import type { SystemApiGetLogEntriesRequest } from '@jellyfin/sdk/lib/generated-client/api/system-api';
import type { DeviceApiGetDevicesRequest } from '@jellyfin/sdk/lib/generated-client/api/device-api';
import type { PlaylistApiGetPlaylistItemsRequest } from '@jellyfin/sdk/lib/generated-client/api/playlist-api';
import type { GenreApiGetGenresRequest } from '@jellyfin/sdk/lib/generated-client/api/genre-api';
import type { InstantMixApiGetInstantMixFromItemRequest } from '@jellyfin/sdk/lib/generated-client/api/instant-mix-api';
import type {
	LiveTvApiGetLiveTvChannelsRequest,
	LiveTvApiGetLiveTvProgramsRequest
} from '@jellyfin/sdk/lib/generated-client/api/live-tv-api';
import type {
	ShowApiGetEpisodesRequest,
	ShowApiGetNextUpRequest,
	ShowApiGetSeasonsRequest
} from '@jellyfin/sdk/lib/generated-client/api/show-api';
import type { StudioApiGetStudiosRequest } from '@jellyfin/sdk/lib/generated-client/api/studio-api';
import type {
	PluginApiGetConfigurationPagesRequest,
	PluginApiGetPackageInfoRequest,
	PluginApiInstallPackageRequest
} from '@jellyfin/sdk/lib/generated-client/api/plugin-api';
import type { UserViewApiGetUserViewsRequest } from '@jellyfin/sdk/lib/generated-client/api/user-view-api';
import {
	getAuthenticationApi,
	getChannelApi,
	getCollectionApi,
	getDeviceApi,
	getFilterApi,
	getGenreApi,
	getImageApi,
	getInstantMixApi,
	getLibraryApi,
	getLiveTvApi,
	getMediaInfoApi,
	getPersonApi,
	getPlaylistApi,
	getShowApi,
	getStudioApi,
	getSystemApi,
	getUserApi,
	getUserViewApi,
	getSessionApi,
	getUserDataApi,
	getStartupApi,
	getLocalizationApi,
	getLibraryStructureApi,
	getScheduledTaskApi,
	getPluginApi,
	getSyncPlayApi
} from '@jellyfin/sdk/lib/utils/api/index.js';
import { OutboundWebSocketMessageType } from '@jellyfin/sdk/lib/websocket/index.js';
import { MetadataRefreshMode } from '@jellyfin/sdk/lib/generated-client/models';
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

/**
 * Messages SyncPlay poussés par le serveur (WebSocket `/socket`).
 * Les noms viennent du SDK : `SyncPlayCommand` et `SyncPlayGroupUpdate`
 * (`src/scripts/serverNotifications.js:198-203` de la référence).
 */
export interface SyncPlaySocketHandlers {
	readonly onCommand?: (command: SendCommand) => void;
	readonly onGroupUpdate?: (update: GroupUpdate) => void;
}

/**
 * `PlaybackProgressInfo` du SDK 1.0.2 ne déclare pas `EventName`, alors que le
 * serveur l'accepte (`pause`, `unpause`, `seek`, `timeupdate`). Additif local.
 */
export interface PlaybackProgressReport extends PlaybackProgressInfo {
	readonly EventName?: string;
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
	 * `GET /Devices` — appareils connus du serveur (#64), comme
	 * `useDevices` de la référence. `userId` filtre sur le dernier utilisateur.
	 */
	getDevices(
		params?: DeviceApiGetDevicesRequest,
		options?: ApiRequestOptions
	): Promise<DeviceInfoDtoQueryResult>;
	/**
	 * `POST /Devices/Options?id=…` — enregistre le nom personnalisé d'un
	 * appareil (`updateDeviceOptions` de la référence).
	 */
	updateDevice(
		id: string,
		deviceOptions: DeviceOptionsDto,
		options?: ApiRequestOptions
	): Promise<void>;
	/**
	 * `DELETE /Devices?id=…` — supprime un ou plusieurs appareils
	 * (`deleteDevice` de la référence) ; les sessions associées sont fermées.
	 */
	deleteDevice(ids: readonly string[], options?: ApiRequestOptions): Promise<void>;
	authenticate(
		username: string,
		password: string,
		options?: ApiRequestOptions
	): Promise<AuthenticationResult>;
	/**
	 * `POST /QuickConnect/Authorize?code=…&userId=…` — approuve une demande
	 * initiée par un autre appareil (TV, application). `userId` désigne le
	 * compte sous lequel cet appareil sera connecté ; absent, le serveur prend
	 * l'utilisateur du jeton.
	 */
	authorizeQuickConnect(
		code: string,
		userId?: string,
		options?: ApiRequestOptions
	): Promise<boolean>;
	/**
	 * `GET /Users` — comptes du serveur (administrateur uniquement). Sert au
	 * sélecteur d'utilisateur de l'autorisation QuickConnect.
	 */
	getUsers(options?: ApiRequestOptions): Promise<UserDto[]>;
	/** `GET /Users/{id}` — un compte, politique et configuration incluses. */
	getUser(userId: string, options?: ApiRequestOptions): Promise<UserDto>;
	/**
	 * `POST /Users/New` — crée un compte par nom (#56). Le serveur applique sa
	 * politique par défaut ; l'écran d'ajout envoie ensuite une politique.
	 */
	createUser(
		request: CreateUserRequest,
		options?: ApiRequestOptions
	): Promise<UserDto>;
	/** `DELETE /Users/{id}` — supprime un compte (le serveur refuse le dernier admin). */
	deleteUser(userId: string, options?: ApiRequestOptions): Promise<void>;
	/** `POST /Users/{id}` — renomme/met à jour le `UserDto` complet. */
	updateUser(userId: string, userDto: UserDto, options?: ApiRequestOptions): Promise<void>;
	/** `POST /Users/{id}/Policy` — remplace la politique d'accès du compte. */
	updateUserPolicy(
		userId: string,
		userPolicy: UserPolicy,
		options?: ApiRequestOptions
	): Promise<void>;
	/**
	 * `POST /Users/{id}/Password` — change (`CurrentPw`/`NewPw`) ou réinitialise
	 * (`ResetPassword: true`) le mot de passe, même corps que `UserPasswordForm`.
	 */
	updateUserPassword(
		userId: string,
		password: UpdateUserPassword,
		options?: ApiRequestOptions
	): Promise<void>;
	/** `GET /Library/MediaFolders` — médiathèques proposées dans les accès. */
	getMediaFolders(
		params?: LibraryApiGetMediaFoldersRequest,
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
	/** `GET /Channels` — chaînes proposées dans les accès. */
	getChannels(
		params?: ChannelApiGetChannelsRequest,
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
	/** `GET /Auth/Providers` — fournisseurs d'authentification installés. */
	getAuthProviders(options?: ApiRequestOptions): Promise<NameIdPair[]>;
	/** `GET /Auth/PasswordResetProviders` — fournisseurs de réinitialisation. */
	getPasswordResetProviders(options?: ApiRequestOptions): Promise<NameIdPair[]>;
	/**
	 * `GET /Auth/Keys` — clés API du serveur (#65). La liste porte le jeton de
	 * chaque clé : l'écran s'en sert pour révoquer et n'affiche le secret qu'une
	 * fois, juste après la création.
	 */
	getKeys(options?: ApiRequestOptions): Promise<AuthenticationInfoQueryResult>;
	/**
	 * `POST /Auth/Keys?app=…` — crée une clé (`204`, aucun corps). Le serveur ne
	 * renvoie pas le secret ici : il faut relire la liste et diffuser la clé
	 * nouvellement apparue, une seule fois.
	 */
	createKey(app: string, options?: ApiRequestOptions): Promise<void>;
	/**
	 * `DELETE /Auth/Keys/{key}` — révoque la clé. Le jeton fait partie du chemin :
	 * la trace et les erreurs le remplacent par `{key}` pour ne jamais le
	 * divulguer.
	 */
	revokeKey(key: string, options?: ApiRequestOptions): Promise<void>;
	/**
	 * URL de l'image primaire d'un compte, construite par le SDK (`ImageUrlsApi`)
	 * pour que l'écran n'ait jamais à assembler un chemin. Même comportement que
	 * `getUserImageUrl` de la référence : `undefined` sans identifiant.
	 */
	getUserImageUrl(user: UserDto, params?: { readonly width?: number }): string | undefined;
	/**
	 * `GET /ScheduledTasks?isHidden=false` — tâches planifiées visibles du serveur.
	 * Même filtre que la liste de la référence (`useLiveTasks({ isHidden: false })`).
	 */
	getScheduledTasks(options?: ApiRequestOptions): Promise<TaskInfo[]>;
	/** `GET /ScheduledTasks/{id}` — détail d'une tâche planifiée. */
	getScheduledTask(taskId: string, options?: ApiRequestOptions): Promise<TaskInfo>;
	/** `POST /ScheduledTasks/Running/{id}` — démarre la tâche. */
	startScheduledTask(taskId: string, options?: ApiRequestOptions): Promise<void>;
	/** `DELETE /ScheduledTasks/Running/{id}` — arrête la tâche. */
	stopScheduledTask(taskId: string, options?: ApiRequestOptions): Promise<void>;
	/**
	 * `POST /ScheduledTasks/{id}/Triggers` — remplace la liste complète des
	 * déclencheurs. Le serveur reçoit le tableau nu, pas une enveloppe.
	 */
	updateScheduledTaskTriggers(
		taskId: string,
		triggers: readonly TaskTriggerInfo[],
		options?: ApiRequestOptions
	): Promise<void>;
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
	/**
	 * `POST /Sessions/Playing` — démarrage de lecture (#36).
	 * La position et les métadonnées voyagent dans le corps, jamais dans la
	 * query : la trace ne peut donc pas les exposer.
	 */
	reportPlaybackStart(info: PlaybackStartInfo, options?: ApiRequestOptions): Promise<void>;
	/** `POST /Sessions/Playing/Progress` — progression et changements d'état. */
	reportPlaybackProgress(
		info: PlaybackProgressReport,
		options?: ApiRequestOptions
	): Promise<void>;
	/**
	 * `POST /Sessions/Playing/Stopped` — arrêt avec `PositionTicks`.
	 * C'est le serveur qui en déduit la reprise et le statut « vu ».
	 */
	reportPlaybackStopped(info: PlaybackStopInfo, options?: ApiRequestOptions): Promise<void>;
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
	/** `GET /Localization/Options` — langues d'interface (valeur + libellé). */
	getLocalizationOptions(options?: ApiRequestOptions): Promise<LocalizationOption[]>;
	/** `GET /Localization/Cultures` — cultures pour la langue des métadonnées. */
	getCultures(options?: ApiRequestOptions): Promise<CultureDto[]>;
	/** `GET /Localization/Countries` — pays/régions des métadonnées. */
	getCountries(options?: ApiRequestOptions): Promise<CountryInfo[]>;
	/**
	 * `GET /Localization/ParentalRatings` — barème des notes du serveur.
	 * Sert au contrôle d'accès de lecture (#42) : `MaxParentalRating` est un
	 * score numérique, pas le libellé `OfficialRating`.
	 */
	getParentalRatings(options?: ApiRequestOptions): Promise<ParentalRating[]>;
	/**
	 * `GET /Items/{id}/Ancestors` — chaîne de parents jusqu'à la médiathèque.
	 * Permet de vérifier `EnabledFolders` sans supposer que `ParentId` est la vue.
	 */
	getItemAncestors(
		itemId: string,
		userId?: string,
		options?: ApiRequestOptions
	): Promise<BaseItemDto[]>;
	/** `GET /Library/VirtualFolders` — médiathèques configurées. */
	getVirtualFolders(options?: ApiRequestOptions): Promise<VirtualFolderInfo[]>;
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
	uninstallPlugin(
		pluginId: string,
		version: string,
		options?: ApiRequestOptions
	): Promise<void>;
	/** `POST /Plugins/{pluginId}/{version}/Enable` — réactive sans redémarrage. */
	enablePlugin(pluginId: string, version: string, options?: ApiRequestOptions): Promise<void>;
	/** `POST /Plugins/{pluginId}/{version}/Disable` — désactive sans redémarrage. */
	disablePlugin(pluginId: string, version: string, options?: ApiRequestOptions): Promise<void>;
	/**
	 * `POST /Library/VirtualFolders` — ajoute une médiathèque.
	 * Paramètres en query (`name`, `collectionType`, `paths`, `refreshLibrary`)
	 * et options dans le corps (`LibraryOptions`), comme le SDK officiel.
	 */
	addVirtualFolder(
		request: AddVirtualFolderRequest,
		options?: ApiRequestOptions
	): Promise<void>;
	/** `DELETE /Library/VirtualFolders` — retire une médiathèque (le contenu disque reste). */
	removeVirtualFolder(
		request: RemoveVirtualFolderRequest,
		options?: ApiRequestOptions
	): Promise<void>;
	/** `POST /Library/VirtualFolders/Name` — renomme une médiathèque. */
	renameVirtualFolder(
		request: RenameVirtualFolderRequest,
		options?: ApiRequestOptions
	): Promise<void>;
	/**
	 * `POST /Items/{itemId}/Refresh` — scanne une médiathèque.
	 * Modes `Default` comme la boîte de dialogue de la référence (`refreshdialog`).
	 */
	scanLibrary(itemId: string, options?: ApiRequestOptions): Promise<void>;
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
	/** `GET /GetUtcTime` — horloge serveur (ping d'offset SyncPlay). */
	getUtcTime(options?: ApiRequestOptions): Promise<UtcTimeResponse>;
	/** `GET /SyncPlay/List` — groupes disponibles. */
	getSyncPlayGroups(options?: ApiRequestOptions): Promise<GroupInfoDto[]>;
	/** `GET /SyncPlay/{id}` — état d'un groupe. */
	getSyncPlayGroup(groupId: string, options?: ApiRequestOptions): Promise<GroupInfoDto>;
	/** `POST /SyncPlay/New` — crée un groupe (`{ GroupName }`). */
	createSyncPlayGroup(groupName: string, options?: ApiRequestOptions): Promise<GroupInfoDto>;
	/** `POST /SyncPlay/Join` — rejoint un groupe (`{ GroupId }`). */
	joinSyncPlayGroup(groupId: string, options?: ApiRequestOptions): Promise<void>;
	/** `POST /SyncPlay/Leave` — quitte le groupe courant. */
	leaveSyncPlayGroup(options?: ApiRequestOptions): Promise<void>;
	/** `POST /SyncPlay/Ping` — rapporte le demi-RTT mesuré (`{ Ping }`). */
	syncPlayPing(ping: number, options?: ApiRequestOptions): Promise<void>;
	/** `POST /SyncPlay/Ready` — état du lecteur prêt à suivre le groupe. */
	syncPlayReady(status: ReadyRequestDto, options?: ApiRequestOptions): Promise<void>;
	/** `POST /SyncPlay/Pause` — demande la pause du groupe. */
	syncPlayPause(options?: ApiRequestOptions): Promise<void>;
	/** `POST /SyncPlay/Unpause` — demande la reprise du groupe. */
	syncPlayUnpause(options?: ApiRequestOptions): Promise<void>;
	/** `POST /SyncPlay/Seek` — demande un seek du groupe (`{ PositionTicks }`). */
	syncPlaySeek(positionTicks: number, options?: ApiRequestOptions): Promise<void>;
	/** `POST /SyncPlay/NextItem` — demande l'item suivant (`{ PlaylistItemId }`). */
	syncPlayNextItem(playlistItemId: string, options?: ApiRequestOptions): Promise<void>;
	/** `POST /SyncPlay/Stop` — demande l'arrêt du groupe. */
	syncPlayStop(options?: ApiRequestOptions): Promise<void>;
	/**
	 * Abonnement WebSocket aux commandes et mises à jour de groupe SyncPlay.
	 * Le SDK restaure l'abonnement après une reconnexion.
	 */
	subscribeSyncPlay(handlers: SyncPlaySocketHandlers): () => void;
}

interface Operation<T> {
	readonly method: 'GET' | 'POST' | 'DELETE';
	readonly path: string;
	readonly query?: object;
	readonly send: (signal?: AbortSignal) => Promise<AxiosResponse<T>>;
}

export interface CreateUserRequest {
	/** Nom du compte (`CreateUserByName.Name`). */
	readonly name: string;
	/** Mot de passe initial ; vide/absent laisse le compte sans mot de passe. */
	readonly password?: string;
}

export interface AddVirtualFolderRequest {
	readonly name: string;
	readonly collectionType?: CollectionTypeOptions;
	readonly paths: readonly string[];
	readonly refreshLibrary: boolean;
	readonly options: AddVirtualFolderDto['LibraryOptions'];
}

export interface RemoveVirtualFolderRequest {
	readonly name: string;
	readonly refreshLibrary: boolean;
}

export interface RenameVirtualFolderRequest {
	readonly name: string;
	readonly newName: string;
	readonly refreshLibrary: boolean;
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

		getLogEntries(params, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/System/ActivityLog/Entries',
					query: params,
					send: (signal) => getSystemApi(api).getLogEntries(params, { signal })
				},
				requestOptions
			);
		},

		getDevices(params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Devices',
					query: params,
					send: (signal) => getDeviceApi(api).getDevices(params, { signal })
				},
				requestOptions
			);
		},

		updateDevice(id, deviceOptions, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/Devices/Options',
					query: { id },
					send: (signal) =>
						getDeviceApi(api).updateDeviceOptions({ id, deviceOptionsDto: deviceOptions }, { signal })
				},
				requestOptions
			);
		},

		deleteDevice(ids, requestOptions) {
			const id = [...ids];

			return run(
				{
					method: 'DELETE',
					path: '/Devices',
					query: { id },
					send: (signal) => getDeviceApi(api).deleteDevice({ id }, { signal })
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

		authorizeQuickConnect(code, userId, requestOptions) {
			const query = userId ? { code, userId } : { code };

			return run(
				{
					method: 'POST',
					path: '/QuickConnect/Authorize',
					query,
					send: (signal) =>
						getAuthenticationApi(api).authorizeQuickConnect({ code, userId }, { signal })
				},
				requestOptions
			);
		},

		getUsers(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Users',
					send: (signal) => getUserApi(api).getUsers({}, { signal })
				},
				requestOptions
			);
		},

		getUser(userId, requestOptions) {
			return run(
				{
					method: 'GET',
					path: `/Users/${encodeSegment(userId)}`,
					send: (signal) => getUserApi(api).getUserById({ userId }, { signal })
				},
				requestOptions
			);
		},

		createUser(request, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/Users/New',
					send: (signal) =>
						getUserApi(api).createUserByName(
							{
								createUserByName: {
									Name: request.name,
									Password: request.password || null
								}
							},
							{ signal }
						)
				},
				requestOptions
			);
		},

		deleteUser(userId, requestOptions) {
			return run(
				{
					method: 'DELETE',
					path: `/Users/${encodeSegment(userId)}`,
					send: (signal) => getUserApi(api).deleteUser({ userId }, { signal })
				},
				requestOptions
			);
		},

		updateUser(userId, userDto, requestOptions) {
			const query = { userId };

			return run(
				{
					method: 'POST',
					// Le SDK 1.0.2 envoie `POST /Users?userId=…` (paramètre de query,
					// comme la référence) et non `POST /Users/{id}`.
					path: '/Users',
					query,
					send: (signal) => getUserApi(api).updateUser({ userId, userDto }, { signal })
				},
				requestOptions
			);
		},

		updateUserPolicy(userId, userPolicy, requestOptions) {
			return run(
				{
					method: 'POST',
					path: `/Users/${encodeSegment(userId)}/Policy`,
					send: (signal) =>
						getUserApi(api).updateUserPolicy({ userId, userPolicy }, { signal })
				},
				requestOptions
			);
		},

		updateUserPassword(userId, password, requestOptions) {
			const query = { userId };

			return run(
				{
					method: 'POST',
					// Idem : `POST /Users/Password?userId=…` dans le SDK 1.0.2.
					path: '/Users/Password',
					query,
					send: (signal) =>
						getUserApi(api).updateUserPassword(
							{ userId, updateUserPassword: password },
							{ signal }
						)
				},
				requestOptions
			);
		},

		getMediaFolders(params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Library/MediaFolders',
					query: params,
					send: (signal) => getLibraryApi(api).getMediaFolders(params, { signal })
				},
				requestOptions
			);
		},

		getChannels(params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Channels',
					query: params,
					send: (signal) => getChannelApi(api).getChannels(params, { signal })
				},
				requestOptions
			);
		},

		getAuthProviders(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Auth/Providers',
					send: (signal) => getAuthenticationApi(api).getAuthProviders({ signal })
				},
				requestOptions
			);
		},

		getPasswordResetProviders(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Auth/PasswordResetProviders',
					send: (signal) => getAuthenticationApi(api).getPasswordResetProviders({ signal })
				},
				requestOptions
			);
		},

		getKeys(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Auth/Keys',
					send: (signal) => getAuthenticationApi(api).getKeys({ signal })
				},
				requestOptions
			);
		},

		createKey(app, requestOptions) {
			const query = { app };

			return run(
				{
					method: 'POST',
					path: '/Auth/Keys',
					query,
					send: (signal) => getAuthenticationApi(api).createKey({ app }, { signal })
				},
				requestOptions
			);
		},

		revokeKey(key, requestOptions) {
			return run(
				{
					method: 'DELETE',
					// Chemin redigé : le vrai jeton reste dans la requête SDK, mais
					// jamais dans la trace ni dans un message d'erreur.
					path: '/Auth/Keys/{key}',
					send: (signal) => getAuthenticationApi(api).revokeKey({ key }, { signal })
				},
				requestOptions
			);
		},

		getUserImageUrl(user, params = {}) {
			return getImageApi(api).getUserImageUrl(user, params);
		},

		getScheduledTasks(requestOptions) {
			const params = { isHidden: false };

			return run(
				{
					method: 'GET',
					path: '/ScheduledTasks',
					query: params,
					send: (signal) => getScheduledTaskApi(api).getTasks(params, { signal })
				},
				requestOptions
			);
		},

		getScheduledTask(taskId, requestOptions) {
			return run(
				{
					method: 'GET',
					path: `/ScheduledTasks/${encodeSegment(taskId)}`,
					send: (signal) => getScheduledTaskApi(api).getTask({ taskId }, { signal })
				},
				requestOptions
			);
		},

		startScheduledTask(taskId, requestOptions) {
			return run(
				{
					method: 'POST',
					path: `/ScheduledTasks/Running/${encodeSegment(taskId)}`,
					send: (signal) => getScheduledTaskApi(api).startTask({ taskId }, { signal })
				},
				requestOptions
			);
		},

		stopScheduledTask(taskId, requestOptions) {
			return run(
				{
					method: 'DELETE',
					path: `/ScheduledTasks/Running/${encodeSegment(taskId)}`,
					send: (signal) => getScheduledTaskApi(api).stopTask({ taskId }, { signal })
				},
				requestOptions
			);
		},

		updateScheduledTaskTriggers(taskId, triggers, requestOptions) {
			const taskTriggerInfo = [...triggers];

			return run(
				{
					method: 'POST',
					path: `/ScheduledTasks/${encodeSegment(taskId)}/Triggers`,
					send: (signal) =>
						getScheduledTaskApi(api).updateTask({ taskId, taskTriggerInfo }, { signal })
				},
				requestOptions
			);
		},

		getServerLogs(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/System/Logs',
					send: (signal) => getSystemApi(api).getServerLogs({ signal })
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
					send: (signal) =>
						getSystemApi(api).getLogFile(
							{ name },
							{ signal, responseType: 'text' }
						) as unknown as Promise<AxiosResponse<string>>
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
					send: (signal) =>
						getSystemApi(api).getLogFile(
							{ name },
							{ signal, responseType: 'arraybuffer' }
						) as unknown as Promise<AxiosResponse<ArrayBuffer>>
				},
				requestOptions
			);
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
			},

			reportPlaybackStart(info, requestOptions) {
				return run(
					{
						method: 'POST',
						path: '/Sessions/Playing',
						send: (signal) =>
							getSessionApi(api).reportPlaybackStart({ playbackStartInfo: info }, { signal })
					},
					requestOptions
				);
			},

			reportPlaybackProgress(info, requestOptions) {
				return run(
					{
						method: 'POST',
						path: '/Sessions/Playing/Progress',
						send: (signal) =>
							getSessionApi(api).reportPlaybackProgress(
								{ playbackProgressInfo: info },
								{ signal }
							)
					},
					requestOptions
				);
			},

			reportPlaybackStopped(info, requestOptions) {
				return run(
					{
						method: 'POST',
						path: '/Sessions/Playing/Stopped',
						send: (signal) =>
							getSessionApi(api).reportPlaybackStopped({ playbackStopInfo: info }, { signal })
					},
					requestOptions
				);
			},

			getStartupConfiguration(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Startup/Configuration',
					send: (signal) => getStartupApi(api).getStartupConfiguration({ signal })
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
					send: (signal) =>
						getStartupApi(api).updateInitialConfiguration(
							{ startupConfigurationDto: configuration },
							{ signal }
						)
				},
				requestOptions
			);
		},

		getStartupUser(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Startup/User',
					send: (signal) => getStartupApi(api).getFirstUser({ signal })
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
					send: (signal) =>
						getStartupApi(api).updateStartupUser({ startupUserDto: user }, { signal })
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
					send: (signal) =>
						getStartupApi(api).setRemoteAccess(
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
					send: (signal) => getStartupApi(api).completeWizard({ signal })
				},
				requestOptions
			);
		},

		getLocalizationOptions(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Localization/Options',
					send: (signal) => getLocalizationApi(api).getLocalizationOptions({ signal })
				},
				requestOptions
			);
		},

		getCultures(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Localization/Cultures',
					send: (signal) => getLocalizationApi(api).getCultures({ signal })
				},
				requestOptions
			);
		},

		getCountries(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Localization/Countries',
					send: (signal) => getLocalizationApi(api).getCountries({ signal })
				},
				requestOptions
			);
		},

		getParentalRatings(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Localization/ParentalRatings',
					send: (signal) => getLocalizationApi(api).getParentalRatings({ signal })
				},
				requestOptions
			);
		},

		getItemAncestors(itemId, userId, requestOptions) {
			return run(
				{
					method: 'GET',
					path: `/Items/${encodeSegment(itemId)}/Ancestors`,
					query: userId ? { userId } : undefined,
					send: (signal) => getLibraryApi(api).getAncestors({ itemId, userId }, { signal })
				},
				requestOptions
			);
		},

		getVirtualFolders(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Library/VirtualFolders',
					send: (signal) => getLibraryStructureApi(api).getVirtualFolders({ signal })
				},
				requestOptions
			);
		},

		getPlugins(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Plugins',
					send: (signal) => getPluginApi(api).getPlugins({ signal })
				},
				requestOptions
			);
		},

		getPackages(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Packages',
					send: (signal) => getPluginApi(api).getPackages({ signal })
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
					send: (signal) => getPluginApi(api).getPackageInfo(params, { signal })
				},
				requestOptions
			);
		},

		getRepositories(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Repositories',
					send: (signal) => getPluginApi(api).getRepositories({ signal })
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
					send: (signal) =>
						getPluginApi(api).setRepositories({ repositoryInfo: body }, { signal })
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
					send: (signal) => getPluginApi(api).getConfigurationPages(params, { signal })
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
					send: (signal) => getPluginApi(api).installPackage(request, { signal })
				},
				requestOptions
			);
		},

		uninstallPlugin(pluginId, version, requestOptions) {
			return run(
				{
					method: 'DELETE',
					path: `/Plugins/${encodeSegment(pluginId)}/${encodeSegment(version)}`,
					send: (signal) =>
						getPluginApi(api).uninstallPluginByVersion({ pluginId, version }, { signal })
				},
				requestOptions
			);
		},

		enablePlugin(pluginId, version, requestOptions) {
			return run(
				{
					method: 'POST',
					path: `/Plugins/${encodeSegment(pluginId)}/${encodeSegment(version)}/Enable`,
					send: (signal) => getPluginApi(api).enablePlugin({ pluginId, version }, { signal })
				},
				requestOptions
			);
		},

		disablePlugin(pluginId, version, requestOptions) {
			return run(
				{
					method: 'POST',
					path: `/Plugins/${encodeSegment(pluginId)}/${encodeSegment(version)}/Disable`,
					send: (signal) => getPluginApi(api).disablePlugin({ pluginId, version }, { signal })
				},
				requestOptions
			);
		},

		addVirtualFolder(request, requestOptions) {
			const query = {
				name: request.name,
				collectionType: request.collectionType,
				paths: [...request.paths],
				refreshLibrary: request.refreshLibrary
			};

			return run(
				{
					method: 'POST',
					path: '/Library/VirtualFolders',
					query,
					send: (signal) =>
						getLibraryStructureApi(api).addVirtualFolder(
							{
								name: request.name,
								collectionType: request.collectionType,
								paths: [...request.paths],
								refreshLibrary: request.refreshLibrary,
								addVirtualFolderDto: { LibraryOptions: request.options }
							},
							{ signal }
						)
				},
				requestOptions
			);
		},

		removeVirtualFolder(request, requestOptions) {
			return run(
				{
					method: 'DELETE',
					path: '/Library/VirtualFolders',
					query: { name: request.name, refreshLibrary: request.refreshLibrary },
					send: (signal) =>
						getLibraryStructureApi(api).removeVirtualFolder(
							{ name: request.name, refreshLibrary: request.refreshLibrary },
							{ signal }
						)
				},
				requestOptions
			);
		},

		renameVirtualFolder(request, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/Library/VirtualFolders/Name',
					query: {
						name: request.name,
						newName: request.newName,
						refreshLibrary: request.refreshLibrary
					},
					send: (signal) =>
						getLibraryStructureApi(api).renameVirtualFolder(
							{
								name: request.name,
								newName: request.newName,
								refreshLibrary: request.refreshLibrary
							},
							{ signal }
						)
				},
				requestOptions
			);
		},

		scanLibrary(itemId, requestOptions) {
			return run(
				{
					method: 'POST',
					path: `/Items/${encodeSegment(itemId)}/Refresh`,
					query: {
						metadataRefreshMode: MetadataRefreshMode.Default,
						imageRefreshMode: MetadataRefreshMode.Default
					},
					send: (signal) =>
						getLibraryApi(api).refreshItem(
							{
								itemId,
								metadataRefreshMode: MetadataRefreshMode.Default,
								imageRefreshMode: MetadataRefreshMode.Default
							},
							{ signal }
						)
				},
				requestOptions
			);
		},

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
		},

		getSyncPlayGroups(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/SyncPlay/List',
					send: (signal) => getSyncPlayApi(api).syncPlayGetGroups({ signal })
				},
				requestOptions
			);
		},

		getSyncPlayGroup(groupId, requestOptions) {
			return run(
				{
					method: 'GET',
					path: `/SyncPlay/${encodeSegment(groupId)}`,
					send: (signal) => getSyncPlayApi(api).syncPlayGetGroup({ id: groupId }, { signal })
				},
				requestOptions
			);
		},

		createSyncPlayGroup(groupName, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/SyncPlay/New',
					send: (signal) =>
						getSyncPlayApi(api).syncPlayCreateGroup(
							{ newGroupRequestDto: { GroupName: groupName } },
							{ signal }
						)
				},
				requestOptions
			);
		},

		joinSyncPlayGroup(groupId, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/SyncPlay/Join',
					send: (signal) =>
						getSyncPlayApi(api).syncPlayJoinGroup(
							{ joinGroupRequestDto: { GroupId: groupId } },
							{ signal }
						)
				},
				requestOptions
			);
		},

		leaveSyncPlayGroup(requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/SyncPlay/Leave',
					send: (signal) => getSyncPlayApi(api).syncPlayLeaveGroup({ signal })
				},
				requestOptions
			);
		},

		syncPlayPing(ping, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/SyncPlay/Ping',
					send: (signal) =>
						getSyncPlayApi(api).syncPlayPing({ pingRequestDto: { Ping: ping } }, { signal })
				},
				requestOptions
			);
		},

		syncPlayReady(status, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/SyncPlay/Ready',
					send: (signal) =>
						getSyncPlayApi(api).syncPlayReady({ readyRequestDto: status }, { signal })
				},
				requestOptions
			);
		},

		syncPlayPause(requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/SyncPlay/Pause',
					send: (signal) => getSyncPlayApi(api).syncPlayPause({ signal })
				},
				requestOptions
			);
		},

		syncPlayUnpause(requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/SyncPlay/Unpause',
					send: (signal) => getSyncPlayApi(api).syncPlayUnpause({ signal })
				},
				requestOptions
			);
		},

		syncPlaySeek(positionTicks, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/SyncPlay/Seek',
					send: (signal) =>
						getSyncPlayApi(api).syncPlaySeek(
							{ seekRequestDto: { PositionTicks: positionTicks } },
							{ signal }
						)
				},
				requestOptions
			);
		},

		syncPlayNextItem(playlistItemId, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/SyncPlay/NextItem',
					send: (signal) =>
						getSyncPlayApi(api).syncPlayNextItem(
							{ nextItemRequestDto: { PlaylistItemId: playlistItemId } },
							{ signal }
						)
				},
				requestOptions
			);
		},

		syncPlayStop(requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/SyncPlay/Stop',
					send: (signal) => getSyncPlayApi(api).syncPlayStop({ signal })
				},
				requestOptions
			);
		},

		subscribeSyncPlay(handlers) {
			return api.subscribe(
				[
					OutboundWebSocketMessageType.SyncPlayCommand,
					OutboundWebSocketMessageType.SyncPlayGroupUpdate
				],
				(message) => {
					if (message.MessageType === OutboundWebSocketMessageType.SyncPlayCommand) {
						handlers.onCommand?.(message.Data as SendCommand);
					} else if (
						message.MessageType === OutboundWebSocketMessageType.SyncPlayGroupUpdate
					) {
						handlers.onGroupUpdate?.(message.Data as GroupUpdate);
					}
				}
			);
		}
	};
}

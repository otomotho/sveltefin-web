/**
 * Couche API du client : un seul point d'entrée HTTP, typé et traçable.
 *
 * Les composants et stores importent depuis `$lib/api` ; ils ne doivent jamais
 * toucher `@jellyfin/sdk` ni `fetch` (règle ESLint dédiée).
 */
export {
	createJellyfinApiClient,
	type AddVirtualFolderRequest,
	type ApiRequestOptions,
	type ApiRetryOptions,
	type CreateApiClientOptions,
	type CreateUserRequest,
	type JellyfinApiClient,
	type PlaybackProgressReport,
	type RemoveVirtualFolderRequest,
	type RenameVirtualFolderRequest,
	type SyncPlaySocketHandlers
} from './client.js';
export { ApiRequestError, isApiError, normalizeApiError, type ApiErrorKind } from './errors.js';
export { fetchTextResource, type FetchTextResourceOptions } from './text.js';
export {
	probeServerPage,
	type ProbeServerPageOptions,
	type ServerPageProbe
} from './asset.js';
export { fetchLocalJson, type FetchLocalJsonOptions } from './local.js';
export {
	sanitizeQuery,
	type ApiTraceEntry,
	type ApiTraceQueryValue,
	type ApiTraceSink
} from './trace.js';
/**
 * Version minimale de Jellyfin supportée, telle que définie par le SDK.
 * Re-exportée ici parce que `src/lib/api/` est le seul module autorisé à
 * importer `@jellyfin/sdk` : les autres couches la lisent par `$lib/api`.
 */
export { MINIMUM_VERSION } from '@jellyfin/sdk/lib/versions';

/**
 * Types des modèles et des requêtes du SDK, re-exportés pour les écrans.
 * `src/lib/api/` reste le seul module autorisé à importer `@jellyfin/sdk`.
 */
export type {
	AccessSchedule,
	ActivityLogEntry,
	ActivityLogEntryQueryResult,
	AuthenticationInfo,
	AuthenticationInfoQueryResult,
	BaseItemDto,
	BaseItemDtoQueryResult,
	BaseItemKind,
	ChapterInfo,
	CodecProfile,
	CodecType,
	CollectionType,
	ConfigurationPageInfo,
	ContainerProfile,
	CountryInfo,
	CultureDto,
	DeviceInfoDto,
	DeviceInfoDtoQueryResult,
	DeviceOptionsDto,
	DeviceProfile,
	DirectPlayProfile,
	DlnaProfileType,
	EncodingContext,
	GroupInfoDto,
	GroupUpdate,
	ImageType,
	ItemFields,
	ItemFilter,
	ItemSortBy,
	LibraryOptions,
	LocalizationOption,
	LogFile,
	PackageInfo,
	MediaProtocol,
	MediaSourceInfo,
	MediaStream,
	MediaStreamProtocol,
	MediaType,
	MetadataConfiguration,
	NameIdPair,
	NameValuePair,
	NetworkConfiguration,
	ParentalRating,
	PersonKind,
	PlaybackErrorCode,
	GuideInfo,
	PlaybackInfoDto,
	PlaybackInfoResponse,
	PlaybackProgressInfo,
	PlaybackStartInfo,
	PlaybackStopInfo,
	PlayMethod,
	PluginInfo,
	ProfileCondition,
	QueryFilters,
	QueryFiltersLegacy,
	ReadyRequestDto,
	RepositoryInfo,
	SendCommand,
	SeriesStatus,
	ServerConfiguration,
	StartupConfigurationDto,
	StartupUserDto,
	SubtitleDeliveryMethod,
	SubtitleProfile,
	TaskInfo,
	TaskResult,
	TaskTriggerInfo,
	TranscodingProfile,
	/** Planche de vignettes trickplay de l'OSD (#37), exposée en additif. */
	TrickplayInfoDto,
	UpdateUserPassword,
	UserDto,
	UserItemDataDto,
	UserPolicy,
	UtcTimeResponse,
	VersionInfo,
	VideoType,
	VirtualFolderInfo,
	XbmcMetadataOptions
} from '@jellyfin/sdk/lib/generated-client/models';
export {
	ActivityLogSortBy,
	CollectionTypeOptions,
	ImageResolution,
	LogLevel,
	SortOrder
} from '@jellyfin/sdk/lib/generated-client/models';
export {
	DynamicDayOfWeek,
	SyncPlayUserAccessType,
	UnratedItem
} from '@jellyfin/sdk/lib/generated-client/models';
export {
	DayOfWeek,
	TaskCompletionStatus,
	TaskState,
	TaskTriggerInfoType
} from '@jellyfin/sdk/lib/generated-client/models';
/** Statut de chargement d'un plugin (`Active`, `Restart`, `Disabled`…). */
export { PluginStatus } from '@jellyfin/sdk/lib/generated-client/models/plugin-status';
export type { SystemApiGetLogEntriesRequest } from '@jellyfin/sdk/lib/generated-client/api/system-api';
export type { DeviceApiGetDevicesRequest } from '@jellyfin/sdk/lib/generated-client/api/device-api';
export type {
	PluginApiGetConfigurationPagesRequest,
	PluginApiGetPackageInfoRequest,
	PluginApiInstallPackageRequest
} from '@jellyfin/sdk/lib/generated-client/api/plugin-api';
export type {
	LibraryApiGetItemRequest,
	LibraryApiGetItemsRequest,
	LibraryApiGetLatestMediaRequest,
	LibraryApiGetLocalTrailersRequest,
	LibraryApiGetResumeItemsRequest,
	LibraryApiGetSimilarItemsRequest
} from '@jellyfin/sdk/lib/generated-client/api/library-api';
export type { PersonApiGetPersonsRequest } from '@jellyfin/sdk/lib/generated-client/api/person-api';
export type {
	FilterApiGetQueryFiltersLegacyRequest,
	FilterApiGetQueryFiltersRequest
} from '@jellyfin/sdk/lib/generated-client/api/filter-api';
export type { PlaylistApiGetPlaylistItemsRequest } from '@jellyfin/sdk/lib/generated-client/api/playlist-api';
export type { GenreApiGetGenresRequest } from '@jellyfin/sdk/lib/generated-client/api/genre-api';
export type { InstantMixApiGetInstantMixFromItemRequest } from '@jellyfin/sdk/lib/generated-client/api/instant-mix-api';
export type {
	LiveTvApiGetLiveTvChannelsRequest,
	LiveTvApiGetLiveTvProgramsRequest
} from '@jellyfin/sdk/lib/generated-client/api/live-tv-api';
export type {
	ShowApiGetEpisodesRequest,
	ShowApiGetNextUpRequest,
	ShowApiGetSeasonsRequest
} from '@jellyfin/sdk/lib/generated-client/api/show-api';
export type { StudioApiGetStudiosRequest } from '@jellyfin/sdk/lib/generated-client/api/studio-api';
export type { UserViewApiGetUserViewsRequest } from '@jellyfin/sdk/lib/generated-client/api/user-view-api';

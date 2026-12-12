/**
 * Types et valeurs du SDK Jellyfin ré-exportés par la couche API.
 *
 * `src/lib/api/` reste le seul module autorisé à importer `@jellyfin/sdk` ;
 * les écrans lisent ces symboles via `$lib/api`. Les domaines ré-exportent
 * aussi leurs propres types (requêtes et modèles) : ce fichier centralise ce
 * qui est partagé hors domaine (profils de lecture, transcodage, vignettes…).
 */
export { MINIMUM_VERSION } from '@jellyfin/sdk/lib/versions';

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
	DisplayPreferencesDto,
	EndPointInfo,
	DirectPlayProfile,
	DlnaProfileType,
	EncodingContext,
	EncodingOptions,
	GroupInfoDto,
	GroupUpdate,
	ImageType,
	ItemFields,
	ItemFilter,
	ItemSortBy,
	LibraryOptions,
	LocalizationOption,
	LogFile,
	LyricDto,
	LyricLine,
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
	SpecialViewOptionDto,
	StartupConfigurationDto,
	StartupUserDto,
	SubtitleDeliveryMethod,
	SubtitleProfile,
	TaskInfo,
	TaskResult,
	TaskTriggerInfo,
	TranscodingProfile,
	/** Options de trickplay (`ServerConfiguration.TrickplayOptions`), écran #68. */
	TrickplayOptions,
	/** Planche de vignettes trickplay de l'OSD (#37), exposée en additif. */
	TrickplayInfoDto,
	UpdateUserPassword,
	UserConfiguration,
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
	ForgotPasswordAction,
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
/** Énumérations des réglages de lecture (#68) : valeurs lues sur le serveur, jamais dupliquées. */
export {
	DeinterlaceMethod,
	DownMixStereoAlgorithms,
	EncoderPreset,
	HardwareAccelerationType,
	HlsAudioSeekStrategy,
	ProcessPriorityClass,
	TonemappingAlgorithm,
	TonemappingMode,
	TonemappingRange,
	TrickplayScanBehavior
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

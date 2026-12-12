/**
 * Négociation de lecture (#31) : capacités déclarées → `DeviceProfile` →
 * requête `PlaybackInfo` → décision `direct | remux | transcode` et URL.
 *
 * Aucun composant n'importe `@jellyfin/sdk` : les types viennent de `$lib/api`.
 * Point d'entrée unique du module.
 */
export {
	detectCapabilities,
	detectPlatform,
	type DeclaredCapabilities,
	type DetectCapabilitiesOptions,
	type PlatformCapabilities
} from './capabilities.js';

export {
	DEFAULT_PROFILE_SETTINGS,
	REFERENCE_MAX_STATIC_BITRATE,
	REFERENCE_MAX_STREAMING_BITRATE,
	REFERENCE_MUSIC_TRANSCODING_BITRATE,
	buildDeviceProfile,
	type DeviceProfileOptions,
	type PlaybackCodecProfile,
	type PlaybackContainerProfile,
	type PlaybackDeviceProfile,
	type PlaybackDirectPlayProfile,
	type PlaybackProfileCondition,
	type PlaybackResponseProfile,
	type PlaybackSubtitleProfile,
	type PlaybackTranscodingProfile,
	type ProfileSettings
} from './device-profile.js';

export {
	BITRATE_CACHE_DURATION_MS,
	BITRATE_OVERHEAD,
	BITRATE_TESTS,
	LAN_BITRATE,
	MAX_BITRATE,
	detectBitrate,
	resetBitrateCache,
	type DetectBitrateOptions
} from './bitrate.js';

export {
	readPlaybackQuality,
	type PlaybackQualityPreferences,
	type PlaybackQualityRequest
} from './quality.js';

export {
	VIDEO_BITRATE_CONFIGURATIONS,
	getVideoQualityOptions,
	type VideoQualityOption,
	type VideoQualityOptionsInput
} from './quality-options.js';

export {
	PlaybackNegotiationError,
	appendQuery,
	buildPlaybackDecision,
	chooseMediaSource,
	mapPlaybackError,
	resolveUrl,
	supportsDirectPlay,
	type DecisionContext,
	type MediaSourceWithReasons,
	type PlaybackDecision,
	type PlaybackMode,
	type PlaybackNegotiationErrorKind,
	type SelectedMediaSource
} from './decision.js';

export { buildAudioDecision, buildAudioStreamUrl, type AudioStreamUrlOptions } from './audio.js';

export {
	AudioPlayer,
	type AudioPlayerOptions,
	type AudioQueue,
	type AudioQueueItem,
	type AudioStatus
} from './audio-player.js';

export {
	AudioEngine,
	getAudioEngine,
	type AudioEngineOptions
} from './audio-engine.svelte.js';

export {
	PlaybackSession,
	getPlaybackSession,
	type PlaybackSessionKind
} from './playback-session.svelte.js';

export {
	INSTANT_MIX_LIMIT,
	applyInstantMix,
	fetchInstantMixItems,
	instantMixParams,
	type InstantMixClient,
	type InstantMixParams,
	type InstantMixQueue
} from './instant-mix.js';

export {
	PLAYBACK_QUEUE_STORAGE_KEY,
	PlaybackQueue,
	type NextQueueOptions,
	type PlaybackQueueItem,
	type PlaybackQueueOptions,
	type QueueInput,
	type RepeatMode,
	type ReplaceQueueOptions
} from './playback-queue.svelte.js';

export {
	HLS_MIME_TYPE,
	HLS_MIME_TYPE_LEGACY,
	HlsRecoveryController,
	REFERENCE_HLS,
	browserFlagsFromCapabilities,
	buildHlsConfig,
	resolveHlsPlayback,
	shouldUseHlsJs,
	type HlsBrowserFlags,
	type HlsConfigOptions,
	type HlsErrorAction,
	type HlsErrorInfo,
	type HlsJsConfig,
	type HlsPlaybackPlan,
	type HlsPlaybackSource,
	type HlsPlaybackUnavailableReason,
	type HlsRecoveryOptions,
	type HlsStrategy,
	type ReferenceHlsValues,
	type ResolveHlsPlaybackOptions
} from './hls.js';

export {
	resolveDirectPlayback,
	ticksToSeconds,
	type DirectPlaybackResolution,
	type DirectPlaybackSource,
	type DirectPlaybackUnavailableReason,
	type ResolveDirectPlaybackOptions
} from './direct.js';

export {
	buildPlaybackInfoRequest,
	canNegotiate,
	negotiatePlayback,
	type NegotiatePlaybackOptions,
	type PlaybackInfoRequestBody
} from './negotiation.js';

export {
	PLAYED_THRESHOLD_PERCENT,
	PROGRESS_INTERVAL_MS,
	PlaybackReporter,
	attachPlaybackReporting,
	defaultProgressScheduler,
	playedThresholdReached,
	secondsToTicks,
	type AttachPlaybackReportingOptions,
	type PlaybackReportingConfig,
	type PlaybackReporterClient,
	type PlaybackReporterOptions,
	type ProgressScheduler
} from './reporting.js';

export { nextEpisodeOf, nextEpisodePlaybackRequest, resolveNextEpisode } from './next-episode.js';

export {
	CLICK_DELAY_MS,
	OSD_HIDE_DELAY_MS,
	PLAYBACK_RATES,
	POINTER_MOVE_THRESHOLD_PX,
	VOLUME_STEP_PERCENT,
	chapterAt,
	chapterMarkers,
	formatPlaybackTime,
	nextChapterTicks,
	percentOf,
	pickTrickplayInfo,
	previousChapterTicks,
	sliderToVolume,
	trickplayTile,
	trickplayUrl,
	volumeToSlider,
	type ChapterMarker,
	type TrickplayChoice,
	type TrickplayTile
} from './osd.js';

export {
	PlayerOsdController,
	createPlayerOsdController,
	defaultOsdScheduler,
	type OsdMenu,
	type OsdScheduler,
	type PlayerOsdOptions
} from './osd.svelte.js';

export {
	REFERENCE_SCREENSAVER_TIME_SECONDS,
	SCREENSAVER_PLUGIN_IDS,
	SCREENSAVER_POLL_MS,
	backdropSlides,
	pickScreensaverPlugin,
	screensaverDelayMs,
	shouldShowScreensaver,
	type BackdropSlide,
	type ScreensaverDecision,
	type ScreensaverVariant
} from './screensaver.js';

export {
	ScreensaverController,
	defaultScreensaverScheduler,
	type ScreensaverControllerOptions,
	type ScreensaverScheduler
} from './screensaver.svelte.js';

export {
	MILLISECONDS_PER_HOUR,
	STILL_WATCHING_CONFIGURATION,
	StillWatchingSession,
	type StillWatchingInfo,
	type StillWatchingInput,
	type StillWatchingOption,
	type StillWatchingVerdict
} from './still-watching.js';

export type {
	PlaybackProgressReport,
	PlaybackStartInfo,
	PlaybackStopInfo
} from '../api/index.js';

export {
	SUBTITLE_MAX_OFFSET_SECONDS,
	SUBTITLE_OFFSET_STEP_SECONDS,
	activeSubtitleCue,
	adjustSubtitleOffset,
	clampSubtitleOffset,
	isAssSubtitleStream,
	isBitmapSubtitleStream,
	nextSubtitleTextSize,
	normalizeSubtitleText,
	parseAssCues,
	parseSubtitleCues,
	resolveSubtitleRenderKind,
	resolveSubtitleUrl,
	selectSubtitleIndex,
	subtitleAppearanceStyles,
	subtitleFormatForStream,
	subtitleTrackLabel,
	type ResolveSubtitleUrlOptions,
	type SubtitleAppearanceStyles,
	type SubtitleCue,
	type SubtitleFormat,
	type SubtitleRenderKind,
	type SubtitleSelectionOptions
} from './subtitles.js';

export {
	createAssRenderer,
	type AssRendererHandle,
	type AssRendererOptions,
	type AssRendererResult
} from './ass.js';

export {
	TrackSelectionError,
	defaultAudioTrackIndex,
	defaultSubtitleTrackIndex,
	isAudioStreamSupported,
	isVideoCopied,
	listAudioTracks,
	listSubtitleTracks,
	nextAudioIndex,
	nextSubtitleIndex,
	selectAudioTrack,
	selectSubtitleTrack,
	type AudioTrackInfo,
	type DefaultAudioTrackOptions,
	type SubtitleTrackInfo,
	type TrackChangeContext,
	type TrackInfo,
	type TrackSelection
} from './tracks.js';

export {
	SYNC_PLAY_GREEDY_INTERVAL_MS,
	SYNC_PLAY_GREEDY_PING_COUNT,
	SYNC_PLAY_IDLE_INTERVAL_MS,
	SYNC_PLAY_MAX_DELAY_MS,
	SYNC_PLAY_SKIP_TO_SYNC_MS,
	SYNC_PLAY_SYNC_COOLDOWN_MS,
	SYNC_PLAY_TRACKED_MEASUREMENTS,
	SyncPlayClock,
	SyncPlayMachine,
	TICKS_PER_MILLISECOND,
	defaultSyncPlayScheduler,
	type SyncPlayClockSample,
	type SyncPlayCommand,
	type SyncPlayCommandType,
	type SyncPlayGroupInfo,
	type SyncPlayGroupState,
	type SyncPlayGroupUpdate,
	type SyncPlayMachineOptions,
	type SyncPlayPlaybackStatus,
	type SyncPlayPlayer,
	type SyncPlayScheduler,
	type SyncPlaySnapshot,
	type SyncPlayState,
	type SyncPlayTransport,
	type SyncPlayTransportHandlers
} from './syncplay.js';

export {
	SYNC_PLAY_TICKS_PER_SECOND,
	createSyncPlayTransport
} from './syncplay-transport.js';

export {
	CAST_MESSAGE_NAMESPACE,
	CAST_SDK_URL,
	CAST_TICKS_PER_SECOND,
	CastController,
	CastNotConnectedError,
	CastSdkLoadError,
	DEFAULT_CAST_RECEIVER_ID,
	buildCastMessage,
	buildCastPlayMessage,
	loadCastSdk,
	resolveCastServerAddress,
	type CastApi,
	type CastConnectionState,
	type CastControllerOptions,
	type CastDisconnectReason,
	type CastError,
	type CastErrorKind,
	type CastEvent,
	type CastItemStub,
	type CastMediaState,
	type CastMediaStatus,
	type CastMessage,
	type CastPlayOptions,
	type CastPlayerState,
	type CastSdkLoadErrorKind,
	type CastSdkState,
	type CastSenderContext,
	type CastSession,
	type CastSnapshot,
	type LoadCastSdkOptions
} from './cast.js';

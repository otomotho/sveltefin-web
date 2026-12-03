/**
 * Négociation de lecture sans UI.
 *
 * 1. `buildPlaybackInfoRequest` construit le corps POST exact de la référence
 *    (`getPlaybackInfo` de `playbackmanager.js`) : `DeviceProfile`, limites,
 *    pistes demandées et drapeaux de copie ;
 * 2. `negotiatePlayback` appelle `POST /Items/{id}/PlaybackInfo`, applique la
 *    priorité de source de la référence et rend un `PlaybackDecision`.
 *
 * L'audio serveur suit le chemin de la référence : pas de `PlaybackInfo`,
 * mais l'URL `/Audio/{id}/universal` (voir `audio.ts`).
 */
import type {
	BaseItemDto,
	DeviceProfile,
	JellyfinApiClient,
	PlaybackInfoDto
} from '../api/index.js';
import type { PlaybackDeviceProfile } from './device-profile.js';
import {
	PlaybackNegotiationError,
	buildPlaybackDecision,
	chooseMediaSource,
	mapPlaybackError,
	type DecisionContext,
	type MediaSourceWithReasons,
	type PlaybackDecision
} from './decision.js';
import { buildAudioDecision } from './audio.js';

/** `IsPlayback` est accepté par le serveur mais absent du SDK 1.0.2. */
export interface PlaybackInfoRequestBody extends PlaybackInfoDto {
	IsPlayback?: boolean;
}

export interface NegotiatePlaybackOptions {
	readonly client: Pick<JellyfinApiClient, 'baseUrl' | 'accessToken' | 'getPostedPlaybackInfo'>;
	readonly item: BaseItemDto;
	readonly userId: string;
	readonly deviceId: string;
	readonly profile: PlaybackDeviceProfile;
	readonly maxStreamingBitrate: number;
	readonly startTimeTicks?: number;
	readonly audioStreamIndex?: number | null;
	readonly subtitleStreamIndex?: number | null;
	readonly mediaSourceId?: string | null;
	readonly liveStreamId?: string | null;
	/** Par défaut `true` (lecture réelle, `getPlaybackMediaSource`). */
	readonly isPlayback?: boolean;
	readonly autoOpenLiveStream?: boolean;
	readonly alwaysBurnInSubtitleWhenTranscoding?: boolean;
	readonly enableDirectPlay?: boolean | null;
	readonly enableDirectStream?: boolean | null;
	readonly allowVideoStreamCopy?: boolean | null;
	readonly allowAudioStreamCopy?: boolean | null;
	/** `appHost.supports(RemoteVideo)`, vrai pour le web. */
	readonly supportsRemoteVideo?: boolean;
	readonly isHostReachable?: (source: MediaSourceWithReasons) => boolean;
	/** `appHost.supports(RemoteAudio)`, vrai pour le web. */
	readonly supportsRemoteAudio?: boolean;
	/** Par défaut, la référence construit l'URL audio elle-même. */
	readonly useServerPlaybackInfoForAudio?: boolean;
	/** Identifiant de session audio incrémental de la référence (testable). */
	readonly audioPlaySessionId?: number;
	readonly signal?: AbortSignal;
}

/**
 * Corps envoyé à `POST /Items/{id}/PlaybackInfo`, identique aux clés de
 * `getPlaybackInfo` dans la référence.
 */
export function buildPlaybackInfoRequest(
	options: NegotiatePlaybackOptions
): PlaybackInfoRequestBody {
	const isPlayback = options.isPlayback ?? true;
	const body: PlaybackInfoRequestBody = {
		UserId: options.userId,
		StartTimeTicks: options.startTimeTicks ?? 0,
		IsPlayback: isPlayback,
		AutoOpenLiveStream: options.autoOpenLiveStream ?? isPlayback,
		AlwaysBurnInSubtitleWhenTranscoding: options.alwaysBurnInSubtitleWhenTranscoding ?? false,
		DeviceProfile: options.profile as unknown as DeviceProfile
	};

	if (options.maxStreamingBitrate > 0) {
		body.MaxStreamingBitrate = options.maxStreamingBitrate;
	}
	if (options.audioStreamIndex != null) body.AudioStreamIndex = options.audioStreamIndex;
	if (options.subtitleStreamIndex != null) {
		body.SubtitleStreamIndex = options.subtitleStreamIndex;
	}
	if (options.mediaSourceId) body.MediaSourceId = options.mediaSourceId;
	if (options.liveStreamId) body.LiveStreamId = options.liveStreamId;
	if (options.enableDirectPlay != null) body.EnableDirectPlay = options.enableDirectPlay;
	if (options.enableDirectStream != null) {
		body.EnableDirectStream = options.enableDirectStream;
	}
	if (options.allowVideoStreamCopy != null) {
		body.AllowVideoStreamCopy = options.allowVideoStreamCopy;
	}
	if (options.allowAudioStreamCopy != null) {
		body.AllowAudioStreamCopy = options.allowAudioStreamCopy;
	}

	return body;
}

/**
 * Type de média effectif pour la négociation. Une chaîne Live TV n'expose pas
 * toujours `MediaType: 'Video'` dans `getLiveTvChannels` ; la référence la
 * traite pourtant comme une vidéo (`playbackmanager.js:2698-2699`).
 */
function negotiableMediaType(
	item: Pick<BaseItemDto, 'Type' | 'MediaType'>
): 'Video' | 'Audio' | null {
	if (item.Type === 'TvChannel' || item.Type === 'LiveTvChannel') return 'Video';
	return item.MediaType === 'Video' || item.MediaType === 'Audio' ? item.MediaType : null;
}

function decisionContext(options: NegotiatePlaybackOptions, itemId: string): DecisionContext {
	return {
		baseUrl: options.client.baseUrl,
		accessToken: options.client.accessToken,
		deviceId: options.deviceId,
		itemId,
		mediaType: negotiableMediaType(options.item),
		startTimeTicks: options.startTimeTicks,
		supportsRemoteVideo: options.supportsRemoteVideo,
		isHostReachable: options.isHostReachable,
		requestedAudioIndex: options.audioStreamIndex ?? null,
		requestedSubtitleIndex: options.subtitleStreamIndex ?? null
	};
}

/**
 * Négocie la lecture d'un item vidéo/audio. Lève une
 * `PlaybackNegotiationError` pour un type hors A/V, un refus serveur ou
 * l'absence de source lisible.
 */
export async function negotiatePlayback(
	options: NegotiatePlaybackOptions
): Promise<PlaybackDecision> {
	const { item } = options;
	const mediaType = negotiableMediaType(item);

	if (mediaType === null) {
		throw new PlaybackNegotiationError('unsupported-media-type');
	}
	if (!item.Id) {
		throw new PlaybackNegotiationError('no-media-source');
	}

	if (mediaType === 'Audio' && options.useServerPlaybackInfoForAudio !== true) {
		return buildAudioDecision(options.profile, {
			itemId: item.Id,
			userId: options.userId,
			deviceId: options.deviceId,
			accessToken: options.client.accessToken,
			baseUrl: options.client.baseUrl,
			maxStreamingBitrate: options.maxStreamingBitrate,
			startTimeTicks: options.startTimeTicks,
			playSessionId: options.audioPlaySessionId,
			supportsRemoteAudio: options.supportsRemoteAudio
		});
	}

	const body = buildPlaybackInfoRequest(options);
	const response = await options.client.getPostedPlaybackInfo(
		item.Id,
		body,
		options.signal ? { signal: options.signal } : undefined
	);

	if (response.ErrorCode) {
		throw mapPlaybackError(response.ErrorCode);
	}

	const sources = (response.MediaSources ?? []) as MediaSourceWithReasons[];
	if (sources.length === 0) {
		throw new PlaybackNegotiationError('no-media-source');
	}

	const source = chooseMediaSource(sources, item.Id, decisionContext(options, item.Id));

	return buildPlaybackDecision(source, decisionContext(options, item.Id), response.PlaySessionId);
}

/** Indique si un item passe par la négociation (vidéo/audio, chaîne TV incluse). */
export function canNegotiate(
	item: Pick<BaseItemDto, 'Type' | 'MediaType'>
): boolean {
	return negotiableMediaType(item) !== null;
}

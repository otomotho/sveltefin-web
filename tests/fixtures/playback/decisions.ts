/**
 * Table de décision des 6 fixtures de `qa/` + variantes demandées par #31.
 *
 * Les réponses `PlaybackInfo` reproduisent ce que le serveur Jellyfin renvoie
 * pour chaque média quand le DeviceProfile de référence est envoyé. La
 * décision attendue est celle de `jellyfin-web@6d967b1`
 * (`src/components/playback/playbackmanager.js`) :
 *
 * - `SupportsDirectPlay` → URL statique `Videos|Audio/{id}/stream.<container>` (direct) ;
 * - `SupportsDirectStream` seul → même URL statique (remux/DirectStream) ;
 * - `SupportsTranscoding` seul → `TranscodingUrl` ;
 * - audio : la référence ne demande pas de `PlaybackInfo` et ouvre
 *   `/Audio/{id}/universal` (le serveur choisit direct/transcode), `playMethod`
 *   restant `Transcode` — on garde ce mode pour rester identique.
 */
import type {
	BaseItemDto,
	MediaSourceInfo,
	PlaybackInfoResponse
} from '@jellyfin/sdk/lib/generated-client/models';
import type { PlaybackNegotiationErrorKind } from '../../../src/lib/playback/index.js';

export const DECISION_BASE_URL = 'http://jellyfin.test';
export const DECISION_ACCESS_TOKEN = 'decision-token';
export const DECISION_DEVICE_ID = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
export const DECISION_USER_ID = 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f';
export const DECISION_AUDIO_PLAY_SESSION_ID = 1_700_000_000_001;

/** Le SDK 1.0.2 ne type pas encore `TranscodingReasons` (champ serveur 12.4). */
export type MediaSourceWithReasons = MediaSourceInfo & {
	TranscodingReasons?: string[] | null;
};

export type PlaybackInfoFixture = Omit<PlaybackInfoResponse, 'MediaSources'> & {
	MediaSources?: MediaSourceWithReasons[];
};

export interface DecisionExpectation {
	readonly mode: 'direct' | 'remux' | 'transcode';
	/** Chemin exact, sans l'origine ni le jeton. */
	readonly path: string;
	readonly query: Readonly<Record<string, string>>;
	readonly reasons: readonly string[];
	readonly mediaSourceId: string;
	readonly audioIndex: number | null;
	readonly subtitleIndex: number | null;
}

export interface FixtureCase {
	readonly key: string;
	readonly label: string;
	readonly item: BaseItemDto;
	/** `null` = la négociation ne doit pas appeler `PlaybackInfo`. */
	readonly response: PlaybackInfoFixture | null;
	readonly expected: DecisionExpectation | { readonly error: PlaybackNegotiationErrorKind };
}

function item(overrides: Partial<BaseItemDto> & Pick<BaseItemDto, 'Id'>): BaseItemDto {
	return {
		Name: 'Fixture',
		ServerId: '9c8f0e0a1b2c4d3e8f7a6b5c4d3e2f10',
		Type: 'Movie',
		MediaType: 'Video',
		Container: 'mp4',
		RunTimeTicks: 300_000_000,
		IsFolder: false,
		...overrides
	};
}

function source(
	overrides: Partial<MediaSourceWithReasons> & Pick<MediaSourceWithReasons, 'Id'>
): MediaSourceWithReasons {
	return {
		Protocol: 'File',
		Type: 'Default',
		Container: 'mp4',
		IsRemote: false,
		SupportsDirectPlay: true,
		SupportsDirectStream: true,
		SupportsTranscoding: true,
		MediaStreams: [],
		RequiredHttpHeaders: {},
		...overrides
	};
}

const VIDEO_4K_ID = '4a000000000000000000000000000001';
const VIDEO_1080_ID = '4a000000000000000000000000000002';
const SERIES_ID = '4a000000000000000000000000000003';
const FLAC_ID = '4a000000000000000000000000000004';
const EPUB_ID = '4a000000000000000000000000000005';
const PHOTO_ID = '4a000000000000000000000000000006';

const AUDIO_DIRECT_CONTAINERS = 'opus,webm|opus,ts|mp3,mp3,aac,m4a|aac,m4b|aac,flac';

/** Les 6 fixtures de `qa/fixtures/make-media.sh`, dans l'ordre du README QA. */
export const FIXTURE_CASES: readonly FixtureCase[] = [
	{
		key: '4k-hevc-hdr',
		label: '4K HEVC Main10 HDR10 (mp4, AAC)',
		item: item({
			Id: VIDEO_4K_ID,
			Name: 'Aurora Drift',
			Container: 'mp4'
		}),
		response: {
			MediaSources: [
				source({
					Id: 'ms-4k',
					Container: 'mp4',
					ETag: 'etag-4k',
					DefaultAudioStreamIndex: 1,
					DefaultSubtitleStreamIndex: null
				})
			],
			PlaySessionId: 'ps-4k'
		},
		expected: {
			mode: 'direct',
			path: `/Videos/${VIDEO_4K_ID}/stream.mp4`,
			query: {
				Static: 'true',
				mediaSourceId: 'ms-4k',
				deviceId: DECISION_DEVICE_ID,
				ApiKey: DECISION_ACCESS_TOKEN,
				Tag: 'etag-4k'
			},
			reasons: [],
			mediaSourceId: 'ms-4k',
			audioIndex: 1,
			subtitleIndex: null
		}
	},
	{
		key: '1080p-h264',
		label: '1080p H.264 (mkv, AAC)',
		item: item({
			Id: VIDEO_1080_ID,
			Name: 'Harbor Lights',
			Container: 'mkv'
		}),
		response: {
			MediaSources: [
				source({
					Id: 'ms-1080',
					Container: 'mkv',
					DefaultAudioStreamIndex: 1,
					DefaultSubtitleStreamIndex: null
				})
			],
			PlaySessionId: 'ps-1080'
		},
		expected: {
			mode: 'direct',
			path: `/Videos/${VIDEO_1080_ID}/stream.mkv`,
			query: {
				Static: 'true',
				mediaSourceId: 'ms-1080',
				deviceId: DECISION_DEVICE_ID,
				ApiKey: DECISION_ACCESS_TOKEN
			},
			reasons: [],
			mediaSourceId: 'ms-1080',
			audioIndex: 1,
			subtitleIndex: null
		}
	},
	{
		key: 'series',
		label: 'Série 720p H.264 (mkv, AAC)',
		item: item({
			Id: SERIES_ID,
			Name: 'Signal Lost S01E01',
			Type: 'Episode',
			Container: 'mkv',
			SeriesName: 'Signal Lost',
			ParentIndexNumber: 1,
			IndexNumber: 1
		}),
		response: {
			MediaSources: [
				source({
					Id: 'ms-series',
					Container: 'mkv',
					DefaultAudioStreamIndex: 1,
					DefaultSubtitleStreamIndex: null
				})
			],
			PlaySessionId: 'ps-series'
		},
		expected: {
			mode: 'direct',
			path: `/Videos/${SERIES_ID}/stream.mkv`,
			query: {
				Static: 'true',
				mediaSourceId: 'ms-series',
				deviceId: DECISION_DEVICE_ID,
				ApiKey: DECISION_ACCESS_TOKEN
			},
			reasons: [],
			mediaSourceId: 'ms-series',
			audioIndex: 1,
			subtitleIndex: null
		}
	},
	{
		key: 'flac',
		label: 'Album FLAC (piste audio)',
		item: item({
			Id: FLAC_ID,
			Name: 'Harbor Sunset',
			Type: 'Audio',
			MediaType: 'Audio',
			Container: 'flac'
		}),
		response: null,
		expected: {
			mode: 'transcode',
			path: `/Audio/${FLAC_ID}/universal`,
			query: {
				UserId: DECISION_USER_ID,
				DeviceId: DECISION_DEVICE_ID,
				MaxStreamingBitrate: '140000000',
				Container: AUDIO_DIRECT_CONTAINERS,
				TranscodingContainer: 'mp4',
				TranscodingProtocol: 'hls',
				AudioCodec: 'aac',
				ApiKey: DECISION_ACCESS_TOKEN,
				PlaySessionId: String(DECISION_AUDIO_PLAY_SESSION_ID),
				StartTimeTicks: '0',
				EnableRedirection: 'true',
				EnableRemoteMedia: 'true',
				EnableAudioVbrEncoding: 'true'
			},
			reasons: [],
			mediaSourceId: FLAC_ID,
			audioIndex: null,
			subtitleIndex: null
		}
	},
	{
		key: 'epub',
		label: 'EPUB (livre) — hors négociation A/V',
		item: item({
			Id: EPUB_ID,
			Name: 'The Little Server That Could',
			Type: 'Book',
			MediaType: 'Book',
			Container: 'epub'
		}),
		response: null,
		expected: { error: 'unsupported-media-type' }
	},
	{
		key: 'photo',
		label: 'Photo JPEG — hors négociation A/V',
		item: item({
			Id: PHOTO_ID,
			Name: 'Harbor Sunset',
			Type: 'Photo',
			MediaType: 'Photo',
			Container: 'jpg'
		}),
		response: null,
		expected: { error: 'unsupported-media-type' }
	}
];

/** 4K HEVC + sous-titre PGS : le serveur impose le burn-in (transcode). */
export const PGS_SUBTITLE_CASE: FixtureCase = {
	key: '4k-hevc-hdr-pgs',
	label: '4K HEVC HDR10 + sous-titre PGS',
	item: item({
		Id: VIDEO_4K_ID,
		Name: 'Aurora Drift',
		Container: 'mp4'
	}),
	response: {
		MediaSources: [
			source({
				Id: 'ms-4k',
				Container: 'mp4',
				SupportsDirectPlay: false,
				SupportsDirectStream: false,
				SupportsTranscoding: true,
				DefaultAudioStreamIndex: 1,
				DefaultSubtitleStreamIndex: 2,
				TranscodingUrl: `/videos/${VIDEO_4K_ID}/master.m3u8?MediaSourceId=ms-4k&VideoCodec=hevc&AudioCodec=aac&SubtitleMethod=Encode&PlaySessionId=ps-pgs`,
				TranscodingSubProtocol: 'hls',
				TranscodingContainer: 'ts',
				TranscodingReasons: ['SubtitleCodecNotSupported']
			})
		],
		PlaySessionId: 'ps-pgs'
	},
	expected: {
		mode: 'transcode',
		path: `/videos/${VIDEO_4K_ID}/master.m3u8`,
		query: {
			MediaSourceId: 'ms-4k',
			VideoCodec: 'hevc',
			AudioCodec: 'aac',
			SubtitleMethod: 'Encode',
			PlaySessionId: 'ps-pgs'
		},
		reasons: ['SubtitleCodecNotSupported'],
		mediaSourceId: 'ms-4k',
		audioIndex: 1,
		subtitleIndex: 2
	}
};

/** MKV dont l'audio doit être remuxé : direct stream, URL statique. */
export const REMUX_CASE: FixtureCase = {
	key: 'remux-audio',
	label: 'MKV audio non supporté → remux',
	item: item({
		Id: VIDEO_1080_ID,
		Name: 'Harbor Lights',
		Container: 'mkv'
	}),
	response: {
		MediaSources: [
			source({
				Id: 'ms-remux',
				Container: 'mkv',
				SupportsDirectPlay: false,
				SupportsDirectStream: true,
				TranscodingUrl: `/videos/${VIDEO_1080_ID}/master.m3u8?MediaSourceId=ms-remux`,
				TranscodingSubProtocol: 'hls',
				TranscodingContainer: 'ts',
				TranscodingReasons: ['AudioCodecNotSupported'],
				DefaultAudioStreamIndex: 1,
				DefaultSubtitleStreamIndex: null
			})
		],
		PlaySessionId: 'ps-remux'
	},
	expected: {
		mode: 'remux',
		path: `/Videos/${VIDEO_1080_ID}/stream.mkv`,
		query: {
			Static: 'true',
			mediaSourceId: 'ms-remux',
			deviceId: DECISION_DEVICE_ID,
			ApiKey: DECISION_ACCESS_TOKEN
		},
		reasons: ['AudioCodecNotSupported'],
		mediaSourceId: 'ms-remux',
		audioIndex: 1,
		subtitleIndex: null
	}
};

/** Aucune compatibilité : le serveur transcode tout. */
export const TRANSCODE_CASE: FixtureCase = {
	key: 'transcode-video',
	label: 'Codec vidéo non supporté → transcode',
	item: item({
		Id: VIDEO_1080_ID,
		Name: 'Harbor Lights',
		Container: 'mkv'
	}),
	response: {
		MediaSources: [
			source({
				Id: 'ms-transcode',
				Container: 'mkv',
				SupportsDirectPlay: false,
				SupportsDirectStream: false,
				SupportsTranscoding: true,
				TranscodingUrl: `/videos/${VIDEO_1080_ID}/master.m3u8?MediaSourceId=ms-transcode&VideoCodec=h264&AudioCodec=aac`,
				TranscodingSubProtocol: 'hls',
				TranscodingContainer: 'ts',
				TranscodingReasons: ['VideoCodecNotSupported'],
				DefaultAudioStreamIndex: 1,
				DefaultSubtitleStreamIndex: null
			})
		],
		PlaySessionId: 'ps-transcode'
	},
	expected: {
		mode: 'transcode',
		path: `/videos/${VIDEO_1080_ID}/master.m3u8`,
		query: {
			MediaSourceId: 'ms-transcode',
			VideoCodec: 'h264',
			AudioCodec: 'aac'
		},
		reasons: ['VideoCodecNotSupported'],
		mediaSourceId: 'ms-transcode',
		audioIndex: 1,
		subtitleIndex: null
	}
};

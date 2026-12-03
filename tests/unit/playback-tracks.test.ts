import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import { createJellyfinApiClient } from '#lib/api/index.js';
import { createPrefsStore, prefs, type PrefsSyncEntry } from '#lib/prefs/index.js';
import {
	buildDeviceProfile,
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
	type PlaybackDecision,
	type TrackChangeContext
} from '#lib/playback/index.js';
import {
	createReferenceCapabilities,
	REFERENCE_PROFILE_OPTIONS
} from '../fixtures/playback/capabilities';
import {
	DECISION_ACCESS_TOKEN,
	DECISION_BASE_URL,
	DECISION_DEVICE_ID,
	DECISION_USER_ID,
	type MediaSourceWithReasons,
	type PlaybackInfoFixture
} from '../fixtures/playback/decisions';
import { setupJellyfinApi, server } from '../helpers/msw';
import { memoryStorage } from '../helpers/memory-storage';

setupJellyfinApi();

const ITEM_ID = '4a0000000000000000000000000000a1';
const POSITION_TICKS = 120_000_000; // 12 s

/**
 * Source directe : vidéo H.264, audio AAC (index 1, anglais, défaut) et DTS
 * (index 2, français, non supporté par le profil de référence sans `enableDts`),
 * sous-titres EMBED français (3) et EXTERNAL forcé anglais (4).
 */
const AUDIO_SOURCE: MediaSourceWithReasons = {
	Id: 'ms-audio',
	Protocol: 'File',
	Type: 'Default',
	Container: 'mkv',
	ETag: 'etag-audio',
	IsRemote: false,
	SupportsDirectPlay: true,
	SupportsDirectStream: true,
	SupportsTranscoding: true,
	RequiredHttpHeaders: {},
	DefaultAudioStreamIndex: 1,
	DefaultSubtitleStreamIndex: 3,
	RunTimeTicks: 300_000_000,
	MediaStreams: [
		{ Type: 'Video', Index: 0, Codec: 'h264', IsDefault: true },
		{
			Type: 'Audio',
			Index: 1,
			Codec: 'aac',
			Language: 'eng',
			Channels: 2,
			IsDefault: true,
			DisplayTitle: 'English - AAC - Stereo'
		},
		{
			Type: 'Audio',
			Index: 2,
			Codec: 'dts',
			Language: 'fre',
			Channels: 6,
			DisplayTitle: 'Français - DTS - 5.1'
		},
		{
			Type: 'Subtitle',
			Index: 3,
			Codec: 'subrip',
			Language: 'fre',
			IsDefault: true,
			IsTextSubtitleStream: true,
			DeliveryMethod: 'Embed',
			DisplayTitle: 'Français (SRT)'
		},
		{
			Type: 'Subtitle',
			Index: 4,
			Codec: 'subrip',
			Language: 'eng',
			IsForced: true,
			IsExternal: true,
			IsTextSubtitleStream: true,
			DeliveryMethod: 'External',
			DeliveryUrl: `/Videos/${ITEM_ID}/ms-audio/Subtitles/4/Stream.vtt`,
			DisplayTitle: 'English (Forced, External)'
		}
	]
};

const BASE_DECISION: PlaybackDecision = {
	mode: 'direct',
	url: `${DECISION_BASE_URL}/Videos/${ITEM_ID}/stream.mkv?Static=true&mediaSourceId=ms-audio`,
	reasons: [],
	mediaSourceId: 'ms-audio',
	audioIndex: 1,
	subtitleIndex: 3,
	mediaSource: { ...AUDIO_SOURCE, enableDirectPlay: true },
	playSessionId: 'ps-audio'
};

const AUDIO_TRANSCODE_RESPONSE: PlaybackInfoFixture = {
	MediaSources: [
		{
			...AUDIO_SOURCE,
			Id: 'ms-audio-transcode',
			SupportsDirectPlay: false,
			SupportsDirectStream: false,
			SupportsTranscoding: true,
			TranscodingUrl: `/videos/${ITEM_ID}/master.m3u8?MediaSourceId=ms-audio-transcode&VideoCodec=copy&AudioCodec=aac&AudioStreamIndex=2&PlaySessionId=ps-audio`,
			TranscodingSubProtocol: 'hls',
			TranscodingContainer: 'ts',
			TranscodingReasons: ['AudioCodecNotSupported'],
			DefaultAudioStreamIndex: 2
		}
	],
	PlaySessionId: 'ps-audio'
};

const SUBTITLE_TRANSCODE_RESPONSE: PlaybackInfoFixture = {
	MediaSources: [
		{
			...AUDIO_SOURCE,
			Id: 'ms-subtitle-transcode',
			SupportsDirectPlay: false,
			SupportsDirectStream: false,
			SupportsTranscoding: true,
			TranscodingUrl: `/videos/${ITEM_ID}/master.m3u8?MediaSourceId=ms-subtitle-transcode&VideoCodec=copy&AudioCodec=aac&SubtitleStreamIndex=3&SubtitleMethod=Encode&PlaySessionId=ps-audio`,
			TranscodingSubProtocol: 'hls',
			TranscodingContainer: 'ts',
			TranscodingReasons: ['SubtitleCodecNotSupported'],
			DefaultSubtitleStreamIndex: 3
		}
	],
	PlaySessionId: 'ps-audio'
};

function makeItem() {
	return {
		Name: 'Harbor Lights',
		ServerId: '9c8f0e0a1b2c4d3e8f7a6b5c4d3e2f10',
		Id: ITEM_ID,
		Type: 'Movie' as const,
		MediaType: 'Video' as const,
		Container: 'mkv',
		RunTimeTicks: 300_000_000,
		IsFolder: false
	};
}

function profile() {
	return buildDeviceProfile(createReferenceCapabilities(), REFERENCE_PROFILE_OPTIONS);
}

interface Harness {
	readonly client: ReturnType<typeof createJellyfinApiClient>;
	readonly bodies: Array<Record<string, unknown>>;
}

function harness(response: PlaybackInfoFixture): Harness {
	const bodies: Array<Record<string, unknown>> = [];
	const client = createJellyfinApiClient({
		baseUrl: DECISION_BASE_URL,
		accessToken: DECISION_ACCESS_TOKEN,
		deviceInfo: { id: DECISION_DEVICE_ID, name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 }
	});

	server.use(
		http.post(`${DECISION_BASE_URL}/Items/:itemId/PlaybackInfo`, async ({ request }) => {
			bodies.push((await request.json()) as Record<string, unknown>);
			return HttpResponse.json(response);
		})
	);

	return { client, bodies };
}

function trackContext(
	client: TrackChangeContext['client'],
	overrides: Partial<TrackChangeContext> = {},
	decision: PlaybackDecision = BASE_DECISION
): TrackChangeContext {
	return {
		client,
		item: makeItem(),
		userId: DECISION_USER_ID,
		deviceId: DECISION_DEVICE_ID,
		profile: profile(),
		maxStreamingBitrate: 140_000_000,
		decision,
		positionTicks: POSITION_TICKS,
		...overrides
	};
}

function context(
	overrides: Partial<TrackChangeContext> = {},
	decision: PlaybackDecision = BASE_DECISION
): { readonly value: TrackChangeContext; readonly bodies: Array<Record<string, unknown>> } {
	const created = harness(AUDIO_TRANSCODE_RESPONSE);
	return {
		bodies: created.bodies,
		value: trackContext(created.client, overrides, decision)
	};
}

describe('pistes — listes depuis MediaSourceInfo', () => {
	it('liste uniquement les pistes audio, avec DEFAULT/FORCED et langues', () => {
		const tracks = listAudioTracks(AUDIO_SOURCE);

		expect(tracks.map((track) => track.index)).toEqual([1, 2]);
		expect(tracks[0]).toMatchObject({
			index: 1,
			language: 'eng',
			codec: 'aac',
			channels: 2,
			isDefault: true,
			isForced: false
		});
		expect(tracks[1]).toMatchObject({
			index: 2,
			language: 'fre',
			codec: 'dts',
			isDefault: false
		});
	});

	it('liste les sous-titres avec leur mode de livraison', () => {
		const tracks = listSubtitleTracks(AUDIO_SOURCE);

		expect(tracks.map((track) => track.index)).toEqual([3, 4]);
		expect(tracks[0]).toMatchObject({
			index: 3,
			language: 'fre',
			deliveryMethod: 'Embed',
			isExternal: false,
			isDefault: true
		});
		expect(tracks[1]).toMatchObject({
			index: 4,
			language: 'eng',
			deliveryMethod: 'External',
			isExternal: true,
			isForced: true
		});
	});

	it('ignore une source vide', () => {
		expect(listAudioTracks({ MediaStreams: [] })).toEqual([]);
		expect(listSubtitleTracks({ MediaStreams: null })).toEqual([]);
	});
});

describe('pistes — défaut selon les préférences (#18)', () => {
	it('privilégie la langue préférée quand PlayDefaultAudioTrack est faux', () => {
		expect(
			defaultAudioTrackIndex(AUDIO_SOURCE, {
				languagePreference: 'fre',
				playDefaultAudioTrack: false
			})
		).toBe(2);
	});

	it('privilégie le défaut du fichier quand PlayDefaultAudioTrack est vrai', () => {
		expect(
			defaultAudioTrackIndex(AUDIO_SOURCE, {
				languagePreference: 'fre',
				playDefaultAudioTrack: true
			})
		).toBe(1);
	});

	it('retombe sur le défaut serveur sans correspondance de langue', () => {
		expect(
			defaultAudioTrackIndex(AUDIO_SOURCE, {
				languagePreference: 'jpn',
				playDefaultAudioTrack: false
			})
		).toBe(1);
	});

	it('défaut de sous-titre : Always prend la langue, OnlyForced la piste forcée', () => {
		expect(
			defaultSubtitleTrackIndex(AUDIO_SOURCE, {
				mode: 'Always',
				languagePreference: 'fre',
				audioLanguage: 'eng'
			})
		).toBe(3);
		expect(
			defaultSubtitleTrackIndex(AUDIO_SOURCE, {
				mode: 'OnlyForced',
				languagePreference: 'eng',
				audioLanguage: 'eng'
			})
		).toBe(4);
	});
});

describe('pistes — support audio du profil', () => {
	it('AAC est supporté, DTS ne l’est pas avec le profil de référence', () => {
		const deviceProfile = profile();

		expect(isAudioStreamSupported(AUDIO_SOURCE, 1, deviceProfile)).toBe(true);
		expect(isAudioStreamSupported(AUDIO_SOURCE, 2, deviceProfile)).toBe(false);
	});
});

describe('pistes — cycle de la référence', () => {
	it('passe à la piste audio suivante puis revient à la première', () => {
		const tracks = listAudioTracks(AUDIO_SOURCE);

		expect(nextAudioIndex(tracks, 1)).toBe(2);
		expect(nextAudioIndex(tracks, 2)).toBe(1);
	});

	it('cycle les sous-titres, désactivation comprise', () => {
		const tracks = listSubtitleTracks(AUDIO_SOURCE);

		expect(nextSubtitleIndex(tracks, 3)).toBe(4);
		expect(nextSubtitleIndex(tracks, 4)).toBe(-1);
		expect(nextSubtitleIndex(tracks, -1)).toBe(3);
	});
});

describe('changement de piste audio — nouveau PlaybackInfo', () => {
	it('piste non supportée : transcode audio seul, vidéo copiée, position conservée', async () => {
		const { value, bodies } = context();
		const selection = await selectAudioTrack(value, 2);

		expect(bodies).toHaveLength(1);
		expect(bodies[0]).toMatchObject({
			AudioStreamIndex: 2,
			SubtitleStreamIndex: 3,
			StartTimeTicks: POSITION_TICKS,
			MediaSourceId: 'ms-audio',
			AllowVideoStreamCopy: true,
			AllowAudioStreamCopy: false,
			IsPlayback: true
		});

		expect(selection.decision.audioIndex).toBe(2);
		expect(selection.decision.mode).toBe('transcode');
		expect(selection.decision.url).toContain('VideoCodec=copy');
		expect(selection.decision.url).toContain('AudioStreamIndex=2');
		expect(selection).toMatchObject({
			restart: true,
			audioIndex: 2,
			positionTicks: POSITION_TICKS,
			audioTranscoded: true,
			videoCopied: true
		});
		expect(isVideoCopied(selection.decision)).toBe(true);
	});

	it('piste supportée : copie audio autorisée, pas de transcode imposé', async () => {
		const supportedResponse: PlaybackInfoFixture = {
			MediaSources: [
				{
					...AUDIO_SOURCE,
					DefaultAudioStreamIndex: 1
				}
			],
			PlaySessionId: 'ps-audio'
		};
		const created = harness(supportedResponse);
		const selection = await selectAudioTrack(trackContext(created.client), 1);

		expect(created.bodies[0]).toMatchObject({
			AudioStreamIndex: 1,
			StartTimeTicks: POSITION_TICKS,
			AllowVideoStreamCopy: true,
			AllowAudioStreamCopy: true
		});
		expect(selection.decision.audioIndex).toBe(1);
		expect(selection.audioTranscoded).toBe(false);
		expect(selection.restart).toBe(true);
	});

	it('refuse un index audio absent de la source', async () => {
		const { value } = context();

		await expect(selectAudioTrack(value, 99)).rejects.toThrow(/audio/i);
	});
});

describe('changement de sous-titre — pas de redémarrage si inutile', () => {
	it('piste EXTERNAL : appliquée côté client, sans PlaybackInfo', async () => {
		const { value, bodies } = context();
		const selection = await selectSubtitleTrack(value, 4);

		expect(bodies).toHaveLength(0);
		expect(selection).toMatchObject({
			restart: false,
			subtitleIndex: 4,
			positionTicks: POSITION_TICKS
		});
		expect(selection.decision.subtitleIndex).toBe(4);
		expect(selection.decision.mode).toBe('direct');
	});

	it('piste EMBED en lecture directe : appliquée côté client', async () => {
		const { value, bodies } = context(undefined, { ...BASE_DECISION, subtitleIndex: null });
		const selection = await selectSubtitleTrack(value, 3);

		expect(bodies).toHaveLength(0);
		expect(selection.restart).toBe(false);
		expect(selection.decision.subtitleIndex).toBe(3);
	});

	it('piste EMBED en transcode : re-négocie avec SubtitleStreamIndex', async () => {
		const transcodeDecision: PlaybackDecision = {
			...BASE_DECISION,
			mode: 'transcode',
			url: `${DECISION_BASE_URL}/videos/${ITEM_ID}/master.m3u8?VideoCodec=copy&AudioCodec=aac`,
			subtitleIndex: null,
			mediaSource: {
				...AUDIO_SOURCE,
				SupportsDirectPlay: false,
				SupportsDirectStream: false,
				SupportsTranscoding: true,
				TranscodingUrl: `/videos/${ITEM_ID}/master.m3u8?VideoCodec=copy&AudioCodec=aac`,
				TranscodingSubProtocol: 'hls'
			}
		};
		const created = harness(SUBTITLE_TRANSCODE_RESPONSE);
		const selection = await selectSubtitleTrack(
			trackContext(created.client, {}, transcodeDecision),
			3
		);

		expect(created.bodies).toHaveLength(1);
		expect(created.bodies[0]).toMatchObject({
			AudioStreamIndex: 1,
			SubtitleStreamIndex: 3,
			StartTimeTicks: POSITION_TICKS
		});
		expect(selection).toMatchObject({
			restart: true,
			subtitleIndex: 3,
			positionTicks: POSITION_TICKS
		});
		expect(selection.decision.subtitleIndex).toBe(3);
	});

	it('désactiver un sous-titre incrusté (Encode) redémarre avec -1', async () => {
		const burned: PlaybackDecision = {
			...BASE_DECISION,
			mode: 'transcode',
			url: `${DECISION_BASE_URL}/videos/${ITEM_ID}/master.m3u8?SubtitleMethod=Encode`,
			subtitleIndex: 3,
			mediaSource: {
				...AUDIO_SOURCE,
				SupportsDirectPlay: false,
				SupportsDirectStream: false,
				SupportsTranscoding: true,
				TranscodingUrl: `/videos/${ITEM_ID}/master.m3u8?SubtitleMethod=Encode`,
				TranscodingSubProtocol: 'hls'
			}
		};
		const response: PlaybackInfoFixture = {
			MediaSources: [
				{
					...AUDIO_SOURCE,
					SupportsDirectPlay: false,
					SupportsDirectStream: false,
					SupportsTranscoding: true,
					TranscodingUrl: `/videos/${ITEM_ID}/master.m3u8?VideoCodec=copy&AudioCodec=aac`,
					TranscodingSubProtocol: 'hls',
					DefaultSubtitleStreamIndex: -1
				}
			],
			PlaySessionId: 'ps-audio'
		};
		const created = harness(response);
		const selection = await selectSubtitleTrack(
			trackContext(created.client, {}, burned),
			-1
		);

		expect(created.bodies[0]).toMatchObject({ SubtitleStreamIndex: -1 });
		expect(selection.restart).toBe(true);
		expect(selection.decision.subtitleIndex).toBe(-1);
	});
});

describe('préférences de langue — persistance par utilisateur', () => {
	it('écrit les clés de la référence et les relit après hydratation serveur', async () => {
		const pushed: PrefsSyncEntry[] = [];
		const store = createPrefsStore({
			storage: memoryStorage(),
			userId: DECISION_USER_ID,
			sync: { push: (entries) => void pushed.push(...entries) }
		});

		store.set(prefs.audioLanguagePreference, 'fre');
		store.set(prefs.subtitleLanguagePreference, 'eng');
		store.set(prefs.subtitleMode, 'Always');
		await store.flush();

		expect(pushed).toEqual(
			expect.arrayContaining([
				{ name: 'AudioLanguagePreference', target: 'userConfig', value: 'fre' },
				{ name: 'SubtitleLanguagePreference', target: 'userConfig', value: 'eng' },
				{ name: 'SubtitleMode', target: 'userConfig', value: 'Always' }
			])
		);

		const restarted = createPrefsStore({ storage: memoryStorage(), userId: DECISION_USER_ID });
		restarted.hydrateUserConfiguration({
			AudioLanguagePreference: 'fre',
			SubtitleLanguagePreference: 'eng',
			SubtitleMode: 'Always'
		});

		expect(restarted.get(prefs.audioLanguagePreference)).toBe('fre');
		expect(restarted.get(prefs.subtitleLanguagePreference)).toBe('eng');
		expect(restarted.get(prefs.subtitleMode)).toBe('Always');
		expect(
			defaultAudioTrackIndex(AUDIO_SOURCE, {
				languagePreference: restarted.get(prefs.audioLanguagePreference),
				playDefaultAudioTrack: restarted.get(prefs.playDefaultAudioTrack)
			})
		).toBe(2);
		expect(
			defaultSubtitleTrackIndex(AUDIO_SOURCE, {
				mode: restarted.get(prefs.subtitleMode),
				languagePreference: restarted.get(prefs.subtitleLanguagePreference),
				audioLanguage: 'fre'
			})
		).toBe(4);
	});
});

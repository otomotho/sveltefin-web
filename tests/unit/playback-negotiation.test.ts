import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import { createJellyfinApiClient, type ApiTraceEntry } from '#lib/api/index.js';
import { createPrefsStore, prefs } from '#lib/prefs/index.js';
import {
	buildDeviceProfile,
	negotiatePlayback,
	PlaybackNegotiationError,
	readPlaybackQuality
} from '#lib/playback/index.js';
import referenceProfile from '../fixtures/playback/reference-device-profile.json';
import {
	createReferenceCapabilities,
	REFERENCE_PROFILE_OPTIONS
} from '../fixtures/playback/capabilities';
import {
	DECISION_ACCESS_TOKEN,
	DECISION_BASE_URL,
	DECISION_DEVICE_ID,
	DECISION_USER_ID,
	type PlaybackInfoFixture
} from '../fixtures/playback/decisions';
import { setupJellyfinApi, server } from '../helpers/msw';
import { memoryStorage } from '../helpers/memory-storage';

setupJellyfinApi();

const ITEM_ID = '4a000000000000000000000000000001';

const DIRECT_SOURCE = {
	Id: 'ms-direct',
	Protocol: 'File' as const,
	Type: 'Default' as const,
	Container: 'mp4',
	IsRemote: false,
	SupportsDirectPlay: true,
	SupportsDirectStream: true,
	SupportsTranscoding: true,
	MediaStreams: [],
	RequiredHttpHeaders: {},
	DefaultAudioStreamIndex: 1,
	DefaultSubtitleStreamIndex: 2
};

const DIRECT_RESPONSE: PlaybackInfoFixture = {
	MediaSources: [DIRECT_SOURCE],
	PlaySessionId: 'ps-direct'
};

function makeItem() {
	return {
		Name: 'Aurora Drift',
		ServerId: '9c8f0e0a1b2c4d3e8f7a6b5c4d3e2f10',
		Id: ITEM_ID,
		Type: 'Movie' as const,
		MediaType: 'Video' as const,
		Container: 'mp4',
		RunTimeTicks: 300_000_000,
		IsFolder: false
	};
}

interface CapturedRequest {
	readonly url: string;
	readonly body: Record<string, unknown>;
}

function createHarness(response: PlaybackInfoFixture): {
	client: ReturnType<typeof createJellyfinApiClient>;
	traces: ApiTraceEntry[];
	requests: CapturedRequest[];
} {
	const traces: ApiTraceEntry[] = [];
	const requests: CapturedRequest[] = [];
	const client = createJellyfinApiClient({
		baseUrl: DECISION_BASE_URL,
		accessToken: DECISION_ACCESS_TOKEN,
		deviceInfo: { id: DECISION_DEVICE_ID, name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 },
		trace: (entry) => traces.push(entry)
	});

	server.use(
		http.post(`${DECISION_BASE_URL}/Items/:itemId/PlaybackInfo`, async ({ request }) => {
			requests.push({
				url: request.url,
				body: (await request.json()) as Record<string, unknown>
			});
			return HttpResponse.json(response);
		})
	);

	return { client, traces, requests };
}

function profile() {
	return buildDeviceProfile(createReferenceCapabilities(), REFERENCE_PROFILE_OPTIONS);
}

async function negotiate(
	response: PlaybackInfoFixture,
	overrides: Partial<Parameters<typeof negotiatePlayback>[0]> = {}
) {
	const harness = createHarness(response);

	const decision = await negotiatePlayback({
		client: harness.client,
		item: makeItem(),
		userId: DECISION_USER_ID,
		deviceId: DECISION_DEVICE_ID,
		profile: profile(),
		maxStreamingBitrate: 140_000_000,
		...overrides
	});

	return { ...harness, decision };
}

describe('négociation PlaybackInfo — requête envoyée', () => {
	it('envoie le DeviceProfile et les paramètres de la référence', async () => {
		const { requests } = await negotiate(DIRECT_RESPONSE, {
			startTimeTicks: 12_000_000,
			audioStreamIndex: 1,
			subtitleStreamIndex: 2,
			mediaSourceId: 'ms-direct'
		});

		expect(requests).toHaveLength(1);
		const [{ url, body }] = requests;

		expect(new URL(url).pathname).toBe(`/Items/${ITEM_ID}/PlaybackInfo`);
		expect(body.UserId).toBe(DECISION_USER_ID);
		expect(body.StartTimeTicks).toBe(12_000_000);
		expect(body.MaxStreamingBitrate).toBe(140_000_000);
		expect(body.AudioStreamIndex).toBe(1);
		expect(body.SubtitleStreamIndex).toBe(2);
		expect(body.MediaSourceId).toBe('ms-direct');
		expect(body.IsPlayback).toBe(true);
		expect(body.AutoOpenLiveStream).toBe(true);
		expect(body.AlwaysBurnInSubtitleWhenTranscoding).toBe(false);
		expect(body.DeviceProfile).toEqual(referenceProfile);
	});

	it('omet les index absents au lieu d’envoyer null', async () => {
		const { requests } = await negotiate(DIRECT_RESPONSE);

		const body = requests[0].body;
		expect(body).not.toHaveProperty('AudioStreamIndex');
		expect(body).not.toHaveProperty('SubtitleStreamIndex');
		expect(body).not.toHaveProperty('MediaSourceId');
		expect(body).not.toHaveProperty('LiveStreamId');
	});

	it('relaie les préférences de qualité dans MaxStreamingBitrate', async () => {
		const store = createPrefsStore({ storage: memoryStorage(), userId: DECISION_USER_ID });
		store.set(prefs.streamingBitrate('Video', false), 1_500_000);
		store.set(prefs.automaticBitrate('Video', false), false);

		const quality = readPlaybackQuality(store, { mediaType: 'Video', isInNetwork: false });
		expect(quality).toEqual({
			maxStreamingBitrate: 1_500_000,
			enableAutomaticBitrateDetection: false
		});

		const { requests, decision } = await negotiate(
			{
				MediaSources: [
					{
						...DIRECT_SOURCE,
						SupportsDirectPlay: false,
						SupportsDirectStream: false,
						SupportsTranscoding: true,
						TranscodingUrl: `/videos/${ITEM_ID}/master.m3u8?MediaSourceId=ms-direct`,
						TranscodingReasons: ['ContainerBitrateExceedsLimit']
					}
				]
			},
			{ maxStreamingBitrate: quality.maxStreamingBitrate }
		);

		expect(requests[0].body.MaxStreamingBitrate).toBe(1_500_000);
		expect(decision.mode).toBe('transcode');
		expect(decision.reasons).toEqual(['ContainerBitrateExceedsLimit']);
	});

	it('verrouille 150 Mbit/s pour l’audio en réseau local', () => {
		const store = createPrefsStore({ storage: memoryStorage(), userId: DECISION_USER_ID });

		expect(readPlaybackQuality(store, { mediaType: 'Audio', isInNetwork: true })).toEqual({
			maxStreamingBitrate: 150_000_000,
			enableAutomaticBitrateDetection: true
		});
	});
});

describe('négociation PlaybackInfo — refus', () => {
	async function refusalKind(response: PlaybackInfoFixture): Promise<string> {
		try {
			await negotiate(response);
		} catch (error) {
			expect(error).toBeInstanceOf(PlaybackNegotiationError);
			return (error as PlaybackNegotiationError).kind;
		}

		throw new Error('La négociation devait échouer.');
	}

	it('NoCompatibleStream → no-compatible-stream', async () => {
		expect(
			await refusalKind({ MediaSources: [], ErrorCode: 'NoCompatibleStream' })
		).toBe('no-compatible-stream');
	});

	it('NotAllowed → not-allowed', async () => {
		expect(await refusalKind({ MediaSources: [], ErrorCode: 'NotAllowed' })).toBe('not-allowed');
	});

	it('RateLimitExceeded → rate-limit-exceeded', async () => {
		expect(await refusalKind({ MediaSources: [], ErrorCode: 'RateLimitExceeded' })).toBe(
			'rate-limit-exceeded'
		);
	});

	it('aucune MediaSource → no-media-source', async () => {
		expect(await refusalKind({ MediaSources: [] })).toBe('no-media-source');
	});

	it('une source sans aucun mode de lecture → no-media-source', async () => {
		expect(
			await refusalKind({
				MediaSources: [
					{
						...DIRECT_SOURCE,
						SupportsDirectPlay: false,
						SupportsDirectStream: false,
						SupportsTranscoding: false
					}
				]
			})
		).toBe('no-media-source');
	});
});

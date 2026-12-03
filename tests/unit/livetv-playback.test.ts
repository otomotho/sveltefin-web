import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import { createJellyfinApiClient } from '../../src/lib/api/index.js';
import { buildDeviceProfile, negotiatePlayback } from '../../src/lib/playback/index.js';
import { createReferenceCapabilities, REFERENCE_PROFILE_OPTIONS } from '../fixtures/playback/capabilities';
import {
	DECISION_ACCESS_TOKEN,
	DECISION_BASE_URL,
	DECISION_DEVICE_ID,
	DECISION_USER_ID
} from '../fixtures/playback/decisions';
import { server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const CHANNEL_ID = 'c1a2b3c4d5e6f708192a3b4c5d6e7f80';

const CHANNEL = {
	Name: 'Beer Lover TV',
	ServerId: '9c8f0e0a1b2c4d3e8f7a6b5c4d3e2f10',
	Id: CHANNEL_ID,
	Type: 'TvChannel' as const,
	IsFolder: false
};

function createClient() {
	return createJellyfinApiClient({
		baseUrl: DECISION_BASE_URL,
		accessToken: DECISION_ACCESS_TOKEN,
		deviceInfo: { id: DECISION_DEVICE_ID, name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

function profile() {
	return buildDeviceProfile(createReferenceCapabilities(), REFERENCE_PROFILE_OPTIONS);
}

describe('lecture Live TV — négociation existante', () => {
	it('accepte une chaîne sans MediaType et renvoie la décision HLS du direct', async () => {
		server.use(
			http.post(`${DECISION_BASE_URL}/Items/${CHANNEL_ID}/PlaybackInfo`, () =>
				HttpResponse.json({
					MediaSources: [
						{
							Id: 'ms-live',
							Protocol: 'Http',
							Type: 'Default',
							Container: 'ts',
							IsRemote: false,
							SupportsDirectPlay: false,
							SupportsDirectStream: false,
							SupportsTranscoding: true,
							TranscodingUrl: `/videos/${CHANNEL_ID}/master.m3u8?MediaSourceId=ms-live`,
							TranscodingSubProtocol: 'hls',
							LiveStreamId: 'live-stream-1',
							MediaStreams: []
						}
					],
					PlaySessionId: 'ps-live'
				})
			)
		);

		const decision = await negotiatePlayback({
			client: createClient(),
			item: CHANNEL,
			userId: DECISION_USER_ID,
			deviceId: DECISION_DEVICE_ID,
			profile: profile(),
			maxStreamingBitrate: 140_000_000
		});

		expect(decision.mode).toBe('transcode');
		expect(decision.mimeType).toBe('application/x-mpegURL');
		expect(decision.url).toBe(
			`${DECISION_BASE_URL}/videos/${CHANNEL_ID}/master.m3u8?MediaSourceId=ms-live`
		);
		expect(decision.mediaSourceId).toBe('ms-live');
		expect(decision.mediaSource.LiveStreamId).toBe('live-stream-1');
	});
});

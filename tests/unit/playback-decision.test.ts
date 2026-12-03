import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import {
	createJellyfinApiClient,
	type ApiTraceEntry
} from '#lib/api/index.js';
import {
	buildDeviceProfile,
	negotiatePlayback,
	PlaybackNegotiationError,
	type PlaybackDecision
} from '#lib/playback/index.js';
import {
	DECISION_ACCESS_TOKEN,
	DECISION_AUDIO_PLAY_SESSION_ID,
	DECISION_BASE_URL,
	DECISION_DEVICE_ID,
	DECISION_USER_ID,
	FIXTURE_CASES,
	PGS_SUBTITLE_CASE,
	REMUX_CASE,
	TRANSCODE_CASE,
	type FixtureCase,
	type PlaybackInfoFixture
} from '../fixtures/playback/decisions';
import {
	createReferenceCapabilities,
	REFERENCE_PROFILE_OPTIONS
} from '../fixtures/playback/capabilities';
import { setupJellyfinApi, server } from '../helpers/msw';

setupJellyfinApi();

interface Harness {
	readonly client: ReturnType<typeof createJellyfinApiClient>;
	readonly traces: ApiTraceEntry[];
}

function createHarness(): Harness {
	const traces: ApiTraceEntry[] = [];
	const client = createJellyfinApiClient({
		baseUrl: DECISION_BASE_URL,
		accessToken: DECISION_ACCESS_TOKEN,
		deviceInfo: { id: DECISION_DEVICE_ID, name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 },
		trace: (entry) => traces.push(entry)
	});

	return { client, traces };
}

function stubPlaybackInfo(itemId: string, response: PlaybackInfoFixture): void {
	server.use(
		http.post(`${DECISION_BASE_URL}/Items/:itemId/PlaybackInfo`, ({ params }) => {
			if (params.itemId !== itemId) return undefined;
			return HttpResponse.json(response);
		})
	);
}

function decisionView(decision: PlaybackDecision) {
	const url = new URL(decision.url);

	return {
		mode: decision.mode,
		path: url.pathname,
		query: Object.fromEntries(url.searchParams),
		reasons: decision.reasons,
		mediaSourceId: decision.mediaSourceId,
		audioIndex: decision.audioIndex,
		subtitleIndex: decision.subtitleIndex
	};
}

async function negotiate(itemId: string, testCase: FixtureCase) {
	const { client, traces } = createHarness();
	const profile = buildDeviceProfile(createReferenceCapabilities(), REFERENCE_PROFILE_OPTIONS);

	if (testCase.response) stubPlaybackInfo(itemId, testCase.response);

	const decision = await negotiatePlayback({
		client,
		item: testCase.item,
		userId: DECISION_USER_ID,
		deviceId: DECISION_DEVICE_ID,
		profile,
		maxStreamingBitrate: 140_000_000,
		audioPlaySessionId: DECISION_AUDIO_PLAY_SESSION_ID,
		supportsRemoteAudio: true,
		alwaysBurnInSubtitleWhenTranscoding: false
	});

	return { decision, traces };
}

describe('décision de lecture — table des 6 fixtures de qa/', () => {
	for (const testCase of FIXTURE_CASES) {
		it(`${testCase.key} — ${testCase.label}`, async () => {
			if ('error' in testCase.expected) {
				const { client, traces } = createHarness();
				const profile = buildDeviceProfile(
					createReferenceCapabilities(),
					REFERENCE_PROFILE_OPTIONS
				);

				let caught: unknown;
				try {
					await negotiatePlayback({
						client,
						item: testCase.item,
						userId: DECISION_USER_ID,
						deviceId: DECISION_DEVICE_ID,
						profile,
						maxStreamingBitrate: 140_000_000
					});
				} catch (error) {
					caught = error;
				}

				expect(caught).toBeInstanceOf(PlaybackNegotiationError);
				expect((caught as PlaybackNegotiationError).kind).toBe(testCase.expected.error);
				expect(traces).toHaveLength(0);
				return;
			}

			const { decision, traces } = await negotiate(testCase.item.Id!, testCase);

			expect(decisionView(decision)).toEqual(testCase.expected);
			if (testCase.response === null) {
				expect(traces).toHaveLength(0);
			} else {
				expect(traces.map((entry) => `${entry.method} ${entry.path}`)).toEqual([
					`POST /Items/${testCase.item.Id}/PlaybackInfo`
				]);
			}
		});
	}
});

describe('décision de lecture — variantes de transcode', () => {
	it('4K HEVC + sous-titre PGS force le transcode et expose la raison serveur', async () => {
		const { decision } = await negotiate(PGS_SUBTITLE_CASE.item.Id!, PGS_SUBTITLE_CASE);

		expect(decisionView(decision)).toEqual(PGS_SUBTITLE_CASE.expected);
		expect(decision.mode).toBe('transcode');
		expect(decision.reasons).toContain('SubtitleCodecNotSupported');
	});

	it('un MKV supporté en direct stream reste remux (URL statique, pas HLS)', async () => {
		const { decision } = await negotiate(REMUX_CASE.item.Id!, REMUX_CASE);

		expect(decisionView(decision)).toEqual(REMUX_CASE.expected);
		expect(decision.mode).toBe('remux');
	});

	it('un codec vidéo non supporté bascule sur TranscodingUrl', async () => {
		const { decision } = await negotiate(TRANSCODE_CASE.item.Id!, TRANSCODE_CASE);

		expect(decisionView(decision)).toEqual(TRANSCODE_CASE.expected);
		expect(decision.mode).toBe('transcode');
	});
});

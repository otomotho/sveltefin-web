import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import {
	HlsRecoveryController,
	REFERENCE_HLS,
	buildHlsConfig,
	resolveHlsPlayback,
	shouldUseHlsJs,
	type HlsBrowserFlags
} from '../../src/lib/playback/hls.js';
import type { PlaybackDecision } from '../../src/lib/playback/index.js';

interface ReferenceEntry {
	readonly value: unknown;
	readonly line: number;
	readonly file: string;
	readonly label: string;
}

interface ReferenceFixture {
	readonly source: { readonly repository: string; readonly revision: string };
	readonly defaults: Record<'lowLatencyMode' | 'backBufferLength' | 'liveBackBufferLength', ReferenceEntry>;
	readonly buffer: Record<
		'maxBufferLength' | 'highBitrateMaxBufferLength' | 'highBitrateThreshold',
		ReferenceEntry
	>;
	readonly manifestLoadingTimeOut: ReferenceEntry;
	readonly videoPreference: { readonly preferHDR: ReferenceEntry };
	readonly recovery: { readonly windowMs: ReferenceEntry };
	readonly startPosition: { readonly divisor: ReferenceEntry };
}

const reference = JSON.parse(
	readFileSync(
		fileURLToPath(new URL('../fixtures/playback/hls-reference.json', import.meta.url)),
		'utf8'
	)
) as ReferenceFixture;

function browser(overrides: Partial<HlsBrowserFlags> = {}): HlsBrowserFlags {
	return {
		chrome: true,
		hasMediaSource: true,
		canPlayNativeHls: false,
		...overrides
	};
}

function decision(overrides: Partial<PlaybackDecision> = {}): PlaybackDecision {
	return {
		mode: 'transcode',
		url: 'http://jellyfin.test/videos/movie-1/master.m3u8?MediaSourceId=ms-1&ApiKey=secret',
		reasons: ['VideoCodecNotSupported'],
		mediaSourceId: 'ms-1',
		audioIndex: 1,
		subtitleIndex: null,
		mediaSource: {
			Id: 'ms-1',
			Container: 'mp4',
			SupportsTranscoding: true,
			TranscodingSubProtocol: 'hls',
			TranscodingContainer: 'ts',
			RunTimeTicks: 30_000_000,
			MediaStreams: []
		},
		mimeType: 'application/x-mpegURL',
		...overrides
	};
}

describe('configuration hls.js — valeurs de jellyfin-web@6d967b1', () => {
	it('compare chaque constante à la fixture extraite du fichier cité', () => {
		expect(reference.source.repository).toBe('jellyfin/jellyfin-web');
		expect(reference.source.revision).toBe('6d967b1');

		expect({
			lowLatencyMode: reference.defaults.lowLatencyMode.value,
			backBufferLength: reference.defaults.backBufferLength.value,
			liveBackBufferLength: reference.defaults.liveBackBufferLength.value,
			maxBufferLength: reference.buffer.maxBufferLength.value,
			highBitrateMaxBufferLength: reference.buffer.highBitrateMaxBufferLength.value,
			highBitrateThreshold: reference.buffer.highBitrateThreshold.value,
			manifestLoadingTimeOut: reference.manifestLoadingTimeOut.value,
			preferHdr: reference.videoPreference.preferHDR.value,
			mediaRecoveryWindowMs: reference.recovery.windowMs.value,
			ticksPerSecond: reference.startPosition.divisor.value
		}).toEqual({
			lowLatencyMode: REFERENCE_HLS.lowLatencyMode,
			backBufferLength: REFERENCE_HLS.backBufferLength === Infinity ? 'Infinity' : REFERENCE_HLS.backBufferLength,
			liveBackBufferLength: REFERENCE_HLS.liveBackBufferLength,
			maxBufferLength: REFERENCE_HLS.maxBufferLength,
			highBitrateMaxBufferLength: REFERENCE_HLS.highBitrateMaxBufferLength,
			highBitrateThreshold: REFERENCE_HLS.highBitrateThreshold,
			manifestLoadingTimeOut: REFERENCE_HLS.manifestLoadingTimeOut,
			preferHdr: REFERENCE_HLS.preferHdr,
			mediaRecoveryWindowMs: REFERENCE_HLS.mediaRecoveryWindowMs,
			ticksPerSecond: REFERENCE_HLS.ticksPerSecond
		});
	});

	it('construit la config VOD par défaut avec le buffer de 30 s', () => {
		const config = buildHlsConfig({
			startPositionTicks: 12_500_000,
			maxStreamingBitrate: 1_500_000,
			browser: browser()
		});

		expect(config.startPosition).toBe(1.25);
		expect(config.manifestLoadingTimeOut).toBe(20000);
		expect(config.maxBufferLength).toBe(30);
		expect(config.maxMaxBufferLength).toBe(30);
		expect(config.videoPreference).toEqual({ preferHDR: true });
		expect(config.lowLatencyMode).toBe(false);
		expect(config.backBufferLength).toBe(Infinity);
		expect(config.liveBackBufferLength).toBe(90);
	});

	it('réduit le buffer à 6 s au-dessus de 25 Mbit/s sur Chromium et Firefox', () => {
		for (const flags of [
			browser({ chrome: true }),
			browser({ chrome: false, edgeChromium: true }),
			browser({ chrome: false, firefox: true })
		]) {
			const config = buildHlsConfig({ maxStreamingBitrate: 25_000_000, browser: flags });
			expect(config.maxBufferLength).toBe(6);
			expect(config.maxMaxBufferLength).toBe(6);
		}

		expect(
			buildHlsConfig({ maxStreamingBitrate: 24_999_999, browser: browser() }).maxBufferLength
		).toBe(30);
		// Safari et mobile ne suivent pas cette règle de la référence.
		expect(
			buildHlsConfig({
				maxStreamingBitrate: 80_000_000,
				browser: browser({ chrome: false, safari: true })
			}).maxBufferLength
		).toBe(30);
	});

	it('pose withCredentials depuis xhrSetup, comme la référence', () => {
		const config = buildHlsConfig({ withCredentials: true, browser: browser() });
		const xhr = { withCredentials: false };
		config.xhrSetup(xhr);
		expect(xhr.withCredentials).toBe(true);
	});
});

describe('choix hls.js ou HLS natif — enableHlsJsPlayerForCodecs', () => {
	it('utilise hls.js sur Chromium même quand le HLS natif existe', () => {
		expect(
			shouldUseHlsJs({
				browser: browser({ canPlayNativeHls: true }),
				mediaSource: { RunTimeTicks: 30_000_000 },
				mediaType: 'Video'
			})
		).toBe(true);
	});

	it('laisse Safari lire la VOD en HLS natif', () => {
		expect(
			shouldUseHlsJs({
				browser: browser({ chrome: false, safari: true, canPlayNativeHls: true }),
				mediaSource: { RunTimeTicks: 30_000_000 },
				mediaType: 'Video'
			})
		).toBe(false);
	});

	it('force hls.js sur Safari pour un flux VP9', () => {
		expect(
			shouldUseHlsJs({
				browser: browser({ chrome: false, safari: true, canPlayNativeHls: true }),
				mediaSource: {
					RunTimeTicks: 30_000_000,
					MediaStreams: [{ Codec: 'vp9' }]
				},
				mediaType: 'Video'
			})
		).toBe(true);
	});

	it('garde le natif sur iOS, Tizen et webOS', () => {
		for (const flags of [
			browser({ chrome: false, ios: true, canPlayNativeHls: true }),
			browser({ chrome: false, tizen: true, canPlayNativeHls: true }),
			browser({ chrome: false, web0s: true, canPlayNativeHls: true })
		]) {
			expect(
				shouldUseHlsJs({
					browser: flags,
					mediaSource: { RunTimeTicks: 0 },
					mediaType: 'Video'
				})
			).toBe(false);
		}
	});

	it('refuse hls.js sans MediaSource', () => {
		expect(
			shouldUseHlsJs({
				browser: browser({ hasMediaSource: false }),
				mediaSource: { RunTimeTicks: 30_000_000 },
				mediaType: 'Video'
			})
		).toBe(false);
	});
});

describe('résolution HLS de la décision de lecture', () => {
	it('accepte une TranscodingUrl HLS et ajoute la reprise #t=', () => {
		const plan = resolveHlsPlayback(decision(), {
			startPositionTicks: 12_500_000,
			maxStreamingBitrate: 140_000_000,
			browser: browser()
		});

		expect(plan.status).toBe('ready');
		if (plan.status !== 'ready') return;
		expect(plan.source.isHls).toBe(true);
		expect(plan.source.strategy).toBe('hlsjs');
		expect(plan.source.src).toBe(`${decision().url}#t=1.25`);
		expect(plan.source.type).toBe('application/x-mpegURL');
		expect(plan.source.resumedAt).toBe(1.25);
		expect(plan.config.maxBufferLength).toBe(6);
	});

	it('bascule en natif quand hls.js n’est pas utilisable', () => {
		const plan = resolveHlsPlayback(decision(), {
			browser: browser({ hasMediaSource: false })
		});

		expect(plan.status).toBe('ready');
		if (plan.status !== 'ready') return;
		expect(plan.source.strategy).toBe('native');
	});

	it('traite un transcode progressif comme une source native', () => {
		const plan = resolveHlsPlayback(
			decision({
				url: 'http://jellyfin.test/videos/movie-1/stream.ts?Static=false',
				mimeType: 'video/mp2t',
				mediaSource: {
					Id: 'ms-1',
					Container: 'mkv',
					SupportsTranscoding: true,
					TranscodingSubProtocol: 'http',
					TranscodingContainer: 'ts',
					MediaStreams: []
				}
			}),
			{ browser: browser() }
		);

		expect(plan.status).toBe('ready');
		if (plan.status !== 'ready') return;
		expect(plan.source.isHls).toBe(false);
		expect(plan.source.strategy).toBe('native');
	});

	it('refuse une décision non transcode ou sans URL', () => {
		const direct = resolveHlsPlayback(decision({ mode: 'direct' }), { browser: browser() });
		expect(direct.status).toBe('unavailable');
		if (direct.status === 'unavailable') expect(direct.reason).toBe('not-transcode');

		const empty = resolveHlsPlayback(decision({ url: '  ' }), { browser: browser() });
		expect(empty.status).toBe('unavailable');
		if (empty.status === 'unavailable') expect(empty.reason).toBe('no-source');
	});
});

describe('reprise bornée des erreurs hls.js', () => {
	it('ne réagit pas à une erreur non fatale', () => {
		const controller = new HlsRecoveryController();
		expect(controller.next({ type: 'networkError', fatal: false }, 0)).toBe('ignore');
	});

	it('échoue immédiatement sur une réponse HTTP >= 400', () => {
		const controller = new HlsRecoveryController();
		expect(
			controller.next({ type: 'networkError', fatal: true, responseCode: 404 }, 0)
		).toBe('fail-server');
	});

	it('échoue sur une erreur réseau CORS (code 0)', () => {
		const controller = new HlsRecoveryController();
		expect(controller.next({ type: 'networkError', fatal: true, responseCode: 0 }, 0)).toBe(
			'fail-network'
		);
	});

	it('borne les reprises réseau puis échoue', () => {
		const controller = new HlsRecoveryController({ maxNetworkRecoveries: 2 });
		expect(controller.next({ type: 'networkError', fatal: true }, 0)).toBe('start-load');
		expect(controller.next({ type: 'networkError', fatal: true }, 1)).toBe('start-load');
		expect(controller.next({ type: 'networkError', fatal: true }, 2)).toBe('fail');
	});

	it('reprend une erreur média, puis tente le swap audio, puis échoue', () => {
		const controller = new HlsRecoveryController({ windowMs: 3000 });
		expect(controller.next({ type: 'mediaError', fatal: true }, 0)).toBe('recover-media');
		expect(controller.next({ type: 'mediaError', fatal: true }, 10)).toBe('swap-codec-recover');
		expect(controller.next({ type: 'mediaError', fatal: true }, 20)).toBe('fail');
	});

	it('réouvre une fenêtre de reprise après 3 s mais reste borné', () => {
		const controller = new HlsRecoveryController({
			windowMs: 3000,
			maxMediaRecoveries: 3
		});
		expect(controller.next({ type: 'mediaError', fatal: true }, 0)).toBe('recover-media');
		expect(controller.next({ type: 'mediaError', fatal: true }, 10)).toBe('swap-codec-recover');
		expect(controller.next({ type: 'mediaError', fatal: true }, 4000)).toBe('recover-media');
		expect(controller.next({ type: 'mediaError', fatal: true }, 4010)).toBe('fail');
	});

	it('échoue sur une erreur fatale inconnue et se réinitialise', () => {
		const controller = new HlsRecoveryController({ maxNetworkRecoveries: 1 });
		expect(controller.next({ type: 'otherError', fatal: true }, 0)).toBe('fail');
		controller.reset();
		expect(controller.next({ type: 'networkError', fatal: true }, 0)).toBe('start-load');
	});
});

import { describe, expect, it } from 'bun:test';

import {
	resolveDirectPlayback,
	ticksToSeconds,
	type DirectPlaybackResolution
} from '../../src/lib/playback/direct.js';
import type { PlaybackDecision } from '../../src/lib/playback/index.js';

const BASE_URL = 'http://jellyfin.test';

function decision(overrides: Partial<PlaybackDecision> = {}): PlaybackDecision {
	return {
		mode: 'direct',
		url: `${BASE_URL}/Videos/movie-1/stream.mp4?Static=true&mediaSourceId=ms-1`,
		reasons: [],
		mediaSourceId: 'ms-1',
		audioIndex: 1,
		subtitleIndex: null,
		mediaSource: {
			Id: 'ms-1',
			Container: 'mp4',
			SupportsDirectPlay: true,
			SupportsDirectStream: true,
			MediaStreams: []
		},
		mimeType: 'video/mp4',
		...overrides
	};
}

function ready(resolution: DirectPlaybackResolution) {
	if (resolution.status !== 'ready') {
		throw new Error(`décision inattendue : ${resolution.status}`);
	}
	return resolution.source;
}

describe('direct play et direct stream — résolution du lecteur', () => {
	it('rend la source directe telle quelle, avec son type MIME', () => {
		const source = ready(resolveDirectPlayback(decision()));

		expect(source.mode).toBe('direct');
		expect(source.src).toBe(decision().url);
		expect(source.type).toBe('video/mp4');
		expect(source.resumedAt).toBe(0);
	});

	it('conserve une URL de remux avec Static=true', () => {
		const remux = decision({
			mode: 'remux',
			url: `${BASE_URL}/Videos/movie-1/stream.mkv?Static=true&mediaSourceId=ms-2`,
			mediaSourceId: 'ms-2',
			mimeType: 'video/x-matroska',
			mediaSource: {
				Id: 'ms-2',
				Container: 'mkv',
				SupportsDirectPlay: false,
				SupportsDirectStream: true,
				MediaStreams: []
			}
		});

		const source = ready(resolveDirectPlayback(remux));

		expect(source.mode).toBe('remux');
		expect(source.src).toContain('Static=true');
		expect(source.type).toBe('video/x-matroska');
	});

	it('convertit la position de reprise des ticks en secondes', () => {
		const source = ready(resolveDirectPlayback(decision(), { startPositionTicks: 12_500_000 }));

		expect(source.resumedAt).toBe(1.25);
		expect(ticksToSeconds(33_619_200_000)).toBe(3361.92);
		expect(ticksToSeconds(undefined)).toBe(0);
		expect(ticksToSeconds(-5)).toBe(0);
	});

	it('refuse une décision transcode sans produire de source', () => {
		const transcode = decision({
			mode: 'transcode',
			url: `${BASE_URL}/Videos/movie-1/master.m3u8?api_key=secret`,
			reasons: ['ContainerNotSupported', 'VideoCodecNotSupported'],
			mimeType: 'application/x-mpegURL'
		});

		const resolution = resolveDirectPlayback(transcode, { startPositionTicks: 10_000_000 });

		expect(resolution.status).toBe('unavailable');
		if (resolution.status !== 'unavailable') return;
		expect(resolution.reason).toBe('transcode');
		expect(resolution.mode).toBe('transcode');
		expect(resolution.reasons).toEqual(['ContainerNotSupported', 'VideoCodecNotSupported']);
	});

	it('refuse une décision directe sans URL plutôt que de monter un lecteur vide', () => {
		const resolution = resolveDirectPlayback(decision({ url: '   ' }));

		expect(resolution.status).toBe('unavailable');
		if (resolution.status !== 'unavailable') return;
		expect(resolution.reason).toBe('no-source');
	});
});

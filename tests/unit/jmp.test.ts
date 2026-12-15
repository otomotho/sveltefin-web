import { describe, expect, it, mock } from 'bun:test';

import type { BaseItemDto } from '../../src/lib/api/index.js';
import type { PlaybackDecision } from '../../src/lib/playback/decision.js';
import {
	JmpMediaElement,
	readJmpBridge,
	relativeTrackIndex,
	type JmpPlayerApi,
	type JmpSignal
} from '../../src/lib/playback/jmp.js';

function signal(): JmpSignal & { emit: (...args: unknown[]) => void } {
	let callback: ((...args: unknown[]) => void) | null = null;
	return {
		connect(handler) {
			callback = handler as (...args: unknown[]) => void;
		},
		disconnect() {
			callback = null;
		},
		emit(...args) {
			callback?.(...args);
		}
	};
}

function player(legacy = false): JmpPlayerApi & {
	signals: Record<string, ReturnType<typeof signal>>;
	loads: unknown[][];
} {
	const signals = {
		playing: signal(),
		paused: signal(),
		positionUpdate: signal(),
		updateDuration: signal(),
		finished: signal(),
		error: signal(),
		...(legacy
			? {}
			: { buffering: signal(), bufferedRangesUpdated: signal() })
	};
	const loads: unknown[][] = [];
	const api = {
		signals,
		loads,
		load: mock((...args: unknown[]) => loads.push(args)),
		stop: mock(() => undefined),
		play: mock(() => undefined),
		pause: mock(() => undefined),
		seekTo: mock(() => undefined),
		getPosition: mock(() => 0),
		getDuration: mock(() => 0),
		setVolume: mock(() => undefined),
		setMuted: mock(() => undefined),
		setPlaybackRate: mock(() => undefined),
		setVideoRectangle: mock(() => undefined),
		setSubtitleStream: mock(() => undefined),
		setAudioStream: mock(() => undefined),
		setSubtitleDelay: mock(() => undefined),
		...signals
	};
	return api as unknown as JmpPlayerApi & typeof api;
}

function decision(overrides: Partial<PlaybackDecision> = {}): PlaybackDecision {
	return {
		mode: 'remux',
		url: 'https://jellyfin.test/Videos/movie-1/stream.mkv?Static=true',
		reasons: [],
		mediaSourceId: 'ms-1',
		audioIndex: 1,
		subtitleIndex: 3,
		mediaSource: {
			Id: 'ms-1',
			MediaStreams: [
				{ Index: 0, Type: 'Video', Codec: 'hevc' },
				{ Index: 1, Type: 'Audio', Codec: 'eac3' },
				{ Index: 2, Type: 'Audio', Codec: 'aac' },
				{ Index: 3, Type: 'Subtitle', Codec: 'subrip', DeliveryMethod: 'Embed' },
				{ Index: 4, Type: 'Subtitle', Codec: 'subrip', DeliveryMethod: 'External', DeliveryUrl: '/Videos/movie-1/ms-1/Subtitles/4/0/Stream.vtt' }
			]
		},
		...overrides
	} as PlaybackDecision;
}

const item: BaseItemDto = { Id: 'movie-1', Name: 'Harbor Lights', Type: 'Movie' };

const jmpProfile = {
	TranscodingProfiles: [{ Type: 'Video', Container: 'ts', Protocol: 'hls', VideoCodec: 'h264' }],
	DirectPlayProfiles: [{ Type: 'Video' }]
};

function jmpScope(overrides: Record<string, unknown> = {}) {
	const api = {
		player: player(),
		input: { executeActions: mock(() => undefined) }
	};
	return {
		api,
		NativeShell: {
			AppHost: {
				getDeviceProfile: () => jmpProfile,
				supports: () => true
			}
		},
		apiPromise: Promise.resolve(api),
		jmpInfo: { settings: { main: { fullscreen: false } } },
		...overrides
	};
}

describe('pont JMP', () => {
	it('reste inactif dans un navigateur sans NativeShell', () => {
		expect(readJmpBridge({} as never)).toBeNull();
	});

	it('ignore un NativeShell sans pont api (TV, client Android)', () => {
		expect(
			readJmpBridge({ NativeShell: { AppHost: { getDeviceProfile: () => jmpProfile } } } as never)
		).toBeNull();
	});

	it('expose le profil mpv et le lecteur', async () => {
		const scope = jmpScope();
		const bridge = readJmpBridge(scope as never);

		expect(bridge).not.toBeNull();
		expect(bridge?.deviceProfile).toBe(jmpProfile as never);
		expect(bridge?.isFullscreen()).toBe(false);
		expect(await bridge?.player).toBe(scope.api.player as never);

		bridge?.toggleFullscreen();
		expect(scope.api.input.executeActions).toHaveBeenCalledWith(['host:fullscreen']);
	});

	it('calcule les index relatifs des pistes comme le plugin JMP', () => {
		const streams = decision().mediaSource.MediaStreams ?? [];
		expect(relativeTrackIndex(streams, 2, 'Audio')).toBe(2);
		expect(relativeTrackIndex(streams, 1, 'Audio')).toBe(1);
		expect(relativeTrackIndex(streams, 3, 'Subtitle')).toBe(1);
		expect(relativeTrackIndex(streams, 99, 'Subtitle')).toBeNull();
	});
});

describe('façade média mpv', () => {
	it('charge le flux en millisecondes avec les pistes mappées', () => {
		const api = player();
		const element = new JmpMediaElement(api);

		element.load({ decision: decision(), item, startPositionTicks: 12_000_000, autoplay: true });

		expect(api.loads).toHaveLength(1);
		const [url, options, metadata, audio, subtitle] = api.loads[0]!;
		expect(url).toBe(decision().url);
		expect(options).toEqual({ startMilliseconds: 1200, autoplay: true });
		expect(metadata).toMatchObject({ type: 'video', metadata: item });
		expect(audio).toBe('#1');
		// Sous-titre embarqué : index relatif (la première piste de sous-titres).
		expect(subtitle).toBe('#1');
	});

	it('transmet une URL de sous-titre externe quand le serveur la fournit', () => {
		const api = player();
		const element = new JmpMediaElement(api);
		element.load({ decision: decision({ subtitleIndex: 4 }), item });

		expect(api.loads[0]![4]).toBe(
			'#,/Videos/movie-1/ms-1/Subtitles/4/0/Stream.vtt'
		);
	});

	it('force la piste 1 sur un transcode (une seule piste dans le flux)', () => {
		const api = player();
		const element = new JmpMediaElement(api);
		element.load({ decision: decision({ mode: 'transcode', audioIndex: 2 }), item });

		expect(api.loads[0]![3]).toBe('#1');
	});

	it('bascule les pistes à chaud sans recharger le flux', () => {
		const api = player();
		const element = new JmpMediaElement(api);
		element.load({ decision: decision(), item });

		// Même piste : aucune commande inutile.
		element.updateTracks(decision());
		expect(api.setAudioStream).not.toHaveBeenCalled();
		expect(api.setSubtitleStream).not.toHaveBeenCalled();

		element.updateTracks(decision({ subtitleIndex: -1 }));
		expect(api.setSubtitleStream).toHaveBeenCalledWith('');

		element.updateTracks(decision({ audioIndex: 2, subtitleIndex: 3 }));
		expect(api.setAudioStream).toHaveBeenCalledWith('#2');
	});

	it('applique le décalage des sous-titres en millisecondes', () => {
		const api = player();
		const element = new JmpMediaElement(api);
		element.setSubtitleDelay(0.5);

		expect(api.setSubtitleDelay).toHaveBeenCalledWith(500);
	});

	it('convertit les signaux mpv (ms) en événements DOM (s)', () => {
		const api = player();
		const element = new JmpMediaElement(api);
		const timeupdate = mock(() => undefined);
		const durationchange = mock(() => undefined);
		element.addEventListener('timeupdate', timeupdate);
		element.addEventListener('durationchange', durationchange);

		api.signals.positionUpdate.emit(1500);
		api.signals.updateDuration.emit(5_400_000);

		expect(element.currentTime).toBe(1.5);
		expect(element.duration).toBe(5400);
		expect(timeupdate).toHaveBeenCalledTimes(1);
		expect(durationchange).toHaveBeenCalledTimes(1);
	});

	it('ramène les plages de buffer (ticks Jellyfin) en secondes', () => {
		const api = player();
		const element = new JmpMediaElement(api);

		api.signals.bufferedRangesUpdated.emit([
			{ start: 0, end: 120_000_000 },
			{ start: 300_000_000, end: 360_000_000 }
		]);

		expect(element.buffered.length).toBe(2);
		expect(element.buffered.end(0)).toBe(12);
		expect(element.buffered.start(1)).toBe(30);
		expect(element.buffered.end(1)).toBe(36);
	});

	it('fonctionne avec JMP 1.12, sans buffering ni bufferedRangesUpdated', () => {
		// La 1.12 (Qt 5, Windows/macOS) n'expose pas ces deux signaux : le pont ne
		// doit pas lever avant d'appeler load() (écran noir, 0:00).
		const api = player(true);
		const element = new JmpMediaElement(api);
		element.load({ decision: decision(), item });

		expect(api.loads).toHaveLength(1);
		expect(api.loads[0]![3]).toBe('#1');
		api.signals.playing.emit();
		expect(element.paused).toBe(false);
	});

	it('désactive les sous-titres encodés dans la vidéo (DeliveryMethod Encode)', () => {
		const api = player();
		const element = new JmpMediaElement(api);
		const encoded = decision({
			subtitleIndex: 3,
			mediaSource: {
				Id: 'ms-1',
				MediaStreams: [
					{ Index: 0, Type: 'Video', Codec: 'hevc' },
					{ Index: 3, Type: 'Subtitle', Codec: 'dvdsub', DeliveryMethod: 'Encode' }
				]
			}
		});
		element.load({ decision: encoded, item });

		expect(api.loads[0]![4]).toBe('');
	});

	it('convertit les commandes DOM vers les unités mpv', () => {
		const api = player();
		const element = new JmpMediaElement(api);

		element.currentTime = 12.5;
		element.volume = 0.5;
		element.muted = true;
		element.playbackRate = 1.5;
		element.play();
		element.pause();
		element.stop();

		expect(api.seekTo).toHaveBeenCalledWith(12_500);
		expect(api.setVolume).toHaveBeenCalledWith(50);
		expect(api.setMuted).toHaveBeenCalledWith(true);
		expect(api.setPlaybackRate).toHaveBeenCalledWith(1500);
		expect(api.play).toHaveBeenCalledTimes(1);
		expect(api.pause).toHaveBeenCalledTimes(1);
		expect(api.stop).toHaveBeenCalledTimes(1);
		expect(api.setVideoRectangle).toHaveBeenCalledWith(-1, 0, 0, 0);
	});
});

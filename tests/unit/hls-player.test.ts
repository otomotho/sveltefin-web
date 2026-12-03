import { describe, expect, it } from 'bun:test';
import { fireEvent, waitFor } from '@testing-library/svelte';

import HlsPlayer from '../../src/lib/playback/HlsPlayer.svelte';
import type { PlaybackDecision } from '../../src/lib/playback/index.js';
import { createReferenceCapabilities } from '../fixtures/playback/capabilities.js';
import { renderWithProviders } from '../helpers/render';

const HLS_URL =
	'http://jellyfin.test/videos/movie-1/master.m3u8?MediaSourceId=ms-1&VideoCodec=h264&AudioCodec=aac';

function decision(overrides: Partial<PlaybackDecision> = {}): PlaybackDecision {
	return {
		mode: 'transcode',
		url: HLS_URL,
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

interface FakeErrorData {
	type?: string;
	details?: string;
	fatal?: boolean;
	responseCode?: number;
}

class FakeHls {
	static instances: FakeHls[] = [];

	readonly config: Record<string, unknown>;
	readonly calls: string[] = [];
	readonly listeners = new Map<string, Array<(event: string, data: FakeErrorData) => void>>();
	source: string | null = null;
	media: HTMLMediaElement | null = null;
	destroyed = false;

	constructor(config: Record<string, unknown>) {
		this.config = config;
		FakeHls.instances.push(this);
	}

	on(event: string, callback: (event: string, data: FakeErrorData) => void): void {
		const list = this.listeners.get(event) ?? [];
		list.push(callback);
		this.listeners.set(event, list);
	}

	loadSource(url: string): void {
		this.source = url;
	}

	attachMedia(media: HTMLMediaElement): void {
		this.media = media;
	}

	startLoad(): void {
		this.calls.push('startLoad');
	}

	recoverMediaError(): void {
		this.calls.push('recoverMediaError');
	}

	swapAudioCodec(): void {
		this.calls.push('swapAudioCodec');
	}

	destroy(): void {
		this.destroyed = true;
		this.calls.push('destroy');
	}

	emit(event: string, data: FakeErrorData = {}): void {
		for (const callback of this.listeners.get(event) ?? []) callback(event, data);
	}
}

function hlsModule() {
	FakeHls.instances = [];
	return {
		default: FakeHls,
		Events: { MANIFEST_PARSED: 'hlsManifestParsed', ERROR: 'hlsError' },
		ErrorTypes: {
			NETWORK_ERROR: 'networkError',
			MEDIA_ERROR: 'mediaError',
			OTHER_ERROR: 'otherError'
		}
	};
}

type Loader = () => Promise<unknown>;

function renderPlayer(
	options: {
		decision?: PlaybackDecision;
		startPositionTicks?: number;
		maxStreamingBitrate?: number;
		loader?: Loader;
		capabilities?: ReturnType<typeof createReferenceCapabilities>;
		supportsMediaSource?: boolean;
	} = {}
) {
	const loader = options.loader ?? (async () => hlsModule());
	return renderWithProviders(HlsPlayer, {
		props: {
			decision: options.decision ?? decision(),
			autoplay: false,
			startPositionTicks: options.startPositionTicks,
			maxStreamingBitrate: options.maxStreamingBitrate ?? 140_000_000,
			capabilities: options.capabilities ?? createReferenceCapabilities(),
			supportsMediaSource: options.supportsMediaSource ?? true,
			loadHls: loader as never
		}
	});
}

async function waitForPlayer(loader = async () => hlsModule()) {
	const view = await renderPlayer({ loader });
	const video = (await view.findByTestId('hls-media')) as HTMLVideoElement;
	await waitFor(() => expect(FakeHls.instances).toHaveLength(1));
	return { view, video, hls: FakeHls.instances[0]! };
}

describe('HlsPlayer — hls.js sur la playlist transcodée', () => {
	it('instancie hls.js avec la config de référence et attache le flux', async () => {
		const { video, hls } = await waitForPlayer();

		expect(hls.config.maxBufferLength).toBe(6);
		expect(hls.config.maxMaxBufferLength).toBe(6);
		expect(hls.config.manifestLoadingTimeOut).toBe(20000);
		expect(hls.config.lowLatencyMode).toBe(false);
		expect(hls.config.videoPreference).toEqual({ preferHDR: true });
		expect(hls.source).toBe(HLS_URL);
		expect(hls.media).toBe(video);
		expect(video.getAttribute('src')).toBeNull();
	});

	it('reprend à startPositionTicks dans la config et dans l’URL', async () => {
		const { hls } = await waitForPlayer();

		expect(hls.config.startPosition).toBe(0);
		expect(hls.source).toBe(HLS_URL);

		const view = await renderPlayer({
			startPositionTicks: 12_500_000,
			loader: async () => hlsModule()
		});
		await waitFor(() => expect(FakeHls.instances).toHaveLength(1));
		const resumed = FakeHls.instances[0]!;
		expect(resumed.config.startPosition).toBe(1.25);
		expect(resumed.source).toBe(`${HLS_URL}#t=1.25`);
		expect(view.getByTestId('hls-media')).toBeInTheDocument();
	});

	it('lance la lecture au MANIFEST_PARSED quand autoplay est actif', async () => {
		const view = await renderWithProviders(HlsPlayer, {
			props: {
				decision: decision(),
				autoplay: true,
				maxStreamingBitrate: 140_000_000,
				capabilities: createReferenceCapabilities(),
				supportsMediaSource: true,
				loadHls: (async () => hlsModule()) as never
			}
		});
		const video = (await view.findByTestId('hls-media')) as HTMLVideoElement;
		await waitFor(() => expect(FakeHls.instances).toHaveLength(1));

		const play = video.play.bind(video);
		let played = false;
		video.play = () => {
			played = true;
			return Promise.resolve();
		};
		FakeHls.instances[0]!.emit('hlsManifestParsed');

		await waitFor(() => expect(played).toBe(true));
		video.play = play;
	});

	it('affiche le buffering pendant une attente et le retire à la lecture', async () => {
		const { view, video } = await waitForPlayer();

		await fireEvent.waiting(video);
		expect(view.getByTestId('hls-buffering')).toBeInTheDocument();

		await fireEvent.playing(video);
		expect(view.queryByTestId('hls-buffering')).not.toBeInTheDocument();
	});
});

describe('HlsPlayer — reprises et états d’erreur', () => {
	it('relance startLoad sur une erreur réseau fatale, puis échoue borné', async () => {
		const { view, hls } = await waitForPlayer();

		for (let index = 0; index < 3; index += 1) {
			hls.emit('hlsError', { type: 'networkError', fatal: true });
		}
		await waitFor(() => expect(hls.calls.filter((call) => call === 'startLoad')).toHaveLength(3));

		hls.emit('hlsError', { type: 'networkError', fatal: true });
		await waitFor(() => expect(view.getByRole('alert')).toBeInTheDocument());
		expect(view.queryByTestId('hls-media')).not.toBeInTheDocument();
	});

	it('reprend une erreur média puis bascule en erreur fatale', async () => {
		const { view, hls } = await waitForPlayer();

		hls.emit('hlsError', { type: 'mediaError', fatal: true });
		await waitFor(() => expect(hls.calls).toContain('recoverMediaError'));

		hls.emit('hlsError', { type: 'mediaError', fatal: true });
		await waitFor(() => expect(hls.calls).toContain('swapAudioCodec'));

		hls.emit('hlsError', { type: 'mediaError', fatal: true });
		await waitFor(() => expect(view.getByRole('alert')).toBeInTheDocument());
	});

	it('échoue immédiatement sur une playlist 404 sans boucle', async () => {
		const { view, hls } = await waitForPlayer();

		hls.emit('hlsError', {
			type: 'networkError',
			fatal: true,
			responseCode: 404
		});

		await waitFor(() => expect(view.getByRole('alert')).toBeInTheDocument());
		expect(hls.calls.filter((call) => call === 'startLoad')).toHaveLength(0);
		expect(hls.destroyed).toBe(true);
		expect(view.queryByTestId('hls-media')).not.toBeInTheDocument();
	});

	it('affiche une erreur quand le média natif ne charge pas', async () => {
		const view = await renderPlayer({
			loader: async () => hlsModule(),
			decision: decision({
				mediaSource: {
					Id: 'ms-1',
					Container: 'mp4',
					SupportsTranscoding: true,
					TranscodingSubProtocol: 'hls',
					MediaStreams: []
				}
			})
		});
		const video = (await view.findByTestId('hls-media')) as HTMLVideoElement;
		await fireEvent.error(video);
		await waitFor(() => expect(view.getByRole('alert')).toBeInTheDocument());
	});

	it('permet de réessayer après une erreur fatale', async () => {
		let loads = 0;
		const loader = async () => {
			loads += 1;
			return hlsModule();
		};
		const { view, hls } = await waitForPlayer(loader);

		hls.emit('hlsError', { type: 'otherError', fatal: true });
		await waitFor(() => expect(view.getByRole('alert')).toBeInTheDocument());

		const retry = view.getByRole('button');
		await fireEvent.click(retry);

		await waitFor(() => expect(loads).toBe(2));
		expect(await view.findByTestId('hls-media')).toBeInTheDocument();
	});
});

describe('HlsPlayer — repli natif et absence de source', () => {
	it('utilise le HLS natif de Safari sans charger hls.js', async () => {
		const loader = async () => {
			throw new Error('hls.js ne doit pas être chargé');
		};
		const view = await renderPlayer({
			loader,
			supportsMediaSource: false,
			capabilities: createReferenceCapabilities({
				canPlayNativeHls: true,
				platform: { chrome: false, safari: true, osx: true }
			})
		});

		const video = (await view.findByTestId('hls-media')) as HTMLVideoElement;
		expect(video.getAttribute('src')).toBe(HLS_URL);
	});

	it('n’affiche aucun lecteur sans URL dans la décision', async () => {
		const view = await renderPlayer({ decision: decision({ url: '   ' }) });

		await waitFor(() => expect(view.getByRole('alert')).toBeInTheDocument());
		expect(view.queryByTestId('hls-media')).not.toBeInTheDocument();
		expect(view.container.querySelector('video')).toBeNull();
	});
});

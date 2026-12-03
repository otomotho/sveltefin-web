import { describe, expect, it } from 'bun:test';
import { fireEvent, waitFor } from '@testing-library/svelte';
import { http, HttpResponse } from 'msw';

import { createJellyfinApiClient, type BaseItemDto } from '../../src/lib/api/index.js';
import VideoPage from '../../src/lib/playback/VideoPage.svelte';
import { createReferenceCapabilities } from '../fixtures/playback/capabilities.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';
import { memoryStorage } from '../helpers/memory-storage';
import { renderWithProviders } from '../helpers/render';

setupJellyfinApi();

const USER_ID = 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f';
const DEVICE_ID = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
const ITEM_ID = 'movie-1';
const ACCESS_TOKEN = 'video-token';

function client() {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: ACCESS_TOKEN,
		deviceInfo: { id: DEVICE_ID, name: 'Bun test' },
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

const item: BaseItemDto = {
	Id: ITEM_ID,
	Name: 'Harbor Lights',
	Type: 'Movie',
	MediaType: 'Video',
	Container: 'mp4',
	RunTimeTicks: 24_000_000_000,
	UserData: { PlaybackPositionTicks: 0, Played: false, Key: ITEM_ID }
};

function directResponse() {
	return {
		MediaSources: [
			{
				Id: 'ms-1',
				Protocol: 'File' as const,
				Type: 'Default' as const,
				Container: 'mp4',
				ETag: 'etag-1',
				IsRemote: false,
				SupportsDirectPlay: true,
				SupportsDirectStream: true,
				SupportsTranscoding: true,
				RequiredHttpHeaders: {},
				DefaultAudioStreamIndex: 1,
				DefaultSubtitleStreamIndex: null,
				MediaStreams: []
			}
		],
		PlaySessionId: 'ps-direct'
	};
}

function transcodeResponse() {
	return {
		MediaSources: [
			{
				Id: 'ms-4k',
				Protocol: 'File' as const,
				Type: 'Default' as const,
				Container: 'mp4',
				IsRemote: false,
				SupportsDirectPlay: false,
				SupportsDirectStream: false,
				SupportsTranscoding: true,
				TranscodingUrl:
					'/videos/movie-1/master.m3u8?MediaSourceId=ms-4k&VideoCodec=hevc&AudioCodec=aac&ApiKey=secret-token',
				TranscodingSubProtocol: 'hls',
				TranscodingContainer: 'ts',
				RequiredHttpHeaders: {},
				TranscodingReasons: ['VideoCodecNotSupported', 'VideoResolutionNotSupported'],
				MediaStreams: []
			}
		],
		PlaySessionId: 'ps-transcode'
	};
}

interface Recorded {
	readonly playbackInfo: Array<Record<string, unknown>>;
	readonly requests: string[];
}

function useApi(options: {
	playbackInfo?: unknown;
	item?: BaseItemDto;
	itemStatus?: number;
}): Recorded {
	const recorded: Recorded = { playbackInfo: [], requests: [] };

	server.use(
		http.get(`${JELLYFIN_ORIGIN}/Items/:itemId`, ({ request }) => {
			recorded.requests.push(request.url);
			if (options.itemStatus) {
				return HttpResponse.json({ message: 'erreur' }, { status: options.itemStatus });
			}
			return HttpResponse.json(options.item ?? item);
		}),
		http.post(`${JELLYFIN_ORIGIN}/Items/:itemId/PlaybackInfo`, async ({ request }) => {
			recorded.requests.push(request.url);
			recorded.playbackInfo.push((await request.json()) as Record<string, unknown>);
			return HttpResponse.json(options.playbackInfo ?? directResponse());
		})
	);

	return recorded;
}

function renderPage(overrides: {
	itemId?: string;
	startPositionTicks?: number;
	mediaSourceId?: string;
} = {}) {
	return renderWithProviders(VideoPage, {
		props: {
			itemId: overrides.itemId ?? ITEM_ID,
			startPositionTicks: overrides.startPositionTicks,
			mediaSourceId: overrides.mediaSourceId,
			client: client(),
			userId: USER_ID,
			deviceId: DEVICE_ID,
			storage: memoryStorage(),
			capabilities: createReferenceCapabilities(),
			maxStreamingBitrate: 140_000_000,
			autoplay: false
		}
	});
}

describe('page vidéo — direct play négocié sans transcodage', () => {
	it('demande PlaybackInfo puis monte la source directe exacte', async () => {
		const recorded = useApi({});
		const view = await renderPage();

		const video = (await view.findByTestId('direct-media')) as HTMLVideoElement;

		expect(video.getAttribute('src')).toBe(
			`${JELLYFIN_ORIGIN}/Videos/${ITEM_ID}/stream.mp4?Static=true&mediaSourceId=ms-1&deviceId=${DEVICE_ID}&ApiKey=${ACCESS_TOKEN}&Tag=etag-1`
		);

		expect(recorded.playbackInfo).toHaveLength(1);
		const body = recorded.playbackInfo[0]!;
		expect(body.IsPlayback).toBe(true);
		expect(body.MaxStreamingBitrate).toBe(140_000_000);
		expect(body.DeviceProfile).toBeDefined();
		expect(body.TranscodingProfile).toBeUndefined();

		// Aucun appel de transcode : uniquement l'item et la négociation.
		expect(recorded.requests.every((url) => !/m3u8|transcode/i.test(url))).toBe(true);
	});

	it('passe la position de reprise à la négociation et au lecteur', async () => {
		const recorded = useApi({});
		const view = await renderPage({ startPositionTicks: 33_619_200_000 });

		const video = (await view.findByTestId('direct-media')) as HTMLVideoElement;

		expect(recorded.playbackInfo[0]!.StartTimeTicks).toBe(33_619_200_000);
		await fireEvent.loadedMetadata(video);
		await waitFor(() => expect(video.currentTime).toBeCloseTo(3361.92, 5));
	});

	it('transmet mediaSourceId et les drapeaux direct quand la query les fournit', async () => {
		const recorded = useApi({});
		await renderPage({ mediaSourceId: 'ms-1' });

		await waitFor(() => expect(recorded.playbackInfo).toHaveLength(1));

		const body = recorded.playbackInfo[0]!;
		expect(body.MediaSourceId).toBe('ms-1');
		expect(body.EnableDirectPlay).toBe(true);
		expect(body.EnableDirectStream).toBe(true);
	});

	it('monte le lecteur HLS sur une décision transcode, sans requête de négociation supplémentaire', async () => {
		const recorded = useApi({ playbackInfo: transcodeResponse() });
		const view = await renderPage();

		const video = (await view.findByTestId('hls-media')) as HTMLVideoElement;

		expect(video.tagName).toBe('VIDEO');
		expect(video.getAttribute('src')).toContain('/videos/movie-1/master.m3u8');
		expect(video.getAttribute('src')).toContain('MediaSourceId=ms-4k');
		expect(view.queryByRole('alert')).not.toBeInTheDocument();
		expect(view.queryByTestId('direct-media')).not.toBeInTheDocument();

		// La négociation n'a jamais demandé l'URL de transcode : c'est le lecteur
		// qui ouvre la playlist, après la décision.
		expect(recorded.requests.some((url) => /master\.m3u8/.test(url))).toBe(false);
	});

	it('affiche l’état d’erreur quand la négociation échoue, jamais un lecteur vide', async () => {
		useApi({ playbackInfo: { ErrorCode: 'NotAllowed', MediaSources: [] } });
		const view = await renderPage();

		const alert = await view.findByRole('alert');

		expect(alert).toHaveTextContent('interdite');
		expect(view.container.querySelector('video')).toBeNull();
		expect(view.queryByTestId('direct-media')).not.toBeInTheDocument();
	});

	it('affiche l’état d’erreur quand l’item ne se charge pas', async () => {
		useApi({ itemStatus: 404 });
		const view = await renderPage();

		expect(await view.findByRole('alert')).toBeInTheDocument();
		expect(view.container.querySelector('video')).toBeNull();
	});

	it('affiche l’état d’erreur sans identifiant, sans requête', async () => {
		useApi({});
		const view = await renderPage({ itemId: '' });

		expect(await view.findByRole('alert')).toBeInTheDocument();
		expect(view.container.querySelector('video')).toBeNull();
	});
});

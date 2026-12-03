import { describe, expect, it } from 'bun:test';
import { fireEvent, waitFor } from '@testing-library/svelte';
import { http, HttpResponse } from 'msw';

import { createJellyfinApiClient, type BaseItemDto } from '../../src/lib/api/index.js';
import VideoPage from '../../src/lib/playback/VideoPage.svelte';
import { createPrefsStore, prefs, type PrefsStore } from '../../src/lib/prefs/index.js';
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
	readonly sessions: Array<{ path: string; body: Record<string, unknown> }>;
}

function useApi(options: {
	playbackInfo?: unknown;
	item?: BaseItemDto;
	itemStatus?: number;
	episodes?: BaseItemDto[];
}): Recorded {
	const recorded: Recorded = { playbackInfo: [], requests: [], sessions: [] };

	const recordSession = (path: string) => async ({ request }: { request: Request }) => {
		recorded.sessions.push({
			path,
			body: (await request.json()) as Record<string, unknown>
		});
		return new HttpResponse(null, { status: 204 });
	};

	server.use(
		http.get(`${JELLYFIN_ORIGIN}/Items/:itemId`, ({ request }) => {
			recorded.requests.push(request.url);
			if (options.itemStatus) {
				return HttpResponse.json({ message: 'erreur' }, { status: options.itemStatus });
			}
			const requestedId = new URL(request.url).pathname.split('/').at(-1);
			const byId = options.episodes?.find((candidate) => candidate.Id === requestedId);
			return HttpResponse.json(byId ?? options.item ?? item);
		}),
		http.post(`${JELLYFIN_ORIGIN}/Items/:itemId/PlaybackInfo`, async ({ request }) => {
			recorded.requests.push(request.url);
			recorded.playbackInfo.push((await request.json()) as Record<string, unknown>);
			return HttpResponse.json(options.playbackInfo ?? directResponse());
		}),
		http.get(`${JELLYFIN_ORIGIN}/Shows/:seriesId/Episodes`, ({ request }) => {
			recorded.requests.push(request.url);
			return HttpResponse.json({ Items: options.episodes ?? [], TotalRecordCount: 0 });
		}),
		http.post(`${JELLYFIN_ORIGIN}/Sessions/Playing`, recordSession('/Sessions/Playing')),
		http.post(
			`${JELLYFIN_ORIGIN}/Sessions/Playing/Progress`,
			recordSession('/Sessions/Playing/Progress')
		),
		http.post(
			`${JELLYFIN_ORIGIN}/Sessions/Playing/Stopped`,
			recordSession('/Sessions/Playing/Stopped')
		)
	);

	return recorded;
}

function renderPage(overrides: {
	itemId?: string;
	startPositionTicks?: number;
	mediaSourceId?: string;
	storage?: ReturnType<typeof memoryStorage>;
	prefs?: PrefsStore;
} = {}) {
	return renderWithProviders(VideoPage, {
		props: {
			itemId: overrides.itemId ?? ITEM_ID,
			startPositionTicks: overrides.startPositionTicks,
			mediaSourceId: overrides.mediaSourceId,
			client: client(),
			userId: USER_ID,
			deviceId: DEVICE_ID,
			storage: overrides.storage ?? memoryStorage(),
			prefs: overrides.prefs,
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

const EPISODE_1: BaseItemDto = {
	Id: 'episode-1',
	Name: 'Signal Lost S01E01',
	Type: 'Episode',
	MediaType: 'Video',
	Container: 'mp4',
	SeriesId: 'series-1',
	ParentIndexNumber: 1,
	IndexNumber: 1,
	RunTimeTicks: 12_000_000_000,
	UserData: { PlaybackPositionTicks: 0, Played: false, Key: 'episode-1' }
};

const EPISODE_2: BaseItemDto = {
	Id: 'episode-2',
	Name: 'Signal Lost S01E02',
	Type: 'Episode',
	MediaType: 'Video',
	Container: 'mp4',
	SeriesId: 'series-1',
	ParentIndexNumber: 1,
	IndexNumber: 2,
	RunTimeTicks: 12_000_000_000,
	UserData: { PlaybackPositionTicks: 0, Played: false, Key: 'episode-2' }
};

function renderPageWithPrefs(
	prefsStore: ReturnType<typeof createPrefsStore>,
	overrides: { itemId?: string } = {}
) {
	return renderWithProviders(VideoPage, {
		props: {
			itemId: overrides.itemId ?? ITEM_ID,
			client: client(),
			userId: USER_ID,
			deviceId: DEVICE_ID,
			storage: memoryStorage(),
			capabilities: createReferenceCapabilities(),
			maxStreamingBitrate: 140_000_000,
			prefs: prefsStore,
			autoplay: false
		}
	});
}

describe('page vidéo — reprise et reporting (#36)', () => {
	it('reprend à UserData.PlaybackPositionTicks quand la query n’impose rien', async () => {
		const resumeTicks = 10_800_000_000; // 45 % de 24 s
		const recorded = useApi({
			item: {
				...item,
				UserData: { PlaybackPositionTicks: resumeTicks, Played: false, Key: ITEM_ID }
			}
		});
		const view = await renderPage();

		const video = (await view.findByTestId('direct-media')) as HTMLVideoElement;
		expect(recorded.playbackInfo[0]!.StartTimeTicks).toBe(resumeTicks);

		await fireEvent.loadedMetadata(video);
		await waitFor(() => expect(video.currentTime).toBeCloseTo(1080, 5));
	});

	it('une query startPositionTicks reste prioritaire sur la position serveur', async () => {
		const recorded = useApi({
			item: {
				...item,
				UserData: {
					PlaybackPositionTicks: 10_800_000_000,
					Played: false,
					Key: ITEM_ID
				}
			}
		});
		await renderPage({ startPositionTicks: 3_000_000_000 });

		await waitFor(() =>
			expect(recorded.playbackInfo[0]!.StartTimeTicks).toBe(3_000_000_000)
		);
	});

	it('rapporte Playing, puis Progress sur pause et Stopped au démontage, avec la position', async () => {
		const recorded = useApi({});
		const view = await renderPage();
		const video = (await view.findByTestId('direct-media')) as HTMLVideoElement;

		await fireEvent.loadedMetadata(video);
		await fireEvent.playing(video);

		await waitFor(() => expect(recorded.sessions).toHaveLength(1));
		expect(recorded.sessions[0]).toMatchObject({
			path: '/Sessions/Playing',
			body: {
				ItemId: ITEM_ID,
				MediaSourceId: 'ms-1',
				PositionTicks: 0,
				PlayMethod: 'DirectPlay'
			}
		});

		video.currentTime = 12;
		await fireEvent.pause(video);

		await waitFor(() =>
			expect(recorded.sessions.at(-1)).toMatchObject({
				path: '/Sessions/Playing/Progress',
				body: { EventName: 'pause', PositionTicks: 120_000_000 }
			})
		);

		view.unmount();

		await waitFor(() =>
			expect(recorded.sessions.at(-1)).toMatchObject({
				path: '/Sessions/Playing/Stopped',
				body: { ItemId: ITEM_ID, PositionTicks: 120_000_000 }
			})
		);

		const afterUnmount = recorded.sessions.length;
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(recorded.sessions).toHaveLength(afterUnmount);
	});

	it('n’enchaîne pas quand la préférence EnableNextEpisodeAutoPlay est fausse', async () => {
		const recorded = useApi({ item: EPISODE_1, episodes: [EPISODE_1, EPISODE_2] });
		const prefsStore = createPrefsStore({ storage: memoryStorage(), userId: USER_ID });
		const view = await renderPageWithPrefs(prefsStore, { itemId: 'episode-1' });
		const video = (await view.findByTestId('direct-media')) as HTMLVideoElement;

		await fireEvent.loadedMetadata(video);
		await fireEvent.playing(video);
		await fireEvent.ended(video);

		await waitFor(() =>
			expect(recorded.sessions.at(-1)).toMatchObject({ path: '/Sessions/Playing/Stopped' })
		);
		expect(recorded.requests.some((url) => url.includes('/Shows/'))).toBe(false);
		expect(recorded.requests.some((url) => url.includes('/Items/episode-2'))).toBe(false);
	});

	it('enchaîne sur l’épisode suivant quand EnableNextEpisodeAutoPlay est vraie', async () => {
		const recorded = useApi({ item: EPISODE_1, episodes: [EPISODE_1, EPISODE_2] });
		const prefsStore = createPrefsStore({ storage: memoryStorage(), userId: USER_ID });
		prefsStore.set(prefs.nextEpisodeAutoPlay, true);
		const view = await renderPageWithPrefs(prefsStore, { itemId: 'episode-1' });
		const video = (await view.findByTestId('direct-media')) as HTMLVideoElement;

		await fireEvent.loadedMetadata(video);
		await fireEvent.playing(video);
		await fireEvent.ended(video);

		await waitFor(() =>
			expect(recorded.requests.some((url) => url.includes('/Shows/series-1/Episodes'))).toBe(
				true
			)
		);
		await waitFor(() =>
			expect(recorded.requests.some((url) => url.includes('/Items/episode-2'))).toBe(true)
		);
		await waitFor(() => expect(recorded.playbackInfo).toHaveLength(2));
		expect(recorded.playbackInfo[1]!.StartTimeTicks ?? 0).toBe(0);
		expect(recorded.sessions[0]).toMatchObject({
			path: '/Sessions/Playing',
			body: { ItemId: 'episode-1' }
		});
		expect(recorded.sessions.some((entry) => entry.path === '/Sessions/Playing/Stopped')).toBe(
			true
		);
	});
});

describe('page vidéo — piste de sous-titre choisie par les préférences', () => {
	it('envoie SubtitleStreamIndex de la langue préférée dans PlaybackInfo', async () => {
		const english = {
			Type: 'Subtitle' as const,
			Index: 2,
			Codec: 'subrip',
			Language: 'eng',
			DisplayTitle: 'English',
			IsTextSubtitleStream: true,
			DeliveryMethod: 'External' as const,
			DeliveryUrl: '/Videos/movie-1/ms-1/Subtitles/2/Stream.vtt'
		};
		const french = {
			...english,
			Index: 4,
			Language: 'fre',
			DisplayTitle: 'Français',
			DeliveryUrl: '/Videos/movie-1/ms-1/Subtitles/4/Stream.vtt'
		};

		const source = {
			...(directResponse().MediaSources[0]! as Record<string, unknown>),
			MediaStreams: [
				{ Type: 'Video', Index: 0, Codec: 'h264' },
				{ Type: 'Audio', Index: 1, Codec: 'aac', Language: 'eng' },
				english,
				french
			],
			DefaultSubtitleStreamIndex: 2
		};

		const recorded = useApi({
			item: { ...item, MediaSources: [source as never] },
			playbackInfo: { MediaSources: [source], PlaySessionId: 'ps-sub' }
		});
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Videos/:item/:source/Subtitles/:index/Stream.vtt`, () =>
				HttpResponse.text('WEBVTT\n\n00:00:01.000 --> 00:00:04.000\nBonjour\n')
			)
		);

		const prefs = createPrefsStore({
			storage: memoryStorage(),
			userId: USER_ID
		});
		prefs.hydrateUserConfiguration({
			SubtitleMode: 'Always',
			SubtitleLanguagePreference: 'fre'
		});

		await renderPage({ prefs });

		await waitFor(() => expect(recorded.playbackInfo).toHaveLength(1));
		expect(recorded.playbackInfo[0]!.SubtitleStreamIndex).toBe(4);
	});
});

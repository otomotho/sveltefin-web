import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models';
import type { Page } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { MATRIX_ID, movie } from './details';

/** Film MP4 H.264/AAC servi par la route de flux : lecture directe attendue. */
export const DIRECT_ITEM_ID = MATRIX_ID;
/** Film 4K HEVC que le serveur ne peut que transcoder dans ce scénario. */
export const TRANSCODE_ITEM_ID = '3f2b1a4c5d6e7f8091a2b3c4d5e6f708';
/** Film direct avec des pistes de sous-titres SRT, ASS et PGS. */
export const SUBTITLE_ITEM_ID = 'subtitle-item-34';
/** Film direct avec deux pistes audio (AAC supportée, DTS non supportée) pour #35. */
export const AUDIO_TRACK_ITEM_ID = 'audio-track-item-35';
/** Film direct avec chapitres et vignettes trickplay, pour l'OSD #37. */
export const OSD_ITEM_ID = 'osd-item-37';
/** Épisode 1 et 2 d'une même série, pour still-watching (#42). */
export const STILL_WATCHING_ITEM_ID = 'episode-still-42-1';
export const STILL_WATCHING_NEXT_ID = 'episode-still-42-2';
export const STILL_WATCHING_SERIES_ID = 'series-still-42';
/** Film classé R, pour le refus de contrôle parental (#42). */
export const ACCESS_ITEM_ID = 'movie-access-42';
/** Index de la piste DTS non supportée de `AUDIO_TRACK_ITEM_ID`. */
export const AUDIO_DTS_INDEX = 2;
/** Index des pistes de la source `SUBTITLE_ITEM_ID`. */
export const SUBTITLE_SRT_INDEX = 2;
export const SUBTITLE_ASS_INDEX = 3;
export const SUBTITLE_PGS_INDEX = 4;

const MEDIA_FILE = join(
	dirname(fileURLToPath(import.meta.url)),
	'..',
	'fixtures',
	'media',
	'direct-play.mp4'
);

/** Playlist HLS réelle (ffmpeg, 12 s, segments MPEG-TS de 2 s). */
export const HLS_DIR = join(
	dirname(fileURLToPath(import.meta.url)),
	'..',
	'fixtures',
	'media',
	'hls'
);
const HLS_PLAYLIST = join(HLS_DIR, 'master.m3u8');

const SUBTITLE_FIXTURES = join(
	dirname(fileURLToPath(import.meta.url)),
	'..',
	'fixtures',
	'subtitles'
);
const SUBTITLE_SRT_TEXT = readFileSync(join(SUBTITLE_FIXTURES, 'harbor-lights.fr.srt'), 'utf8');
const SUBTITLE_VTT_TEXT = readFileSync(join(SUBTITLE_FIXTURES, 'harbor-lights.fr.vtt'), 'utf8');
const SUBTITLE_ASS_TEXT = readFileSync(join(SUBTITLE_FIXTURES, 'harbor-lights.fr.ass'), 'utf8');

const DIRECT_SOURCE = {
	Id: 'ms-direct',
	Protocol: 'File' as const,
	Type: 'Default' as const,
	Container: 'mp4',
	ETag: 'etag-direct',
	IsRemote: false,
	SupportsDirectPlay: true,
	SupportsDirectStream: true,
	SupportsTranscoding: true,
	RequiredHttpHeaders: {},
	DefaultAudioStreamIndex: 1,
	DefaultSubtitleStreamIndex: null,
	RunTimeTicks: 30_000_000,
	MediaStreams: [
		{
			Codec: 'h264',
			Type: 'Video' as const,
			Index: 0,
			IsDefault: true,
			Width: 320,
			Height: 180
		},
		{
			Codec: 'aac',
			Type: 'Audio' as const,
			Index: 1,
			Language: 'eng',
			Channels: 2,
			IsDefault: true,
			DisplayTitle: 'English - AAC - Stereo - Default'
		}
	]
};

const SUBTITLE_SOURCE = {
	...DIRECT_SOURCE,
	Id: 'ms-sub',
	ETag: 'etag-sub',
	DefaultSubtitleStreamIndex: SUBTITLE_SRT_INDEX,
	MediaStreams: [
		...DIRECT_SOURCE.MediaStreams,
		{
			Type: 'Subtitle' as const,
			Index: SUBTITLE_SRT_INDEX,
			Codec: 'subrip',
			Language: 'fre',
			DisplayTitle: 'Français (SRT)',
			IsDefault: true,
			IsTextSubtitleStream: true,
			DeliveryMethod: 'External' as const,
			DeliveryUrl: `/Videos/${SUBTITLE_ITEM_ID}/ms-sub/Subtitles/${SUBTITLE_SRT_INDEX}/Stream.vtt`
		},
		{
			Type: 'Subtitle' as const,
			Index: SUBTITLE_ASS_INDEX,
			Codec: 'ass',
			Language: 'fre',
			DisplayTitle: 'Français (ASS)',
			IsTextSubtitleStream: true,
			DeliveryMethod: 'External' as const,
			DeliveryUrl: `/Videos/${SUBTITLE_ITEM_ID}/ms-sub/Subtitles/${SUBTITLE_ASS_INDEX}/Stream.ass`
		},
		{
			Type: 'Subtitle' as const,
			Index: SUBTITLE_PGS_INDEX,
			Codec: 'pgssub',
			Language: 'fre',
			DisplayTitle: 'Français (PGS)',
			IsTextSubtitleStream: false,
			DeliveryMethod: 'Encode' as const
		}
	]
};

/**
 * Source de #35 : lecture directe avec deux pistes audio. La piste DTS n'est
 * pas dans le `DeviceProfile` de référence ; la choisir force le serveur à
 * produire un transcode audio avec `VideoCodec=copy`.
 */
const AUDIO_TRACK_SOURCE = {
	...DIRECT_SOURCE,
	Id: 'ms-tracks',
	ETag: 'etag-tracks',
	DefaultAudioStreamIndex: 1,
	MediaStreams: [
		...DIRECT_SOURCE.MediaStreams,
		{
			Type: 'Audio' as const,
			Index: AUDIO_DTS_INDEX,
			Codec: 'dts',
			Language: 'fre',
			Channels: 6,
			DisplayTitle: 'Français - DTS - 5.1'
		},
		{
			Type: 'Subtitle' as const,
			Index: 3,
			Codec: 'subrip',
			Language: 'fre',
			DisplayTitle: 'Français (SRT)',
			IsTextSubtitleStream: true,
			DeliveryMethod: 'External' as const,
			DeliveryUrl: `/Videos/${AUDIO_TRACK_ITEM_ID}/ms-tracks/Subtitles/3/Stream.vtt`
		}
	]
};

const AUDIO_ONLY_TRANSCODE_SOURCE = {
	...AUDIO_TRACK_SOURCE,
	Id: 'ms-tracks-transcode',
	SupportsDirectPlay: false,
	SupportsDirectStream: false,
	TranscodingUrl: `/videos/${AUDIO_TRACK_ITEM_ID}/master.m3u8?MediaSourceId=ms-tracks-transcode&VideoCodec=copy&AudioCodec=aac&AudioStreamIndex=${AUDIO_DTS_INDEX}&PlaySessionId=ps-tracks`,
	TranscodingSubProtocol: 'hls',
	TranscodingContainer: 'ts',
	TranscodingReasons: ['AudioCodecNotSupported'],
	DefaultAudioStreamIndex: AUDIO_DTS_INDEX
};

const TRANSCODE_SOURCE = {
	Id: 'ms-4k',
	Protocol: 'File' as const,
	Type: 'Default' as const,
	Container: 'mp4',
	IsRemote: false,
	SupportsDirectPlay: false,
	SupportsDirectStream: false,
	SupportsTranscoding: true,
	// Un VOD réel porte sa durée sur la source : c'est ce que lit la règle
	// « Safari VOD → HLS natif » (`shouldUseHlsJs`, référence htmlMediaHelper).
	// Sans elle, WebKit partait à tort sur hls.js/MSE dans la matrice (#79).
	RunTimeTicks: 30_000_000,
	TranscodingUrl:
		'/videos/3f2b1a4c5d6e7f8091a2b3c4d5e6f708/master.m3u8?MediaSourceId=ms-4k&VideoCodec=hevc&AudioCodec=aac',
	TranscodingSubProtocol: 'hls',
	TranscodingContainer: 'ts',
	TranscodingReasons: ['VideoCodecNotSupported', 'VideoResolutionNotSupported'],
	RequiredHttpHeaders: {},
	DefaultAudioStreamIndex: 1,
	MediaStreams: []
};

const USER_DATA = movie.UserData!;

const directMovie: BaseItemDto = {
	...movie,
	Container: 'mp4',
	RunTimeTicks: 30_000_000,
	UserData: { ...USER_DATA, PlaybackPositionTicks: 0, Played: false },
	MediaSources: [
		{
			...DIRECT_SOURCE,
			MediaStreams: DIRECT_SOURCE.MediaStreams
		}
	]
};

const subtitleMovie: BaseItemDto = {
	...directMovie,
	Id: SUBTITLE_ITEM_ID,
	Name: 'Harbor Lights — sous-titres',
	MediaSources: [SUBTITLE_SOURCE]
};

const transcodeMovie: BaseItemDto = {
	Id: TRANSCODE_ITEM_ID,
	Name: 'Aurora Drift',
	ServerId: movie.ServerId,
	Type: 'Movie',
	MediaType: 'Video',
	Container: 'mp4',
	RunTimeTicks: 30_000_000,
	ProductionYear: 2026,
	UserData: { ...USER_DATA, PlaybackPositionTicks: 0, Played: false }
};

const audioTrackMovie: BaseItemDto = {
	...directMovie,
	Id: AUDIO_TRACK_ITEM_ID,
	Name: 'Harbor Lights — pistes audio',
	MediaSources: [AUDIO_TRACK_SOURCE]
};

/**
 * Item de l'OSD #37 : mêmes flux que #34, plus deux chapitres et une planche
 * trickplay 2×2 de 160×90 px toutes les secondes (le clip dure 3 s).
 */
const osdMovie: BaseItemDto = {
	...directMovie,
	Id: OSD_ITEM_ID,
	Name: 'Harbor Lights — OSD',
	MediaSources: [SUBTITLE_SOURCE],
	Chapters: [
		{ Name: 'Opening', StartPositionTicks: 0 },
		{ Name: 'Middle', StartPositionTicks: 15_000_000 }
	],
	Trickplay: {
		'ms-sub': {
			'160': {
				Width: 160,
				Height: 90,
				TileWidth: 2,
				TileHeight: 2,
				ThumbnailCount: 3,
				Interval: 1000
			}
		}
	}
};

/** Deux épisodes consécutifs de la même série (still-watching #42). */
const stillEpisodeOne: BaseItemDto = {
	...directMovie,
	Id: STILL_WATCHING_ITEM_ID,
	Name: 'Le début',
	Type: 'Episode',
	SeriesId: STILL_WATCHING_SERIES_ID,
	SeriesName: 'Severance — test #42',
	SeasonName: 'Saison 1',
	ParentIndexNumber: 1,
	IndexNumber: 1,
	OfficialRating: '12'
};

const stillEpisodeTwo: BaseItemDto = {
	...stillEpisodeOne,
	Id: STILL_WATCHING_NEXT_ID,
	Name: 'La suite',
	IndexNumber: 2
};

/** Film classé R : le compte enfant (note max 13) doit être refusé (#42). */
const accessMovie: BaseItemDto = {
	...directMovie,
	Id: ACCESS_ITEM_ID,
	Name: 'Interdit — contrôle parental',
	OfficialRating: 'R'
};

/** Réponse `PlaybackInfo` ; le corps permet de simuler le choix d'une piste. */
function playbackInfo(id: string, body: Record<string, unknown> = {}): unknown {
	if (id === TRANSCODE_ITEM_ID) {
		return { MediaSources: [TRANSCODE_SOURCE], PlaySessionId: 'ps-transcode' };
	}
	if (id === SUBTITLE_ITEM_ID) {
		return { MediaSources: [SUBTITLE_SOURCE], PlaySessionId: 'ps-sub' };
	}
	if (id === OSD_ITEM_ID) {
		return { MediaSources: [SUBTITLE_SOURCE], PlaySessionId: 'ps-osd' };
	}
	if (id === AUDIO_TRACK_ITEM_ID) {
		if (body.AudioStreamIndex === AUDIO_DTS_INDEX) {
			return {
				MediaSources: [AUDIO_ONLY_TRANSCODE_SOURCE],
				PlaySessionId: 'ps-tracks'
			};
		}
		return { MediaSources: [AUDIO_TRACK_SOURCE], PlaySessionId: 'ps-tracks' };
	}

	return { MediaSources: [DIRECT_SOURCE], PlaySessionId: 'ps-direct' };
}

/**
 * Routes de la page `#/video` : item, négociation `PlaybackInfo` et flux direct.
 *
 * À enregistrer **après** `mockDetailsRoutes` et `signInWithFixture` : Playwright
 * exécute le dernier handler enregistré en premier. Le handler `/Items/{id}`
 * retombe sur les routes précédentes pour les autres items (home, détails).
 */
export async function mockVideoRoutes(page: Page): Promise<void> {
	const json = (
		route: import('@playwright/test').Route,
		body: unknown,
		status = 200
	): Promise<void> =>
		route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

	// Reporting de lecture (#36) : le serveur statique des e2e ne répond pas
	// aux POST, on tient le rôle du serveur Jellyfin (204 sans corps).
	await page.route(
		(url) => /^\/Sessions\/Playing(?:\/Progress|\/Stopped)?$/.test(url.pathname),
		(route) =>
			route.request().method() === 'POST'
				? route.fulfill({ status: 204, body: '' })
				: route.fallback()
	);

	await page.route(
		(url) => /^\/Items\/[^/]+\/PlaybackInfo$/.test(url.pathname),
		(route) => {
			const id = new URL(route.request().url()).pathname.split('/')[2] ?? '';
			const body = (route.request().postDataJSON() ?? {}) as Record<string, unknown>;
			return json(route, playbackInfo(id, body));
		}
	);

	await page.route(
		(url) => /^\/Items\/[^/]+$/.test(url.pathname),
		(route) => {
			const id = new URL(route.request().url()).pathname.split('/')[2] ?? '';
			if (id === DIRECT_ITEM_ID) return json(route, directMovie);
			if (id === SUBTITLE_ITEM_ID) return json(route, subtitleMovie);
			if (id === TRANSCODE_ITEM_ID) return json(route, transcodeMovie);
			if (id === AUDIO_TRACK_ITEM_ID) return json(route, audioTrackMovie);
			if (id === OSD_ITEM_ID) return json(route, osdMovie);
			if (id === STILL_WATCHING_ITEM_ID) return json(route, stillEpisodeOne);
			if (id === STILL_WATCHING_NEXT_ID) return json(route, stillEpisodeTwo);
			if (id === ACCESS_ITEM_ID) return json(route, accessMovie);
			return route.fallback();
		}
	);

	// Liste d'épisodes de la série de test #42 ; les autres séries retombent sur
	// les routes de détails déjà enregistrées.
	await page.route((url) => /^\/Shows\/[^/]+\/Episodes$/.test(url.pathname), (route) => {
		const seriesId = new URL(route.request().url()).pathname.split('/')[2];
		if (seriesId !== STILL_WATCHING_SERIES_ID) return route.fallback();
		return json(route, {
			Items: [stillEpisodeOne, stillEpisodeTwo],
			TotalRecordCount: 2,
			StartIndex: 0
		});
	});

	// Sous-titres texte et ASS servis par le serveur (DeliveryUrl relatif).
	await page.route(
		(url) => /^\/Videos\/[^/]+\/[^/]+\/Subtitles\/\d+\/Stream\.(vtt|srt|ass)$/i.test(url.pathname),
		(route) => {
			const extension = new URL(route.request().url()).pathname.split('.').pop()?.toLowerCase();
			const body =
				extension === 'ass'
					? SUBTITLE_ASS_TEXT
					: extension === 'srt'
						? SUBTITLE_SRT_TEXT
						: SUBTITLE_VTT_TEXT;
			const contentType =
				extension === 'ass'
					? 'text/x-ssa'
					: extension === 'srt'
						? 'application/x-subrip'
						: 'text/vtt';
			return route.fulfill({ status: 200, contentType, body });
		}
	);

	await page.route(
		(url) => /^\/Videos\/[^/]+\/stream\.mp4$/.test(url.pathname),
		(route) =>
			route.fulfill({
				status: 200,
				contentType: 'video/mp4',
				body: readFileSync(MEDIA_FILE)
			})
	);

	// Planche trickplay de l'OSD #37 : un PNG 1×1 suffit, le test vérifie l'URL
	// et la découpe côté client, pas le contenu de l'image.
	await page.route(
		(url) => /^\/Videos\/[^/]+\/Trickplay\/\d+\/\d+\.jpg$/.test(url.pathname),
		(route) =>
			route.fulfill({
				status: 200,
				contentType: 'image/jpeg',
				body: Buffer.from(
					'/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAF//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABBQJ//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAwEBPwF//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAgEBPwF//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQAGPwJ//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPyF//9oADAMBAAIAAwAAABD/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAEDAQE/EB//xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAECAQE/EB//xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAE/EB//2Q==',
					'base64'
				)
			})
	);

	// Playlist et segments HLS réels (générés avec ffmpeg, 12 s, 6 segments).
	await page.route(
		(url) => /^\/videos\/[^/]+\/master\.m3u8$/i.test(url.pathname),
		(route) =>
			route.fulfill({
				status: 200,
				contentType: 'application/vnd.apple.mpegurl',
				body: readFileSync(HLS_PLAYLIST)
			})
	);

	await page.route(
		(url) => /^\/videos\/[^/]+\/segment\d+\.ts$/i.test(url.pathname),
		(route) => {
			const name = new URL(route.request().url()).pathname.split('/').pop() ?? '';
			const segment = join(HLS_DIR, name);
			if (!existsSync(segment)) return route.fulfill({ status: 404, body: 'missing segment' });
			return route.fulfill({
				status: 200,
				contentType: 'video/mp2t',
				body: readFileSync(segment)
			});
		}
	);
}

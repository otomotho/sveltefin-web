import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models';
import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const AUDIO_ALBUM_ID = 'd1c2b3a495867768594a3b2c1d0e9f8a';
export const AUDIO_TRACK_IDS = ['track-1', 'track-2'] as const;

const AUDIO_FILE = join(
	dirname(fileURLToPath(import.meta.url)),
	'..',
	'fixtures',
	'media',
	'audio-tone.wav'
);

function track(id: string, index: number): BaseItemDto {
	return {
		Id: id,
		Name: `Piste ${index}`,
		Type: 'Audio',
		MediaType: 'Audio',
		AlbumId: AUDIO_ALBUM_ID,
		Album: 'Random Access Memories',
		AlbumArtist: 'Daft Punk',
		AlbumPrimaryImageTag: 'audio-album-cover',
		IndexNumber: index,
		ParentIndexNumber: 1,
		RunTimeTicks: 60_000_000
	};
}

const TRACKS = AUDIO_TRACK_IDS.map((id, index) => track(id, index + 1));

function query(items: BaseItemDto[]): unknown {
	return { Items: items, TotalRecordCount: items.length, StartIndex: 0 };
}

/**
 * Routes du lecteur audio : pistes de l'album, flux `/Audio/{id}/universal`
 * (WAV de 2 s) et reporting `Sessions/Playing*`.
 *
 * À enregistrer **après** `mockDetailsRoutes` et `mockMusicRoutes` : les
 * gestionnaires Playwright s'exécutent du dernier enregistré au premier.
 */
export async function mockAudioRoutes(page: Page): Promise<void> {
	const json = (
		route: import('@playwright/test').Route,
		body: unknown,
		status = 200
	): Promise<void> =>
		route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

	await page.route(
		(url) => /^\/Sessions\/Playing(?:\/Progress|\/Stopped)?$/.test(url.pathname),
		(route) =>
			route.request().method() === 'POST'
				? route.fulfill({ status: 204, body: '' })
				: route.fallback()
	);

	await page.route(
		(url) => url.pathname === '/Items',
		(route) => {
			const params = new URL(route.request().url()).searchParams;
			if (params.get('parentId') === AUDIO_ALBUM_ID) return json(route, query(TRACKS));
			return route.fallback();
		}
	);

	await page.route(
		(url) => /^\/Items\/[^/]+$/.test(url.pathname),
		(route) => {
			const id = new URL(route.request().url()).pathname.split('/')[2] ?? '';
			const match = TRACKS.find((entry) => entry.Id === id);
			if (match) return json(route, match);
			return route.fallback();
		}
	);

	await page.route(
		(url) => /^\/Audio\/[^/]+\/universal$/.test(url.pathname),
		(route) =>
			route.fulfill({
				status: 200,
				contentType: 'audio/wav',
				body: readFileSync(AUDIO_FILE)
			})
	);
}

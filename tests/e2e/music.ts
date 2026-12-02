import type { Page } from '@playwright/test';
import { createHash } from 'node:crypto';

import type { BaseItemDto, BaseItemDtoQueryResult } from '@jellyfin/sdk/lib/generated-client/models';

export const MUSIC_ALBUM_ID = 'd1c2b3a495867768594a3b2c1d0e9f8a';
export const MUSIC_ARTIST_ID = 'artist-daft';
export const MUSIC_TRACK_ID = 'track-1';
export const MUSIC_GENRE_ID = 'genre-electro';

const SERVER_ID = '9c8f0e0a1b2c4d3e8f7a6b5c4d3e2f10';

const album: BaseItemDto = {
	Id: MUSIC_ALBUM_ID,
	Name: 'Random Access Memories',
	Type: 'MusicAlbum',
	MediaType: 'Audio',
	ServerId: SERVER_ID,
	AlbumArtist: 'Daft Punk',
	ProductionYear: 2013,
	RunTimeTicks: 44520000000,
	ImageTags: { Primary: 'album-cover' }
};

const artist: BaseItemDto = {
	Id: MUSIC_ARTIST_ID,
	Name: 'Daft Punk',
	Type: 'MusicArtist',
	ServerId: SERVER_ID,
	ImageTags: { Primary: 'artist-cover' }
};

const track: BaseItemDto = {
	Id: MUSIC_TRACK_ID,
	Name: 'Give Life Back to Music',
	Type: 'Audio',
	MediaType: 'Audio',
	ServerId: SERVER_ID,
	AlbumId: MUSIC_ALBUM_ID,
	Album: 'Random Access Memories',
	AlbumArtist: 'Daft Punk',
	IndexNumber: 1,
	ParentIndexNumber: 1,
	RunTimeTicks: 2760000000
};

const tracks: BaseItemDto[] = [
	track,
	{
		...track,
		Id: 'track-2',
		Name: 'The Game of Love',
		IndexNumber: 2
	}
];

const genres: BaseItemDto[] = [
	{ Id: MUSIC_GENRE_ID, Name: 'Électronique', Type: 'MusicGenre', ServerId: SERVER_ID },
	{ Id: 'genre-disco', Name: 'Disco', Type: 'MusicGenre', ServerId: SERVER_ID }
];

function query(items: BaseItemDto[]): BaseItemDtoQueryResult {
	return { Items: items, TotalRecordCount: items.length, StartIndex: 0 };
}

function escapeXml(value: string): string {
	return value
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;')
		.replaceAll("'", '&apos;');
}

function svgArtwork(itemId: string): string {
	const digest = createHash('sha256').update(itemId).digest();
	const hue = (((digest[0] ?? 0) << 8) | (digest[1] ?? 0)) % 360;

	return `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 240 240">
		<rect width="240" height="240" fill="hsl(${hue} 58% 24%)"/>
		<circle cx="120" cy="120" r="72" fill="hsl(${(hue + 40) % 360} 62% 62%)"/>
		<circle cx="120" cy="120" r="18" fill="hsl(${hue} 40% 18%)"/>
		<text x="120" y="216" text-anchor="middle" font-family="ui-monospace, monospace" font-size="16" fill="#fff">${escapeXml(itemId.slice(0, 12))}</text>
	</svg>`;
}

/**
 * Routes des onglets musique pour les tests e2e et la porte visuelle.
 *
 * Enregistrer après `signInWithFixture` : ces handlers doivent gagner sur les
 * routes de l'accueil et des détails pour `/Items`, `/Persons`, `/Genres` et les
 * images. Les détails d'album restent servis par `mockDetailsRoutes`.
 */
export async function mockMusicRoutes(page: Page): Promise<void> {
	const json = (
		route: import('@playwright/test').Route,
		body: unknown,
		status = 200
	): Promise<void> =>
		route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

	await page.route((url) => url.pathname === '/Items', (route) => {
		const params = new URL(route.request().url()).searchParams;
		const includeTypes = params.getAll('includeItemTypes').join(',');
		const genreIds = params.getAll('genreIds');

		if (params.get('parentId') === MUSIC_ALBUM_ID) return json(route, query(tracks));
		if (includeTypes === 'Audio') return json(route, query(tracks));
		if (genreIds.length > 0) return json(route, query([album]));
		return json(route, query([album]));
	});

	await page.route((url) => url.pathname === '/Persons', (route) => json(route, query([artist])));
	await page.route((url) => url.pathname === '/Genres', (route) => json(route, query(genres)));

	await page.route((url) => url.pathname === `/Items/${MUSIC_ARTIST_ID}`, (route) =>
		json(route, artist)
	);
	await page.route((url) => url.pathname === `/Items/${MUSIC_ARTIST_ID}/Similar`, (route) =>
		json(route, query([album]))
	);
	await page.route((url) => url.pathname === `/Items/${MUSIC_ALBUM_ID}/Similar`, (route) =>
		json(route, query([]))
	);

	await page.route('**/Items/*/Images/Primary*', (route) => {
		const itemId = /\/Items\/([^/]+)\/Images\/Primary/.exec(
			new URL(route.request().url()).pathname
		)?.[1];

		return route.fulfill({
			status: 200,
			contentType: 'image/svg+xml',
			body: svgArtwork(itemId ?? 'unknown')
		});
	});
}

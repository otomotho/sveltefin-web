import type { Page } from '@playwright/test';
import { createHash } from 'node:crypto';

import type { BaseItemDto, BaseItemDtoQueryResult } from '@jellyfin/sdk/lib/generated-client/models';

import { mockGridFilterRoutes } from './media-grid';

export const MUSIC_VIDEO_ID = 'mv-blinding-lights';
export const MUSIC_VIDEO_NAME = 'Blinding Lights';

const SERVER_ID = '9c8f0e0a1b2c4d3e8f7a6b5c4d3e2f10';
const COUNT = 120;

function still(index: number, overrides: Partial<BaseItemDto> = {}): BaseItemDto {
	return {
		Id: `${MUSIC_VIDEO_ID}-${index}`,
		Name: `Clip ${index}`,
		Type: 'MusicVideo',
		MediaType: 'Video',
		ServerId: SERVER_ID,
		ProductionYear: 2000 + (index % 20),
		RunTimeTicks: 2400000000,
		PrimaryImageAspectRatio: 16 / 9,
		ImageTags: { Primary: `clip-tag-${index}` },
		...overrides
	};
}

const featured: BaseItemDto = {
	...still(0),
	Id: MUSIC_VIDEO_ID,
	Name: MUSIC_VIDEO_NAME,
	Artists: ['The Weeknd'],
	ProductionYear: 2019,
	Overview:
		'Clip nocturne de The Weeknd, tourné à Las Vegas, où la lumière des néons guide une course folle.',
	PrimaryImageAspectRatio: 16 / 9,
	ImageTags: { Primary: 'mv-blinding' },
	BackdropImageTags: ['mv-blinding-backdrop'],
	MediaSources: [
		{
			Id: 'mv-blinding-source',
			Type: 'Default',
			Container: 'mkv',
			MediaStreams: [
				{
					Codec: 'h264',
					Type: 'Video',
					Index: 0,
					IsDefault: true,
					Width: 1920,
					Height: 1080
				},
				{
					Codec: 'aac',
					Type: 'Audio',
					Index: 1,
					Language: 'eng',
					Channels: 2,
					IsDefault: true,
					DisplayTitle: 'English - AAC - Stereo - Default'
				}
			]
		}
	]
};

const ITEMS: BaseItemDto[] = [
	featured,
	...Array.from({ length: COUNT - 1 }, (_, index) => still(index + 1, { Id: `clip-${index + 1}` }))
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

	return `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180" viewBox="0 0 320 180">
		<rect width="320" height="180" fill="hsl(${hue} 58% 22%)"/>
		<circle cx="160" cy="90" r="44" fill="hsl(${(hue + 40) % 360} 62% 62%)"/>
		<path d="M150 68 L192 90 L150 112 Z" fill="hsl(${hue} 40% 18%)"/>
		<text x="160" y="166" text-anchor="middle" font-family="ui-monospace, monospace" font-size="14" fill="#fff">${escapeXml(itemId.slice(0, 12))}</text>
	</svg>`;
}

/**
 * Routes de la bibliothèque « Clips musicaux » pour les tests e2e et la porte visuelle.
 *
 * Enregistrer après `signInWithFixture` : ces handlers doivent gagner sur les
 * routes de l'accueil et des détails pour `/Items` et les images. Les autres
 * fiches (`/Items/{autre id}`) retombent sur `mockDetailsRoutes`.
 */
export async function mockMusicVideoRoutes(page: Page): Promise<void> {
	await mockGridFilterRoutes(page);
	const json = (
		route: import('@playwright/test').Route,
		body: unknown,
		status = 200
	): Promise<void> =>
		route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

	await page.route((url) => url.pathname === '/Items', (route) => {
		const params = new URL(route.request().url()).searchParams;
		const includeTypes = params.getAll('includeItemTypes').join(',');

		if (includeTypes !== 'MusicVideo') return route.fallback();

		const startIndex = Number(params.get('startIndex') ?? '0');
		const limit = Number(params.get('limit') ?? '100');

		return json(route, {
			Items: ITEMS.slice(startIndex, startIndex + limit),
			TotalRecordCount: ITEMS.length,
			StartIndex: startIndex
		});
	});

	await page.route((url) => url.pathname === `/Items/${MUSIC_VIDEO_ID}`, (route) =>
		json(route, featured)
	);
	await page.route((url) => url.pathname === `/Items/${MUSIC_VIDEO_ID}/Similar`, (route) =>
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

	await page.route('**/Items/*/Images/Backdrop*', (route) => {
		const itemId = /\/Items\/([^/]+)\/Images\/Backdrop/.exec(
			new URL(route.request().url()).pathname
		)?.[1];

		return route.fulfill({
			status: 200,
			contentType: 'image/svg+xml',
			body: svgArtwork(itemId ?? 'unknown')
		});
	});
}

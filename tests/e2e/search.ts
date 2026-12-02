import type { Page } from '@playwright/test';
import { createHash } from 'node:crypto';

import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models';

/** Identifiant connu du harnais détails : le clic mène à une fiche servie. */
export const SEARCH_MOVIE_ID = '7a6b5c4d3e2f10908172a3b4c5d6e7f8';
export const SEARCH_PERSON_ID = 'search-person-keanu';

const SUGGESTIONS: BaseItemDto[] = [
	{
		Id: SEARCH_MOVIE_ID,
		Name: 'The Matrix',
		Type: 'Movie',
		MediaType: 'Video',
		ProductionYear: 1999,
		ImageTags: { Primary: 'matrix-search-tag' }
	},
	{
		Id: 'search-series',
		Name: 'Severance',
		Type: 'Series',
		ProductionYear: 2022,
		ImageTags: { Primary: 'severance-search-tag' }
	},
	{
		Id: 'search-artist-daft',
		Name: 'Daft Punk',
		Type: 'MusicArtist',
		ImageTags: { Primary: 'daft-search-tag' }
	}
];

const MAIN_RESULTS: BaseItemDto[] = [
	{
		Id: SEARCH_MOVIE_ID,
		Name: 'The Matrix',
		Type: 'Movie',
		MediaType: 'Video',
		ProductionYear: 1999,
		ImageTags: { Primary: 'matrix-search-tag' }
	},
	{
		Id: 'search-series',
		Name: 'Matrix: The Series',
		Type: 'Series',
		ProductionYear: 2003,
		ImageTags: { Primary: 'series-search-tag' }
	},
	{
		Id: 'search-episode',
		Name: 'The Matrix Reloaded',
		Type: 'Episode',
		MediaType: 'Video',
		SeriesId: 'search-series',
		SeriesName: 'Matrix: The Series',
		ImageTags: { Primary: 'episode-search-tag' }
	}
];

const PEOPLE: BaseItemDto[] = [
	{
		Id: SEARCH_PERSON_ID,
		Name: 'Keanu Reeves',
		Type: 'Person',
		ImageTags: { Primary: 'keanu-tag' }
	}
];

const ARTISTS: BaseItemDto[] = [
	{
		Id: 'search-artist-matrix',
		Name: 'Matrix Artist',
		Type: 'Person',
		ImageTags: { Primary: 'artist-tag' }
	}
];

const STUDIOS: BaseItemDto[] = [
	{ Id: 'search-studio-warner', Name: 'Warner Bros.', Type: 'Studio' }
];

const VIDEOS: BaseItemDto[] = [
	{
		Id: 'search-video',
		Name: 'Matrix documentary',
		Type: 'Video',
		MediaType: 'Video',
		ImageTags: { Primary: 'video-tag' }
	}
];

const TITLES = new Map<string, string>();
for (const item of [
	...SUGGESTIONS,
	...MAIN_RESULTS,
	...PEOPLE,
	...ARTISTS,
	...STUDIOS,
	...VIDEOS
]) {
	if (item.Id) TITLES.set(item.Id, item.Name ?? item.Id);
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
	const title = escapeXml((TITLES.get(itemId) ?? itemId).toUpperCase());

	return `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="360" viewBox="0 0 240 360">
		<defs>
			<linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
				<stop offset="0" stop-color="hsl(${hue} 68% 18%)"/>
				<stop offset="1" stop-color="hsl(${(hue + 32) % 360} 58% 68%)"/>
			</linearGradient>
		</defs>
		<rect width="240" height="360" fill="url(#bg)"/>
		<path d="M0 360 L240 0 L240 108 L0 360 Z" fill="hsl(${(hue + 180) % 360} 62% 92%)" opacity="0.55"/>
		<text x="120" y="190" text-anchor="middle" font-family="ui-monospace, monospace" font-size="24" font-weight="700" fill="#fff" stroke="#000" stroke-width="3" paint-order="stroke">${title}</text>
	</svg>`;
}

function result(items: readonly BaseItemDto[]): unknown {
	return { Items: items, TotalRecordCount: items.length, StartIndex: 0 };
}

/**
 * Recherche servie sur le même modèle que `jellyfin-web@6d967b1` :
 * suggestions sans terme, résultat principal, vidéos, personnes/artistes,
 * studios. Les images sont des SVG à la volée, comme la grille des
 * bibliothèques (aucun PNG committé pour la recherche).
 */
export async function mockSearchRoutes(page: Page): Promise<void> {
	await page.route(
		(url) => url.pathname === '/Items',
		(route) => {
			const url = new URL(route.request().url());
			const searchTerm = url.searchParams.get('searchTerm');

			if (!searchTerm) {
				return route.fulfill({
					status: 200,
					contentType: 'application/json',
					body: JSON.stringify(result(SUGGESTIONS))
				});
			}

			const isVideo =
				url.searchParams.getAll('mediaTypes').join(',').length > 0 &&
				url.searchParams.getAll('excludeItemTypes').join(',').length > 0;

			return route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify(result(isVideo ? VIDEOS : MAIN_RESULTS))
			});
		}
	);

	await page.route(
		(url) => url.pathname === '/Persons',
		(route) => {
			const artists =
				new URL(route.request().url()).searchParams.getAll('personTypes').join(',').length > 0;
			return route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify(result(artists ? ARTISTS : PEOPLE))
			});
		}
	);

	await page.route(
		(url) => url.pathname === '/Studios',
		(route) =>
			route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify(result(STUDIOS))
			})
	);

	await page.route('**/Items/*/Images/**', (route) => {
		const itemId = /\/Items\/([^/]+)\/Images\//.exec(new URL(route.request().url()).pathname)?.[1];
		return route.fulfill({
			status: 200,
			contentType: 'image/svg+xml',
			body: svgArtwork(itemId ?? 'unknown')
		});
	});
}

export const SEARCH_FIXTURES = {
	suggestions: SUGGESTIONS,
	main: MAIN_RESULTS,
	people: PEOPLE,
	artists: ARTISTS,
	studios: STUDIOS,
	videos: VIDEOS
} as const;

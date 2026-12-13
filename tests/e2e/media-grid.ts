import type { Page } from '@playwright/test';
import { createHash } from 'node:crypto';

import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models';

export const GRID_MATRIX_ID = '7a6b5c4d3e2f10908172a3b4c5d6e7f8';

export type GridRoute = 'movies' | 'mixed' | 'homevideos';

const ROUTE_CONFIG: Record<
	GridRoute,
	{ itemType: BaseItemDto['Type']; count: number; prefix: string }
> = {
	movies: { itemType: 'Movie', count: 250, prefix: 'Film' },
	mixed: { itemType: 'Movie', count: 150, prefix: 'Mixte' },
	homevideos: { itemType: 'Video', count: 120, prefix: 'Vidéo' }
};

const GENRES = ['Action', 'Drame', 'Comédie'];
const OFFICIAL_RATINGS = ['PG-13', 'R'];
const STUDIOS = [{ Id: 'studio-warner', Name: 'Warner Bros.' }];
const PEOPLE = [
	{ Id: 'person-keanu', Name: 'Keanu Reeves', Type: 'Actor' },
	{ Id: 'person-carrie', Name: 'Carrie-Anne Moss', Type: 'Actor' }
] as NonNullable<BaseItemDto['People']>;

function gridItems(route: GridRoute): BaseItemDto[] {
	const { itemType, count, prefix } = ROUTE_CONFIG[route];

	return Array.from({ length: count }, (_, index) => {
		if (route === 'movies' && index === 0) {
			return {
				Id: GRID_MATRIX_ID,
				Name: 'The Matrix',
				Type: 'Movie',
				MediaType: 'Video',
				ProductionYear: 1999,
				Genres: ['Action', 'Science Fiction'],
				OfficialRating: 'R',
				Studios: STUDIOS,
				People: PEOPLE,
				ImageTags: { Primary: 'matrix-tag' }
			};
		}

		return {
			Id: `${route}-${String(index).padStart(3, '0')}`,
			Name: `${prefix} ${index}`,
			Type: itemType,
			MediaType: 'Video',
			ProductionYear: 2000 + (index % 20),
			Genres: [GENRES[index % GENRES.length]!],
			OfficialRating: OFFICIAL_RATINGS[index % OFFICIAL_RATINGS.length]!,
			Studios: STUDIOS,
			People: PEOPLE,
			ImageTags: { Primary: `${route}-tag-${index}` }
		};
	});
}

const ITEMS: Record<GridRoute, BaseItemDto[]> = {
	movies: gridItems('movies'),
	mixed: gridItems('mixed'),
	homevideos: gridItems('homevideos')
};

const TITLES = new Map<string, string>();
for (const items of Object.values(ITEMS)) {
	for (const item of items) {
		if (item.Id) TITLES.set(item.Id, item.Name ?? item.Id);
	}
}

function escapeXml(value: string): string {
	return value
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;')
		.replaceAll("'", '&apos;');
}

/**
 * Affiche SVG à la volée : teinte dérivée du hash de l'Id (même logique HSL
 * que `make-artwork.py`), titre de l'item. Aucun PNG par item dans le repo.
 */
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
		<text x="120" y="190" text-anchor="middle" font-family="ui-monospace, monospace" font-size="28" font-weight="700" fill="#fff" stroke="#000" stroke-width="3" paint-order="stroke">${title}</text>
	</svg>`;
}

function routeForRequest(includeTypes: string): GridRoute {
	if (includeTypes === 'Video') return 'homevideos';
	if (includeTypes.includes('Series')) return 'mixed';
	return 'movies';
}

function values(url: URL, key: string): string[] {
	return url.searchParams
		.getAll(key)
		.flatMap((value) => value.split(','))
		.filter(Boolean);
}

function filterItems(items: BaseItemDto[], url: URL): BaseItemDto[] {
	const genres = values(url, 'genres');
	const ratings = values(url, 'officialRatings');
	const years = values(url, 'years').map(Number);
	const studioIds = values(url, 'studioIds');
	const personIds = values(url, 'personIds');
	const alpha = url.searchParams.get('nameStartsWith');

	return items.filter((item) => {
		if (alpha) {
			const first = (item.Name ?? '').trim().charAt(0).toUpperCase();
			const matches =
				alpha === '#'
					? !/[A-Z]/.test(first)
					: first === alpha.toUpperCase();
			if (!matches) return false;
		}
		if (genres.length > 0 && !genres.some((genre) => item.Genres?.includes(genre))) return false;
		if (ratings.length > 0 && !ratings.includes(item.OfficialRating ?? '')) return false;
		if (years.length > 0 && !years.includes(item.ProductionYear ?? 0)) return false;
		if (
			studioIds.length > 0 &&
			!studioIds.some((studioId) => item.Studios?.some((studio) => studio.Id === studioId))
		) {
			return false;
		}
		if (
			personIds.length > 0 &&
			!personIds.some((personId) => item.People?.some((person) => person.Id === personId))
		) {
			return false;
		}
		return true;
	});
}

/** Routes de filtres (`/Items/Filters`, `/Items/Filters2`, `/Studios`, `/Persons`). */
export async function mockGridFilterRoutes(page: Page): Promise<void> {
	await page.route(
		(url) => url.pathname === '/Items/Filters',
		(route) =>
			route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({
					Genres: GENRES,
					OfficialRatings: OFFICIAL_RATINGS,
					Tags: ['noir'],
					Years: [1999, ...Array.from({ length: 20 }, (_, index) => 2000 + index)]
				})
			})
	);

	await page.route(
		(url) => url.pathname === '/Items/Filters2',
		(route) =>
			route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({
					Genres: GENRES.map((name, index) => ({ Id: `genre-${index}`, Name: name })),
					Tags: ['noir'],
					AudioLanguages: [{ Name: 'eng', Value: 'English' }],
					SubtitleLanguages: [{ Name: 'fra', Value: 'French' }]
				})
			})
	);

	await page.route(
		(url) => url.pathname === '/Studios',
		(route) =>
			route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({ Items: STUDIOS, TotalRecordCount: STUDIOS.length })
			})
	);

	await page.route(
		(url) => url.pathname === '/Persons',
		(route) =>
			route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({ Items: PEOPLE, TotalRecordCount: PEOPLE.length })
			})
	);
}

/**
 * Grille paginée pour les tests e2e et la porte visuelle.
 *
 * Les requêtes sont servies par route demandée dans l'URL courante, comme la
 * vraie page : `/Items` sans `parentId`, une page de 100, `TotalRecordCount`.
 * Les filtres (`genres`, `officialRatings`, `years`, `studioIds`, `personIds`)
 * sont appliqués aux fixtures, comme le ferait le serveur.
 */
export async function mockMediaGridRoutes(page: Page): Promise<void> {
	await page.route(
		(url) => url.pathname === '/Items',
		(route) => {
			const url = new URL(route.request().url());
			const includeTypes = url.searchParams.getAll('includeItemTypes').join(',');
			const key = routeForRequest(includeTypes);
			const items = filterItems(ITEMS[key], url);
			const startIndex = Number(url.searchParams.get('startIndex') ?? '0');
			const limit = Number(url.searchParams.get('limit') ?? '100');

			return route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({
					Items: items.slice(startIndex, startIndex + limit),
					TotalRecordCount: items.length,
					StartIndex: startIndex
				})
			});
		}
	);

	await mockGridFilterRoutes(page);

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

export function gridFixture(route: GridRoute): readonly BaseItemDto[] {
	return ITEMS[route];
}

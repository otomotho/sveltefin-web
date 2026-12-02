import type { Page } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models';

export const GRID_MATRIX_ID = '7a6b5c4d3e2f10908172a3b4c5d6e7f8';

const ARTWORK_DIR = join(
	dirname(fileURLToPath(import.meta.url)),
	'..',
	'..',
	'qa',
	'fixtures',
	'artwork',
	'e2e'
);

const GRID_ARTWORK_DIR = join(ARTWORK_DIR, 'grid');

export type GridRoute = 'movies' | 'mixed' | 'homevideos';

const ROUTE_CONFIG: Record<
	GridRoute,
	{ itemType: BaseItemDto['Type']; count: number; prefix: string }
> = {
	movies: { itemType: 'Movie', count: 250, prefix: 'Film' },
	mixed: { itemType: 'Movie', count: 150, prefix: 'Mixte' },
	homevideos: { itemType: 'Video', count: 120, prefix: 'Vidéo' }
};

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
				ImageTags: { Primary: 'matrix-tag' }
			};
		}

		return {
			Id: `${route}-${String(index).padStart(3, '0')}`,
			Name: `${prefix} ${index}`,
			Type: itemType,
			MediaType: 'Video',
			ProductionYear: 2000 + (index % 20),
			ImageTags: { Primary: `${route}-tag-${index}` }
		};
	});
}

const ITEMS: Record<GridRoute, BaseItemDto[]> = {
	movies: gridItems('movies'),
	mixed: gridItems('mixed'),
	homevideos: gridItems('homevideos')
};

function routeForRequest(includeTypes: string): GridRoute {
	if (includeTypes === 'Video') return 'homevideos';
	if (includeTypes.includes('Series')) return 'mixed';
	return 'movies';
}

/**
 * Grille paginée pour les tests e2e et la porte visuelle.
 *
 * Les requêtes sont servies par route demandée dans l'URL courante, comme la
 * vraie page : `/Items` sans `parentId`, une page de 100, `TotalRecordCount`.
 */
export async function mockMediaGridRoutes(page: Page): Promise<void> {
	const fallbackArtwork = readFileSync(join(ARTWORK_DIR, 'the-matrix.png'));

	await page.route((url) => url.pathname === '/Items', (route) => {
		const url = new URL(route.request().url());
		const includeTypes = url.searchParams.getAll('includeItemTypes').join(',');
		const key = routeForRequest(includeTypes);
		const items = ITEMS[key];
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
	});

	// Une affiche par item : `make-artwork.py` génère `grid/<Id>.png` avec le
	// titre et une teinte dérivés du nom, comme le provisioning QA.
	await page.route('**/Items/*/Images/**', (route) => {
		const itemId = /\/Items\/([^/]+)\/Images\//.exec(new URL(route.request().url()).pathname)?.[1];
		const candidate = itemId ? join(GRID_ARTWORK_DIR, `${itemId}.png`) : '';
		const body = candidate && existsSync(candidate) ? readFileSync(candidate) : fallbackArtwork;

		return route.fulfill({ status: 200, contentType: 'image/png', body });
	});
}

export function gridFixture(route: GridRoute): readonly BaseItemDto[] {
	return ITEMS[route];
}

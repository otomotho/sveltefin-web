import type { Page } from '@playwright/test';

import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models';

import { mockGridFilterRoutes } from './media-grid';

export const LIST_LIBRARY_ID = 'list-library';
export const LIST_SAGA_ID = 'list-saga';
export const LIST_90S_ID = 'list-90s';
export const LIST_EMPTY_ID = 'list-empty';
export const LIST_MATRIX_ID = 'list-movie-matrix';

const LIBRARY: BaseItemDto = {
	Id: LIST_LIBRARY_ID,
	Name: 'Vidéos perso',
	Type: 'CollectionFolder',
	CollectionType: 'folders',
	IsFolder: true,
	ImageTags: {}
};

const SAGA: BaseItemDto = {
	Id: LIST_SAGA_ID,
	Name: 'Saga Matrix',
	Type: 'Folder',
	IsFolder: true,
	ParentId: LIST_LIBRARY_ID,
	ImageTags: {}
};

const NINETIES: BaseItemDto = {
	Id: LIST_90S_ID,
	Name: 'Années 90',
	Type: 'Folder',
	IsFolder: true,
	ParentId: LIST_SAGA_ID,
	ImageTags: {}
};

const EMPTY: BaseItemDto = {
	Id: LIST_EMPTY_ID,
	Name: 'Dossier vide',
	Type: 'Folder',
	IsFolder: true,
	ParentId: LIST_LIBRARY_ID,
	ImageTags: {}
};

function movie(
	id: string,
	name: string,
	year: number,
	rating: number,
	added: string,
	genres: string[],
	runtimeMinutes: number
): BaseItemDto {
	return {
		Id: id,
		Name: name,
		Type: 'Movie',
		MediaType: 'Video',
		ParentId: LIST_SAGA_ID,
		SortName: name.toLocaleLowerCase('fr'),
		ProductionYear: year,
		CommunityRating: rating,
		DateCreated: added,
		RunTimeTicks: runtimeMinutes * 60 * 10_000_000,
		Genres: genres,
		ImageTags: { Primary: `${id}-tag` }
	};
}

const FILMS: BaseItemDto[] = [
	movie(LIST_MATRIX_ID, 'The Matrix', 1999, 8.7, '2024-01-02T00:00:00.0000000Z', ['Action'], 136),
	movie('list-movie-alien', 'Alien', 1979, 8.1, '2023-05-01T00:00:00.0000000Z', ['Horreur'], 117),
	movie('list-movie-heat', 'Heat', 1995, 8.3, '2022-09-12T00:00:00.0000000Z', ['Action'], 170),
	movie('list-movie-se7en', 'Se7en', 1995, 8.6, '2021-03-18T00:00:00.0000000Z', ['Drame'], 127),
	movie('list-movie-arrival', 'Arrival', 2016, 7.9, '2025-02-20T00:00:00.0000000Z', ['Drame'], 116),
	movie('list-movie-dune', 'Dune', 2021, 8.0, '2025-01-05T00:00:00.0000000Z', ['Action'], 155),
	movie('list-movie-br2049', 'Blade Runner 2049', 2017, 8.0, '2024-11-11T00:00:00.0000000Z', ['Drame'], 164),
	movie('list-movie-ran', 'Ran', 1985, 8.2, '2020-07-07T00:00:00.0000000Z', ['Drame'], 162)
];

const CHILDREN: Record<string, BaseItemDto[]> = {
	[LIST_LIBRARY_ID]: [SAGA, EMPTY],
	[LIST_SAGA_ID]: [NINETIES, ...FILMS],
	[LIST_90S_ID]: [FILMS[1]!, FILMS[2]!],
	[LIST_EMPTY_ID]: []
};

const ITEMS = new Map<string, BaseItemDto>([
	[LIBRARY.Id!, LIBRARY],
	[SAGA.Id!, SAGA],
	[NINETIES.Id!, NINETIES],
	[EMPTY.Id!, EMPTY],
	...FILMS.map((item) => [item.Id!, item] as const)
]);

function compare(left: BaseItemDto, right: BaseItemDto, key: string): number {
	switch (key) {
		case 'IsFolder':
			return Number(right.IsFolder === true) - Number(left.IsFolder === true);
		case 'ProductionYear':
			return (left.ProductionYear ?? 0) - (right.ProductionYear ?? 0);
		case 'Runtime':
			return (left.RunTimeTicks ?? 0) - (right.RunTimeTicks ?? 0);
		case 'CommunityRating':
			return (left.CommunityRating ?? 0) - (right.CommunityRating ?? 0);
		case 'DateCreated':
			return (left.DateCreated ?? '').localeCompare(right.DateCreated ?? '');
		default:
			return (left.SortName ?? left.Name ?? '').localeCompare(
				right.SortName ?? right.Name ?? '',
				'fr'
			);
	}
}

function sortItems(items: BaseItemDto[], url: URL): BaseItemDto[] {
	const keys = url.searchParams
		.getAll('sortBy')
		.flatMap((value) => value.split(','))
		.filter(Boolean);
	if (keys.length === 0) return items;

	const order = url.searchParams.getAll('sortOrder').join(',') || 'Ascending';
	const direction = order === 'Descending' ? -1 : 1;

	return [...items].sort((left, right) => {
		for (const key of keys) {
			const result = compare(left, right, key);
			if (result !== 0) return result * direction;
		}
		return 0;
	});
}

function filterItems(items: BaseItemDto[], url: URL): BaseItemDto[] {
	const genres = url.searchParams
		.getAll('genres')
		.flatMap((value) => value.split(','))
		.filter(Boolean);
	const years = url.searchParams
		.getAll('years')
		.flatMap((value) => value.split(','))
		.map(Number)
		.filter(Number.isFinite);

	return items.filter((item) => {
		if (genres.length > 0 && !genres.some((genre) => item.Genres?.includes(genre))) return false;
		if (years.length > 0 && !years.includes(item.ProductionYear ?? 0)) return false;
		return true;
	});
}

/**
 * Arborescence de dossiers et réponses `/Items` de `#/list`.
 *
 * Même contrat que le serveur : `/Items?parentId=…` rend les enfants directs,
 * `limit`/`startIndex` paginent, `sortBy`/`sortOrder` trient et les filtres
 * genres/années s'appliquent aux fixtures.
 */
export async function mockListRoutes(page: Page): Promise<void> {
	await page.route(
		(url) => url.pathname === '/Items',
		(route) => {
			const url = new URL(route.request().url());
			const parentId = url.searchParams.get('parentId') ?? '';
			const startIndex = Number(url.searchParams.get('startIndex') ?? '0');
			const limit = Number(url.searchParams.get('limit') ?? '100');
			const items = sortItems(filterItems(CHILDREN[parentId] ?? [], url), url);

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

	await page.route(
		(url) => /^\/Items\/[^/]+$/.test(url.pathname),
		(route) => {
			const id = decodeURIComponent(new URL(route.request().url()).pathname.split('/').at(-1) ?? '');
			const item = ITEMS.get(id);
			if (!item) return route.fulfill({ status: 404, body: '' });
			return route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify(item)
			});
		}
	);

	await mockGridFilterRoutes(page);

	await page.route('**/Items/*/Images/Primary*', (route) =>
		route.fulfill({
			status: 200,
			contentType: 'image/svg+xml',
			body: '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="360"><rect width="240" height="360" fill="#234"/></svg>'
		})
	);
}

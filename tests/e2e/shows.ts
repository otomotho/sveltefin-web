import type { Page } from '@playwright/test';
import { createHash } from 'node:crypto';

import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models';

import { mockGridFilterRoutes } from './media-grid';

export const SHOWS_SERIES_ID = '5e4d3c2b1a09182736455463728190a1';
export const SHOWS_SEASON_ID = 'shows-season-1';
export const SHOWS_EPISODE_ID = 'shows-episode-1';
export const SHOWS_UNAIRED_EPISODE_ID = 'shows-episode-2';
export const SHOWS_SECOND_SERIES_ID = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
export const SHOWS_THIRD_SERIES_ID = 'b2c3d4e5f60718293a4b5c6d7e8f90a1';

const SERIES: BaseItemDto[] = [
	{
		Id: SHOWS_SERIES_ID,
		Name: 'Severance',
		SortName: 'severance',
		Type: 'Series',
		MediaType: 'Video',
		ProductionYear: 2022,
		ImageTags: { Primary: 'severance-tag' },
		BackdropImageTags: ['severance-backdrop']
	},
	{
		Id: SHOWS_SECOND_SERIES_ID,
		Name: 'Dark',
		SortName: 'dark',
		Type: 'Series',
		MediaType: 'Video',
		ProductionYear: 2017,
		ImageTags: { Primary: 'dark-tag' },
		BackdropImageTags: []
	},
	{
		Id: SHOWS_THIRD_SERIES_ID,
		Name: 'The Bear',
		SortName: 'the bear',
		Type: 'Series',
		MediaType: 'Video',
		ProductionYear: 2022,
		ImageTags: { Primary: 'bear-tag' },
		BackdropImageTags: []
	}
];

const SEASON: BaseItemDto = {
	Id: SHOWS_SEASON_ID,
	Name: 'Saison 1',
	Type: 'Season',
	SeriesId: SHOWS_SERIES_ID,
	SeriesName: 'Severance',
	IndexNumber: 1,
	IsFolder: true,
	RunTimeTicks: 0,
	ImageTags: {}
};

const EPISODE: BaseItemDto = {
	Id: SHOWS_EPISODE_ID,
	Name: 'Good News About Hell',
	Type: 'Episode',
	MediaType: 'Video',
	SeriesId: SHOWS_SERIES_ID,
	SeriesName: 'Severance',
	SeasonId: SHOWS_SEASON_ID,
	SeasonName: 'Saison 1',
	ParentIndexNumber: 1,
	IndexNumber: 1,
	RunTimeTicks: 3_300_000_000,
	ImageTags: {},
	BackdropImageTags: [],
	UserData: {
		Key: SHOWS_EPISODE_ID,
		PlayedPercentage: 38,
		Played: false,
		PlaybackPositionTicks: 0
	}
};

const UNAIRED_EPISODE: BaseItemDto = {
	...EPISODE,
	Id: SHOWS_UNAIRED_EPISODE_ID,
	Name: 'Hell of a Week',
	IndexNumber: 2,
	PremiereDate: '2999-01-01T00:00:00.0000000Z',
	UserData: {
		Key: SHOWS_UNAIRED_EPISODE_ID,
		PlayedPercentage: 0,
		Played: false,
		PlaybackPositionTicks: 0
	}
};

const ITEM_TITLES = new Map<string, string>(
	SERIES.map((item) => [item.Id ?? '', item.Name ?? ''])
);
ITEM_TITLES.set(SHOWS_SEASON_ID, 'Saison 1');
ITEM_TITLES.set(SHOWS_EPISODE_ID, 'Good News About Hell');
ITEM_TITLES.set(SHOWS_UNAIRED_EPISODE_ID, 'Hell of a Week');

function escapeXml(value: string): string {
	return value
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;')
		.replaceAll("'", '&apos;');
}

/** Affiche SVG déterministe (même logique HSL que `media-grid.ts`). */
function svgArtwork(itemId: string): string {
	const digest = createHash('sha256').update(itemId).digest();
	const hue = (((digest[0] ?? 0) << 8) | (digest[1] ?? 0)) % 360;
	const title = escapeXml((ITEM_TITLES.get(itemId) ?? itemId).toUpperCase());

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

function page(items: BaseItemDto[], startIndex: number, limit: number) {
	return {
		Items: items.slice(startIndex, startIndex + limit),
		TotalRecordCount: items.length,
		StartIndex: startIndex
	};
}

/**
 * Séries, saisons et épisodes pour `#/tv` et le parcours de navigation.
 *
 * À enregistrer **après** `signInWithFixture` : le gestionnaire d'images gagne
 * sur le 404 des affiches inconnues de l'accueil.
 */
export async function mockShowsRoutes(pageRef: Page): Promise<void> {
	await mockGridFilterRoutes(pageRef);
	const json = (
		route: import('@playwright/test').Route,
		body: unknown,
		status = 200
	): Promise<void> =>
		route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

	await pageRef.route((url) => url.pathname === '/Items', (route) => {
		const params = new URL(route.request().url()).searchParams;
		const startIndex = Number(params.get('startIndex') ?? '0');
		const limit = Number(params.get('limit') ?? '100');
		return json(route, page(SERIES, startIndex, limit));
	});

	await pageRef.route((url) => /^\/Shows\/[^/]+\/Seasons$/.test(url.pathname), (route) =>
		json(route, page([SEASON], 0, 100))
	);
	await pageRef.route((url) => /^\/Shows\/[^/]+\/Episodes$/.test(url.pathname), (route) =>
		json(route, page([EPISODE, UNAIRED_EPISODE], 0, 100))
	);
	await pageRef.route((url) => url.pathname === '/Shows/NextUp', (route) =>
		json(route, page([EPISODE], 0, 24))
	);
	await pageRef.route((url) => /^\/Items\/[^/]+\/Similar$/.test(url.pathname), (route) =>
		json(route, page(SERIES.filter((item) => item.Id !== routeIdOf(route)), 0, 12))
	);

	await pageRef.route((url) => /^\/Items\/[^/]+$/.test(url.pathname), (route) => {
		const id = routeIdOf(route);
		const item =
			SERIES.find((entry) => entry.Id === id) ??
			(id === SHOWS_SEASON_ID
				? SEASON
				: id === SHOWS_EPISODE_ID
					? EPISODE
					: id === SHOWS_UNAIRED_EPISODE_ID
						? UNAIRED_EPISODE
						: null);
		if (!item) return json(route, { message: 'missing' }, 404);
		return json(route, item);
	});

	await pageRef.route((url) => /^\/UserFavoriteItems\/[^/]+$/.test(url.pathname), (route) =>
		json(route, { IsFavorite: true })
	);
	await pageRef.route((url) => /^\/UserPlayedItems\/[^/]+$/.test(url.pathname), (route) =>
		json(route, { Played: true })
	);

	await pageRef.route((url) => url.pathname.includes('/Images/'), (route) => {
		const itemId = /\/Items\/([^/]+)\/Images\//.exec(
			new URL(route.request().url()).pathname
		)?.[1];

		return route.fulfill({
			status: 200,
			contentType: 'image/svg+xml',
			body: svgArtwork(itemId ?? 'unknown')
		});
	});
	// Ré-enregistré en dernier : le catch-all `/Items/{id}` ci-dessus matche
	// aussi `/Items/Filters` et `/Items/Filters2`.
	await mockGridFilterRoutes(pageRef);
}

function routeIdOf(route: import('@playwright/test').Route): string {
	return new URL(route.request().url()).pathname.split('/')[2] ?? '';
}

export function showsFixture(): readonly BaseItemDto[] {
	return SERIES;
}

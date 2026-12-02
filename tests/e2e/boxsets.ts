import type { Page } from '@playwright/test';
import { createHash } from 'node:crypto';

import type { BaseItemDto, BaseItemDtoQueryResult } from '@jellyfin/sdk/lib/generated-client/models';

import { resumeMovie } from '../fixtures/api/home';
import { mockGridFilterRoutes } from './media-grid';

const SERVER_ID = '9c8f0e0a1b2c4d3e8f7a6b5c4d3e2f10';
export const BOXSET_ID = 'b0c5e710000000000000000000000025';
export const BOXSET_MATRIX_ID = '7a6b5c4d3e2f10908172a3b4c5d6e7f8';
export const BOXSET_SERIES_ID = '5e4d3c2b1a09182736455463728190a1';

const series: BaseItemDto = {
	Name: 'Severance',
	ServerId: SERVER_ID,
	Id: BOXSET_SERIES_ID,
	Type: 'Series',
	MediaType: 'Video',
	IsFolder: true,
	RunTimeTicks: 0,
	ProductionYear: 2022,
	ImageTags: { Primary: 'severance-poster' },
	BackdropImageTags: []
};

export const boxset: BaseItemDto = {
	Name: 'The Matrix Collection',
	ServerId: SERVER_ID,
	Id: BOXSET_ID,
	Type: 'BoxSet',
	IsFolder: true,
	RunTimeTicks: 0,
	ImageTags: { Primary: 'boxset-poster' },
	BackdropImageTags: []
};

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

function svgArtwork(title: string): string {
	const digest = createHash('sha256').update(title).digest();
	const hue = (((digest[0] ?? 0) << 8) | (digest[1] ?? 0)) % 360;

	return `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="360" viewBox="0 0 240 360">
		<defs>
			<linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
				<stop offset="0" stop-color="hsl(${hue} 68% 18%)"/>
				<stop offset="1" stop-color="hsl(${(hue + 32) % 360} 58% 68%)"/>
			</linearGradient>
		</defs>
		<rect width="240" height="360" fill="url(#bg)"/>
		<text x="120" y="190" text-anchor="middle" font-family="ui-monospace, monospace" font-size="24" font-weight="700" fill="#fff" stroke="#000" stroke-width="3" paint-order="stroke">${escapeXml(title.toUpperCase())}</text>
	</svg>`;
}

const ARTWORK: ReadonlyMap<string, string> = new Map([
	[BOXSET_ID, svgArtwork(boxset.Name ?? BOXSET_ID)],
	[BOXSET_MATRIX_ID, svgArtwork(resumeMovie.Name ?? BOXSET_MATRIX_ID)],
	[BOXSET_SERIES_ID, svgArtwork(series.Name ?? BOXSET_SERIES_ID)]
]);

export interface BoxsetMockOptions {
	/** Simule un refus serveur sur le retrait (rollback visuel). */
	readonly failRemove?: boolean;
}

export interface BoxsetRequests {
	readonly removes: Array<{ pathname: string; ids: string[] }>;
	readonly adds: Array<{ pathname: string; ids: string[] }>;
}

/**
 * Routes des coffrets pour les tests e2e et la porte visuelle.
 *
 * Enregistrer **après** `mockDetailsRoutes` : le handler `/Items` de ce module
 * répond aux requêtes de collection (BoxSet ou `parentId` = collection) et
 * délègue les autres à la page détails via `route.fallback()`.
 */
export async function mockBoxsetRoutes(
	page: Page,
	options: BoxsetMockOptions = {}
): Promise<BoxsetRequests> {
	await mockGridFilterRoutes(page);
	const removed = new Set<string>();
	const requests: BoxsetRequests = { removes: [], adds: [] };

	const json = (
		route: import('@playwright/test').Route,
		body: unknown,
		status = 200
	): Promise<void> =>
		route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

	// La collection n'est pas dans la table d'items de `mockDetailsRoutes` :
	// ce handler, enregistré après, sert sa fiche aux détails.
	await page.route((url) => url.pathname === `/Items/${BOXSET_ID}`, (route) =>
		json(route, boxset)
	);

	await page.route((url) => url.pathname === '/Items', (route) => {
		const url = new URL(route.request().url());
		const types = url.searchParams.getAll('includeItemTypes').join(',');
		if (types.includes('BoxSet')) return json(route, query([boxset]));

		const parentId = url.searchParams.get('parentId');
		if (parentId === BOXSET_ID) {
			const items = [resumeMovie, series].filter(
				(item) => item.Id !== undefined && !removed.has(item.Id)
			);
			return json(route, query(items));
		}

		return route.fallback();
	});

	await page.route((url) => /^\/Collections\/[^/]+\/Items$/.test(url.pathname), (route) => {
		const url = new URL(route.request().url());
		const ids = url.searchParams.getAll('ids');
		const method = route.request().method();

		if (method === 'DELETE') {
			requests.removes.push({ pathname: url.pathname, ids });
			if (options.failRemove) return json(route, { message: 'boom' }, 500);
			for (const id of ids) removed.add(id);
			return route.fulfill({ status: 204, body: '' });
		}

		requests.adds.push({ pathname: url.pathname, ids });
		return route.fulfill({ status: 204, body: '' });
	});

	await page.route('**/Items/*/Images/Primary*', (route) => {
		const itemId = /\/Items\/([^/]+)\/Images\/Primary/.exec(
			new URL(route.request().url()).pathname
		)?.[1];
		const body = ARTWORK.get(itemId ?? '');

		if (!body) return route.fulfill({ status: 404, body: '' });
		return route.fulfill({ status: 200, contentType: 'image/svg+xml', body });
	});

	return requests;
}

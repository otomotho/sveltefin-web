import type { Page } from '@playwright/test';

import { mockGridFilterRoutes } from './media-grid';

import type {
	BaseItemDto,
	BaseItemDtoQueryResult
} from '@jellyfin/sdk/lib/generated-client/models';

export const MIXED_PLAYLIST_ID = 'pl-mixte';
export const JAZZ_PLAYLIST_ID = 'pl-jazz';

const PLAYLISTS: BaseItemDto[] = [
	{
		Id: MIXED_PLAYLIST_ID,
		Name: 'Soirée mixte',
		Type: 'Playlist',
		ChildCount: 3,
		ImageTags: { Primary: 'mixed-cover' }
	},
	{
		Id: JAZZ_PLAYLIST_ID,
		Name: 'Jazz du matin',
		Type: 'Playlist',
		ChildCount: 12,
		ImageTags: { Primary: 'jazz-cover' }
	},
	{
		Id: 'pl-vide',
		Name: 'Liste vide',
		Type: 'Playlist',
		ChildCount: 0,
		ImageTags: { Primary: 'empty-cover' }
	}
];

/** Ordre volontairement non alphabétique (Zulu, Alpha, Mike). */
const ITEMS: BaseItemDto[] = [
	{
		Id: 'item-zulu',
		Name: 'Zulu',
		Type: 'Movie',
		MediaType: 'Video',
		RunTimeTicks: 54000000000,
		ImageTags: { Primary: 'zulu-cover' }
	},
	{
		Id: 'item-alpha',
		Name: 'Alpha',
		Type: 'Audio',
		MediaType: 'Audio',
		Album: 'Premier album',
		AlbumArtists: [{ Name: 'Artiste', Id: 'artist-1' }],
		RunTimeTicks: 2100000000,
		ImageTags: { Primary: 'alpha-cover' }
	},
	{
		Id: 'item-mike',
		Name: 'Mike',
		Type: 'Episode',
		MediaType: 'Video',
		SeriesName: 'Une série',
		RunTimeTicks: 18000000000,
		ImageTags: { Primary: 'mike-cover' }
	}
];

/** Entrées du serveur : deux occurrences du même média ont deux ids d'entrée. */
function withEntries(items: BaseItemDto[], prefix: string): BaseItemDto[] {
	return items.map((item, index) => ({ ...item, PlaylistItemId: `${prefix}-entry-${index + 1}` }));
}

const PLAYLIST_ITEMS: Record<string, BaseItemDto[]> = {
	[MIXED_PLAYLIST_ID]: withEntries(ITEMS, 'mix'),
	[JAZZ_PLAYLIST_ID]: withEntries(ITEMS.slice(1, 2), 'jazz'),
	'pl-vide': []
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

/** Libellés courts : une vignette ne doit jamais rogner son texte. */
const ARTWORK_LABEL: Record<string, string> = {
	[MIXED_PLAYLIST_ID]: 'MIXTE',
	[JAZZ_PLAYLIST_ID]: 'JAZZ',
	'pl-vide': 'VIDE',
	'item-zulu': 'ZULU',
	'item-alpha': 'ALPHA',
	'item-mike': 'MIKE'
};

/** Affiche SVG déterministe : la capture montre une vraie vignette, sans PNG committé. */
function svgArtwork(itemId: string): string {
	const title = escapeXml(ARTWORK_LABEL[itemId] ?? 'ITEM');
	const hue = (itemId.length * 47) % 360;

	return `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 240 240">
		<defs>
			<linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
				<stop offset="0" stop-color="hsl(${hue} 64% 20%)"/>
				<stop offset="1" stop-color="hsl(${(hue + 32) % 360} 56% 62%)"/>
			</linearGradient>
		</defs>
		<rect width="240" height="240" fill="url(#bg)"/>
		<text x="120" y="128" text-anchor="middle" font-family="ui-monospace, monospace" font-size="26" font-weight="700" fill="#fff" stroke="#000" stroke-width="3" paint-order="stroke">${title}</text>
	</svg>`;
}

/**
 * Playlists de test : liste `/Items?includeItemTypes=Playlist`, détail via
 * `/Items/{id}` et éléments via `/Playlists/{id}/Items` (ordre serveur).
 */
export async function mockPlaylistsRoutes(page: Page): Promise<void> {
	await mockGridFilterRoutes(page);
	await page.route(
		(url) => url.pathname === '/Items',
		(route) => {
			const url = new URL(route.request().url());
			const includeTypes = url.searchParams.getAll('includeItemTypes').join(',');
			if (includeTypes.includes('Playlist')) {
				return route.fulfill({
					status: 200,
					contentType: 'application/json',
					body: JSON.stringify(query(PLAYLISTS))
				});
			}

			return route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify(query([]))
			});
		}
	);

	await page.route(
		(url) => /^\/Playlists\/[^/]+\/Items$/.test(url.pathname),
		(route) => {
			const playlistId = new URL(route.request().url()).pathname.split('/')[2] ?? '';
			return route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify(query(PLAYLIST_ITEMS[playlistId] ?? []))
			});
		}
	);

	await page.route(
		(url) => /^\/Items\/[^/]+$/.test(url.pathname),
		(route) => {
			const id = new URL(route.request().url()).pathname.split('/')[2] ?? '';
			const playlist = PLAYLISTS.find((item) => item.Id === id);
			if (!playlist) {
				return route.fulfill({
					status: 404,
					contentType: 'application/json',
					body: JSON.stringify({ message: 'missing' })
				});
			}

			return route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify(playlist)
			});
		}
	);

	await page.route(
		(url) => /^\/Playlists\/[^/]+\/Users\/[^/]+$/.test(url.pathname),
		(route) =>
			route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({ UserId: 'fixture-user', CanEdit: true })
			})
	);

	await page.route(
		(url) => /^\/Playlists\/[^/]+$/.test(url.pathname),
		(route) =>
			route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({ OpenAccess: false, Shares: [], ItemIds: [] })
			})
	);

	await page.route(
		(url) => /^\/Items\/[^/]+\/Images\/[^/]+$/.test(url.pathname),
		(route) => {
			const id = new URL(route.request().url()).pathname.split('/')[2] ?? '';
			return route.fulfill({
				status: 200,
				contentType: 'image/svg+xml',
				body: svgArtwork(id)
			});
		}
	);
	await mockGridFilterRoutes(page);
}

/** Liste vide, pour la capture de l'état vide. */
export async function mockEmptyPlaylists(page: Page): Promise<void> {
	await page.route(
		(url) => url.pathname === '/Items',
		(route) =>
			route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify(query([]))
			})
	);
	await mockGridFilterRoutes(page);
}

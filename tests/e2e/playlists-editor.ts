import type { Page } from '@playwright/test';

import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models';

import { mockGridFilterRoutes } from './media-grid';

export const EDIT_PLAYLIST_ID = 'pl-edit';
export const CREATED_PLAYLIST_ID = 'pl-created';

export const MEDIA_ITEMS: BaseItemDto[] = [
	{ Id: 'media-1', Name: 'Film un', Type: 'Movie', MediaType: 'Video' },
	{ Id: 'media-2', Name: 'Film deux', Type: 'Movie', MediaType: 'Video' },
	{ Id: 'media-3', Name: 'Film trois', Type: 'Movie', MediaType: 'Video' }
];

function editableItems(): BaseItemDto[] {
	return [
		{ ...MEDIA_ITEMS[0]!, PlaylistItemId: 'entry-zulu', Name: 'Zulu' },
		{ ...MEDIA_ITEMS[1]!, PlaylistItemId: 'entry-alpha', Name: 'Alpha' },
		{ ...MEDIA_ITEMS[2]!, PlaylistItemId: 'entry-mike', Name: 'Mike' }
	];
}

function svgArtwork(itemId: string): string {
	const title = (
		itemId.includes('zulu') ? 'ZULU' : itemId.includes('alpha') ? 'ALPHA' : 'MIKE'
	).slice(0, 8);
	const hue = (itemId.length * 53) % 360;

	return `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 240 240">
		<rect width="240" height="240" fill="hsl(${hue} 60% 30%)"/>
		<text x="120" y="128" text-anchor="middle" font-family="ui-monospace, monospace" font-size="26" font-weight="700" fill="#fff">${title}</text>
	</svg>`;
}

/**
 * Playlist éditable stateful : le serveur simulé garde l'ordre entre deux
 * chargements, ce qui prouve qu'un réordonnancement n'est pas perdu au reload.
 */
export async function mockPlaylistEditorRoutes(page: Page): Promise<void> {
	await mockGridFilterRoutes(page);

	let name = 'Soirée éditable';
	let items = editableItems();
	let isPublic = false;
	let deleted = false;
	const created: BaseItemDto[] = [];

	await page.route(
		(url) => url.pathname === '/Items',
		(route) => {
			const url = new URL(route.request().url());
			const includeTypes = url.searchParams.getAll('includeItemTypes').join(',');

			if (includeTypes.includes('Playlist')) {
				const playlists: BaseItemDto[] = [
					{
						Id: EDIT_PLAYLIST_ID,
						Name: name,
						Type: 'Playlist',
						ChildCount: items.length,
						ImageTags: { Primary: 'edit-cover' }
					},
					...created
				];
				return route.fulfill({
					status: 200,
					contentType: 'application/json',
					body: JSON.stringify({
						Items: playlists,
						TotalRecordCount: playlists.length,
						StartIndex: 0
					})
				});
			}

			return route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({
					Items: MEDIA_ITEMS,
					TotalRecordCount: MEDIA_ITEMS.length,
					StartIndex: 0
				})
			});
		}
	);

	await page.route(
		(url) => /^\/Playlists\/[^/]+\/Users\/[^/]+$/.test(url.pathname),
		(route) =>
			route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({ UserId: 'u1', CanEdit: true })
			})
	);

	await page.route(
		(url) => /^\/Playlists\/[^/]+\/Items\/[^/]+\/Move\/\d+$/.test(url.pathname),
		(route) => {
			const [, , , , entryId, , newIndex] = new URL(route.request().url()).pathname.split('/');
			const from = items.findIndex((item) => item.PlaylistItemId === entryId);
			if (from < 0) return route.fulfill({ status: 404, body: '{}' });
			const [moved] = items.splice(from, 1);
			items.splice(Number(newIndex), 0, moved!);
			return route.fulfill({ status: 204, body: '' });
		}
	);

	await page.route(
		(url) => /^\/Playlists\/[^/]+\/Items$/.test(url.pathname) && url.searchParams.has('entryIds'),
		(route) => {
			const entryIds = new URL(route.request().url()).searchParams.getAll('entryIds');
			items = items.filter((item) => !entryIds.includes(item.PlaylistItemId ?? ''));
			return route.fulfill({ status: 204, body: '' });
		}
	);

	await page.route(
		(url) => /^\/Playlists\/[^/]+\/Items$/.test(url.pathname),
		(route) => {
			if (route.request().method() === 'POST') {
				// Ajout en lot : on répond sans muter l'ordre existant.
				return route.fulfill({ status: 204, body: '' });
			}
			return route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({
					Items: items,
					TotalRecordCount: items.length,
					StartIndex: 0
				})
			});
		}
	);

	await page.route(
		(url) => url.pathname === '/Playlists',
		(route) => {
			const body = JSON.parse(route.request().postData() ?? '{}') as {
				Name?: string;
				IsPublic?: boolean;
			};
			name = body.Name ?? name;
			isPublic = body.IsPublic === true;
			created.push({
				Id: CREATED_PLAYLIST_ID,
				Name: body.Name ?? 'Nouvelle liste',
				Type: 'Playlist',
				ChildCount: 0
			});
			return route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({ Id: CREATED_PLAYLIST_ID })
			});
		}
	);

	await page.route(
		(url) => /^\/Playlists\/[^/]+$/.test(url.pathname),
		(route) => {
			if (route.request().method() === 'POST') {
				const body = JSON.parse(route.request().postData() ?? '{}') as { Name?: string };
				if (body.Name) name = body.Name;
				return route.fulfill({ status: 204, body: '' });
			}
			return route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({ OpenAccess: isPublic, Shares: [], ItemIds: [] })
			});
		}
	);

	await page.route(
		(url) =>
			/^\/Items\/[^/]+$/.test(url.pathname) &&
			!['Filters', 'Filters2'].includes(url.pathname.split('/')[2] ?? ''),
		(route) => {
			const id = new URL(route.request().url()).pathname.split('/')[2] ?? '';
			if (route.request().method() === 'DELETE') {
				deleted = true;
				return route.fulfill({ status: 204, body: '' });
			}
			if (deleted && id === EDIT_PLAYLIST_ID) {
				return route.fulfill({ status: 404, body: '{}' });
			}
			if (id === 'pl-mixte') {
				return route.fulfill({
					status: 200,
					contentType: 'application/json',
					body: JSON.stringify({
						Id: 'pl-mixte',
						Name: 'Soirée mixte',
						Type: 'Playlist',
						ChildCount: 3
					})
				});
			}
			if (id === CREATED_PLAYLIST_ID) {
				return route.fulfill({
					status: 200,
					contentType: 'application/json',
					body: JSON.stringify({
						Id: CREATED_PLAYLIST_ID,
						Name: name,
						Type: 'Playlist',
						ChildCount: 0
					})
				});
			}
			return route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({
					Id: EDIT_PLAYLIST_ID,
					Name: name,
					Type: 'Playlist',
					ChildCount: items.length,
					ImageTags: { Primary: 'edit-cover' },
					CanDelete: true
				})
			});
		}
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
}

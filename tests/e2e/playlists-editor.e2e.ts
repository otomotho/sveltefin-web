import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

import { MIXED_PLAYLIST_ID, mockPlaylistsRoutes } from './playlists';
import {
	EDIT_PLAYLIST_ID,
	CREATED_PLAYLIST_ID,
	mockPlaylistEditorRoutes
} from './playlists-editor';
import { signInWithFixture } from './session';

const SCREENSHOTS = 'qa/visual/playlists-editor';

test.use({ serviceWorkers: 'block' });

test.beforeEach(async ({ page }) => {
	await signInWithFixture(page);
	await mockPlaylistsRoutes(page);
	await mockPlaylistEditorRoutes(page);
});

function watchConsole(page: Page): { errors: string[] } {
	const errors: string[] = [];
	page.on('console', (message) => {
		if (message.type() === 'error') errors.push(message.text());
	});
	page.on('pageerror', (error) => errors.push(error.message));
	return { errors };
}

async function rowNames(page: Page): Promise<string[]> {
	return page.getByTestId('playlist-item').locator('.playlist-title').allTextContents();
}

test.describe('porte visuelle', () => {
	mkdirSync(SCREENSHOTS, { recursive: true });

	const viewports = [
		{ name: '390x844', width: 390, height: 844 },
		{ name: '1440x900', width: 1440, height: 900 }
	];

	for (const viewport of viewports) {
		test(`creation ${viewport.name}`, async ({ page }) => {
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.goto('/web/#/playlists');
			await page.getByTestId('new-playlist-button').click();
			await expect(page.getByTestId('playlist-editor-dialog')).toBeVisible();
			await page.screenshot({ path: `${SCREENSHOTS}/creation-${viewport.name}.png` });

			await page.getByTestId('playlist-name').fill('Liste du soir');
			await page.getByTestId('playlist-save').click();
			await expect(page).toHaveURL(new RegExp(`#/details\\?id=${CREATED_PLAYLIST_ID}$`));
			await expect(page.getByRole('heading', { level: 1, name: 'Liste du soir' })).toBeVisible();
		});

		test(`reordonne ${viewport.name}`, async ({ page }) => {
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.goto(`/web/#/details?id=${EDIT_PLAYLIST_ID}`);
			await expect(page.getByTestId('playlist-item')).toHaveCount(3);

			await page.getByRole('button', { name: 'Monter : Mike' }).click();
			await expect
				.poll(() => rowNames(page))
				.toEqual(['Zulu', 'Mike', 'Alpha']);
			await page.screenshot({ path: `${SCREENSHOTS}/reordonne-${viewport.name}.png` });

			// Reload complet : l'ordre vient du serveur, aucune perte.
			await page.reload();
			await expect(page.getByTestId('playlist-item')).toHaveCount(3);
			expect(await rowNames(page)).toEqual(['Zulu', 'Mike', 'Alpha']);
		});

		test(`echec de reordonnancement ${viewport.name}`, async ({ page }) => {
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.route(
				(url) => /^\/Playlists\/[^/]+\/Items\/[^/]+\/Move\/\d+$/.test(url.pathname),
				(route) => route.fulfill({ status: 500, body: '{}' })
			);

			await page.goto(`/web/#/details?id=${EDIT_PLAYLIST_ID}`);
			await expect(page.getByTestId('playlist-item')).toHaveCount(3);
			await page.getByRole('button', { name: 'Monter : Mike' }).click();

			await expect(page.getByTestId('playlist-order-error')).toBeVisible();
			expect(await rowNames(page)).toEqual(['Zulu', 'Alpha', 'Mike']);
			await page.screenshot({ path: `${SCREENSHOTS}/echec-reordonnancement-${viewport.name}.png` });
		});
	}
});

test('glisser-deposer : l’ordre envoyé au serveur survit au reload', async ({ page }) => {
	const moves: string[] = [];
	page.on('request', (request) => {
		const url = new URL(request.url());
		if (/\/Move\/\d+$/.test(url.pathname)) moves.push(`${request.method()} ${url.pathname}`);
	});

	await page.goto(`/web/#/details?id=${EDIT_PLAYLIST_ID}`);
	await expect(page.getByTestId('playlist-item')).toHaveCount(3);

	await page.getByTestId('playlist-item').nth(2).dragTo(page.getByTestId('playlist-item').nth(0));
	await expect.poll(() => rowNames(page)).toEqual(['Mike', 'Zulu', 'Alpha']);
	expect(moves).toEqual([`POST /Playlists/${EDIT_PLAYLIST_ID}/Items/entry-mike/Move/0`]);

	await page.reload();
	await expect(page.getByTestId('playlist-item')).toHaveCount(3);
	expect(await rowNames(page)).toEqual(['Mike', 'Zulu', 'Alpha']);
});

test('suppression : confirmation puis retour a la liste', async ({ page }) => {
	await page.goto(`/web/#/details?id=${EDIT_PLAYLIST_ID}`);
	await expect(page.getByTestId('details-delete-playlist')).toBeVisible();
	await page.getByTestId('details-delete-playlist').click();
	await page.getByTestId('confirm-delete').click();
	await expect(page).toHaveURL(/#\/playlists$/);
});

test('selection multiple de grille : un seul lot pour la playlist', async ({ page }) => {
	const batches: string[][] = [];
	page.on('request', (request) => {
		const url = new URL(request.url());
		if (request.method() === 'POST' && url.pathname === `/Playlists/${EDIT_PLAYLIST_ID}/Items`) {
			batches.push(url.searchParams.getAll('ids'));
		}
	});

	await page.goto('/web/#/movies');
	await expect(page.getByTestId('media-grid-item')).toHaveCount(3);
	await page.getByTestId('select-mode-toggle').click();
	const boxes = page.getByTestId('media-grid-checkbox');
	await boxes.nth(0).check();
	await boxes.nth(1).check();
	await expect(page.getByTestId('media-list-selection-count')).toContainText('2 sélectionné(s)');

	await page.getByTestId('bulk-add-to-playlist').click();
	await page.getByTestId('add-to-playlist-select').selectOption(EDIT_PLAYLIST_ID);
	await page.getByTestId('add-to-playlist-submit').click();

	await expect.poll(() => batches).toEqual([['media-1', 'media-2']]);
});

test('aucune erreur console sur le parcours d’edition', async ({ page }) => {
	const { errors } = watchConsole(page);
	await page.goto(`/web/#/details?id=${EDIT_PLAYLIST_ID}`);
	await expect(page.getByTestId('playlist-item')).toHaveCount(3);
	await page.getByRole('button', { name: 'Monter : Mike' }).click();
	await expect.poll(() => rowNames(page)).toEqual(['Zulu', 'Mike', 'Alpha']);
	expect(errors).toEqual([]);
});

test('la playlist de lecture seule ne montre pas les commandes', async ({ page }) => {
	await page.route(
		(url) => /^\/Playlists\/[^/]+\/Users\/[^/]+$/.test(url.pathname),
		(route) =>
			route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({ UserId: 'u1', CanEdit: false })
			})
	);
	await page.goto(`/web/#/details?id=${MIXED_PLAYLIST_ID}`);
	await expect(page.getByRole('heading', { level: 1, name: 'Soirée mixte' })).toBeVisible();
	await expect(page.getByTestId('details-edit-playlist')).toHaveCount(0);
	await expect(page.getByTestId('playlist-remove')).toHaveCount(0);
});

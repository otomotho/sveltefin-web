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

/**
 * Tabule jusqu'à avoir focusé les quatre contrôles de la première ligne et
 * vérifie que chacun montre un contour de focus (deux dispositions testées).
 */
async function assertRowControlFocus(page: Page): Promise<void> {
	const seen = new Set<string>();

	for (let press = 0; press < 200 && seen.size < 4; press += 1) {
		await page.keyboard.press('Tab');
		const state = await page.evaluate(() => {
			const element = document.activeElement as HTMLElement | null;
			if (!element) return null;
			const button = element.closest('button');
			const row = button?.closest('[data-testid="playlist-item"]');
			const target = document.querySelectorAll('[data-testid="playlist-item"]')[1];
			if (!button || !row || row !== target) return null;
			const style = getComputedStyle(button);
			return {
				label: button.getAttribute('aria-label') ?? button.textContent ?? '',
				outline: style.outlineStyle,
				width: parseFloat(style.outlineWidth)
			};
		});

		if (!state) continue;
		expect(state.outline, `focus visible sur « ${state.label} »`).not.toBe('none');
		expect(state.width, `épaisseur du focus sur « ${state.label} »`).toBeGreaterThan(0);
		seen.add(state.label);
	}

	expect(seen.size, 'les quatre contrôles reçoivent le focus').toBe(4);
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
			await expect.poll(() => rowNames(page)).toEqual(['Zulu', 'Mike', 'Alpha']);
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

test('1440 : ligne compacte, titre et quatre contrôles sur le même axe', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto(`/web/#/details?id=${EDIT_PLAYLIST_ID}`);
	await expect(page.getByTestId('playlist-item')).toHaveCount(3);

	const row = page.getByTestId('playlist-item').first();
	const rowBox = await row.boundingBox();
	expect(rowBox?.height).toBeLessThan(64);

	const titleBox = await row.locator('.playlist-title').boundingBox();
	const buttons = row.getByRole('button');
	await expect(buttons).toHaveCount(4);
	const titleCenter = (titleBox?.y ?? 0) + (titleBox?.height ?? 0) / 2;

	for (let index = 0; index < 4; index += 1) {
		const box = await buttons.nth(index).boundingBox();
		const center = (box?.y ?? 0) + (box?.height ?? 0) / 2;
		expect(
			Math.abs(center - titleCenter),
			`contrôle ${index} aligné sur le titre`
		).toBeLessThanOrEqual(2);
	}

	await assertRowControlFocus(page);
});

test('390 : l’empilement est conservé et le focus reste visible', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto(`/web/#/details?id=${EDIT_PLAYLIST_ID}`);
	await expect(page.getByTestId('playlist-item')).toHaveCount(3);

	const row = page.getByTestId('playlist-item').first();
	expect((await row.boundingBox())?.height).toBeGreaterThan(64);

	const titleBox = await row.locator('.playlist-title').boundingBox();
	const controls = row.getByRole('button');
	await expect(controls).toHaveCount(4);
	const firstControl = await controls.first().boundingBox();
	expect((firstControl?.y ?? 0) - ((titleBox?.y ?? 0) + (titleBox?.height ?? 0))).toBeGreaterThan(
		0
	);

	await assertRowControlFocus(page);
});

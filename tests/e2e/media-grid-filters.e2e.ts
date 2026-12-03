import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';

import { mockDetailsRoutes } from './details';
import { mockMediaGridRoutes } from './media-grid';
import { signInWithFixture } from './session';

const SCREENSHOTS = 'qa/visual/media-grid-filters';

test.use({ serviceWorkers: 'block' });

test.beforeEach(async ({ page }) => {
	await mockDetailsRoutes(page);
	await signInWithFixture(page);
	await mockMediaGridRoutes(page);
});

function state(url: string): URLSearchParams {
	const index = url.indexOf('?');
	return new URLSearchParams(index >= 0 ? url.slice(index + 1) : '');
}

async function openPanel(page: import('@playwright/test').Page): Promise<void> {
	await page.getByRole('button', { name: /^filtrer$/i }).click();
	await expect(page.getByTestId('media-grid-filter-panel')).toBeVisible();
}

test('appliquer un genre, recharger : même URL, mêmes puces, même vue', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/web/#/movies');
	await expect(page.getByTestId('media-grid-item')).toHaveCount(100);

	await openPanel(page);
	await page.getByRole('checkbox', { name: 'Action', exact: true }).check();

	await expect(page.getByTestId('media-grid-filter-chips')).toContainText('Action');
	await expect(page.getByTestId('media-grid-item').first()).toBeVisible();
	const filteredCount = await page.getByTestId('media-grid-item').count();
	expect(filteredCount).toBeGreaterThan(0);
	expect(filteredCount).toBeLessThan(100);

	const filteredUrl = page.url();
	expect(state(filteredUrl).getAll('filters')).toContain('genres:Action');
	expect(state(filteredUrl).get('startIndex')).toBe('0');

	await page.reload();

	await expect(page.getByTestId('media-grid-filter-chips')).toContainText('Action');
	await expect(page.getByTestId('media-grid-item')).toHaveCount(filteredCount);
	expect(state(page.url()).getAll('filters')).toContain('genres:Action');
});

test('un lien partagé restaure tri, filtres, puces et page', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto(
		'/web/#/movies?sortBy=DateCreated&sortBy=SortName&sortOrder=Descending&filters=genres%3AAction&filters=years%3A1999&startIndex=0'
	);

	await expect(page.getByTestId('media-grid-filter-chips')).toContainText('Action');
	await expect(page.getByTestId('media-grid-filter-chips')).toContainText('1999');
	await expect(page.getByTestId('media-grid-item')).toHaveCount(1);
	await expect(page.getByTestId('media-grid-item').first()).toContainText('The Matrix');

	await expect(page.getByRole('combobox', { name: 'Trier' })).toHaveValue('dateAdded');
	await expect(page.getByRole('button', { name: /^décroissant$/i })).toBeVisible();
});

test('le retour arrière restaure la vue précédente', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/web/#/movies');
	await expect(page.getByTestId('media-grid-item')).toHaveCount(100);

	await openPanel(page);
	await page.getByRole('checkbox', { name: 'Action', exact: true }).check();
	await expect(page.getByTestId('media-grid-filter-chips')).toContainText('Action');
	await expect.poll(() => page.getByTestId('media-grid-item').count()).toBeGreaterThan(0);
	await expect.poll(() => page.getByTestId('media-grid-item').count()).toBeLessThan(100);
	const actionCount = await page.getByTestId('media-grid-item').count();

	await page.getByRole('checkbox', { name: '1999', exact: true }).check();
	await expect(page.getByTestId('media-grid-filter-chips')).toContainText('1999');
	await expect(page.getByTestId('media-grid-item')).toHaveCount(1);

	await page.goBack();

	await expect(page.getByTestId('media-grid-filter-chips')).toContainText('Action');
	await expect(page.getByTestId('media-grid-filter-chips')).not.toContainText('1999');
	await expect(page.getByTestId('media-grid-item')).toHaveCount(actionCount);
	expect(state(page.url()).getAll('filters')).toEqual(['genres:Action']);
});

test('changer un filtre réinitialise startIndex et la pagination', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/web/#/movies');
	await expect(page.getByTestId('media-grid-item')).toHaveCount(100);

	await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
	await expect(page.getByTestId('media-grid-item')).toHaveCount(200);
	expect(state(page.url()).get('startIndex')).toBe('100');

	await openPanel(page);
	await page.getByRole('checkbox', { name: 'Action', exact: true }).check();

	const filtered = await page.getByTestId('media-grid-item').count();
	expect(filtered).toBeLessThanOrEqual(100);
	expect(state(page.url()).get('startIndex')).toBe('0');
});

test('le panneau flottant ne déplace pas la grille et reste dans le viewport', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/web/#/movies');
	await expect(page.getByTestId('media-grid-item').first()).toBeVisible();

	const before = await page.getByTestId('media-grid-item').first().boundingBox();
	await openPanel(page);
	const after = await page.getByTestId('media-grid-item').first().boundingBox();

	// Libellés exacts du panneau (accents, pluriels) : une faute ici est visible
	// à l'écran, donc on la verrouille par un test.
	expect(await page.locator('.filter-section-title').allTextContents()).toEqual([
		'Genres',
		'Années',
		'Classifications parentales',
		'Étiquettes',
		'Filtres',
		'Type de vidéo',
		'Studios',
		'Personnes',
		'Langues audio',
		'Langues des sous-titres'
	]);

	expect(before?.y).toBe(after?.y);
	const box = await page.getByTestId('media-grid-filter-panel').boundingBox();
	expect(box).not.toBeNull();
	expect(box!.y + box!.height).toBeLessThanOrEqual(900);
	expect(box!.height).toBeLessThanOrEqual(900 * 0.7 + 1);
});

test('Échap ferme le panneau et rend le focus au bouton Filtrer', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/web/#/movies');
	const button = page.getByRole('button', { name: /^filtrer$/i });
	await button.click();
	await expect(page.getByTestId('media-grid-filter-panel')).toBeVisible();

	// Le focus entre dans le panneau, et Maj+Tab depuis le premier contrôle
	// revient au dernier : la tabulation reste piégée.
	const insideBefore = await page.evaluate(() =>
		document
			.querySelector('[data-testid="media-grid-filter-panel"]')
			?.contains(document.activeElement)
	);
	expect(insideBefore).toBe(true);
	await page.keyboard.press('Shift+Tab');
	const insideAfter = await page.evaluate(() =>
		document
			.querySelector('[data-testid="media-grid-filter-panel"]')
			?.contains(document.activeElement)
	);
	expect(insideAfter).toBe(true);

	await page.keyboard.press('Escape');
	await expect(page.getByTestId('media-grid-filter-panel')).toHaveCount(0);
	await expect(button).toBeFocused();
});

test('un clic extérieur ferme le panneau', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/web/#/movies');
	await openPanel(page);

	await page.getByRole('heading', { level: 1, name: 'Films' }).click();
	await expect(page.getByTestId('media-grid-filter-panel')).toHaveCount(0);
});

test.describe('porte visuelle', () => {
	mkdirSync(SCREENSHOTS, { recursive: true });

	const viewports = [
		{ name: '390x844', width: 390, height: 844 },
		{ name: '1440x900', width: 1440, height: 900 }
	];

	for (const viewport of viewports) {
		test(`barre fermée ${viewport.name}`, async ({ page }) => {
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.goto('/web/#/movies');
			await expect(page.getByTestId('media-grid-filter-bar')).toBeVisible();
			await expect(page.getByTestId('media-grid-item').first()).toBeVisible();
			await page.waitForLoadState('networkidle');
			await page.waitForTimeout(200);
			await page.screenshot({ path: `${SCREENSHOTS}/movies-barre-${viewport.name}.png` });
		});

		test(`panneau ouvert ${viewport.name}`, async ({ page }) => {
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.goto('/web/#/movies');
			await expect(page.getByTestId('media-grid-filter-bar')).toBeVisible();
			await openPanel(page);
			await page.waitForLoadState('networkidle');
			await page.waitForTimeout(200);
			await page.screenshot({ path: `${SCREENSHOTS}/movies-panneau-${viewport.name}.png` });
		});

		test(`filtres actifs ${viewport.name}`, async ({ page }) => {
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.goto('/web/#/movies');
			await expect(page.getByTestId('media-grid-filter-bar')).toBeVisible();
			await openPanel(page);
			await page.getByRole('checkbox', { name: 'Action', exact: true }).check();
			await page.getByRole('checkbox', { name: '1999', exact: true }).check();
			await expect(page.getByTestId('media-grid-filter-chips')).toBeVisible();
			await page.getByRole('button', { name: /^fermer$/i }).click();
			await expect(page.getByTestId('media-grid-filter-panel')).toHaveCount(0);
			await page.waitForLoadState('networkidle');
			await page.waitForTimeout(200);
			await page.screenshot({ path: `${SCREENSHOTS}/movies-chips-${viewport.name}.png` });
		});
	}

	test('barre et filtres actifs 1920x1080', async ({ page }) => {
		await page.setViewportSize({ width: 1920, height: 1080 });
		await page.goto('/web/#/movies');
		await expect(page.getByTestId('media-grid-filter-bar')).toBeVisible();
		await expect(page.getByTestId('media-grid-item').first()).toBeVisible();
		await page.waitForLoadState('networkidle');
		await page.waitForTimeout(200);
		await page.screenshot({ path: `${SCREENSHOTS}/movies-barre-1920x1080.png` });

		await openPanel(page);
		await page.getByRole('checkbox', { name: 'Action', exact: true }).check();
		await expect(page.getByTestId('media-grid-filter-chips')).toBeVisible();
		await page.getByRole('button', { name: /^fermer$/i }).click();
		await expect(page.getByTestId('media-grid-filter-panel')).toHaveCount(0);
		await page.waitForTimeout(200);
		await page.screenshot({ path: `${SCREENSHOTS}/movies-chips-1920x1080.png` });
	});
});

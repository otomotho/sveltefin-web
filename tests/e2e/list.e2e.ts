import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';

import { createHtmlValidator, messagesOf } from '../helpers/html';
import {
	LIST_90S_ID,
	LIST_EMPTY_ID,
	LIST_LIBRARY_ID,
	LIST_MATRIX_ID,
	LIST_SAGA_ID,
	mockListRoutes
} from './list';
import { signInWithFixture } from './session';

const SCREENSHOTS = 'qa/visual/list';

test.use({ serviceWorkers: 'block' });

test.beforeEach(async ({ page }) => {
	await signInWithFixture(page);
	await mockListRoutes(page);
});

function state(url: string): URLSearchParams {
	const index = url.indexOf('?');
	return new URLSearchParams(index >= 0 ? url.slice(index + 1) : '');
}

async function openSaga(page: import('@playwright/test').Page): Promise<void> {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto(`/web/#/list?parentId=${LIST_SAGA_ID}`);
	await expect(page.getByTestId('media-list-item').first()).toBeVisible();
}

test('trier par colonne, filtrer, recharger : même URL et même vue', async ({ page }) => {
	await openSaga(page);
	await expect(page.getByTestId('media-list-item')).toHaveCount(9);

	await page.getByTestId('media-list-sort-year').click();
	await expect(page).toHaveURL(/sortBy=ProductionYear/);
	await expect(page).toHaveURL(/sortBy=SortName/);
	await expect(page).toHaveURL(/sortOrder=Ascending/);
	await expect(page.getByTestId('media-list-item').first()).toBeVisible();

	await page.getByTestId('media-list-sort-year').click();
	await expect(page.getByTestId('media-list-item').first()).toBeVisible();
	await expect(page).toHaveURL(/sortOrder=Descending/);
	await expect(page.getByRole('columnheader', { name: 'Année' })).toHaveAttribute(
		'aria-sort',
		'descending'
	);

	await expect(page.getByTestId('media-grid-filter-bar')).toBeVisible();
	await page.getByRole('button', { name: /^filtrer$/i }).click();
	await page.getByRole('checkbox', { name: 'Action', exact: true }).check();

	await expect(page.getByTestId('media-grid-filter-chips')).toContainText('Action');
	await expect(page.getByTestId('media-list-item')).toHaveCount(3);
	expect(state(page.url()).getAll('filters')).toContain('genres:Action');
	expect(state(page.url()).get('startIndex')).toBe('0');

	const filteredUrl = page.url();
	await page.reload();

	await expect(page.getByTestId('media-grid-filter-chips')).toContainText('Action');
	await expect(page.getByTestId('media-list-item')).toHaveCount(3);
	expect(page.url()).toBe(filteredUrl);
});

test('entrer dans un dossier, fil d’Ariane, retour', async ({ page }) => {
	await openSaga(page);

	await page.getByRole('link', { name: /Années 90/ }).click();
	await expect(page).toHaveURL(new RegExp(`#/list\\?parentId=${LIST_90S_ID}`));
	await expect(page.getByRole('heading', { level: 1, name: 'Années 90' })).toBeVisible();

	const breadcrumb = page.getByTestId('media-list-breadcrumb');
	await expect(breadcrumb).toContainText('Vidéos perso');
	await expect(breadcrumb).toContainText('Saga Matrix');
	await expect(breadcrumb.getByRole('link', { name: 'Saga Matrix' })).toHaveAttribute(
		'href',
		`#/list?parentId=${LIST_SAGA_ID}`
	);

	await page.getByTestId('media-list-back').click();
	await expect(page).toHaveURL(new RegExp(`#/list\\?parentId=${LIST_SAGA_ID}`));
	await expect(page.getByRole('heading', { level: 1, name: 'Saga Matrix' })).toBeVisible();
});

test('la sélection multiple couvre tout, partiel, aucun', async ({ page }) => {
	await openSaga(page);

	const boxes = page.getByTestId('media-list-checkbox');
	await expect(boxes).toHaveCount(9);

	await boxes.first().check();
	await expect(page.getByTestId('media-list-selection-count')).toContainText('1 sélectionné');
	await expect(page.getByRole('checkbox', { name: /tout sélectionner/i })).toHaveJSProperty(
		'indeterminate',
		true
	);

	await page.getByRole('checkbox', { name: /tout sélectionner/i }).check();
	await expect(page.getByTestId('media-list-selection-count')).toContainText('9 sélectionné');

	await page.getByRole('button', { name: /effacer la sélection/i }).click();
	await expect(page.getByTestId('media-list-selection-count')).toHaveCount(0);
});

test('focus clavier ligne par ligne, flèches haut/bas', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto(`/web/#/list?parentId=${LIST_90S_ID}`);
	await expect(page.getByTestId('media-list-item').first()).toBeVisible();

	let focusedHref = '';
	for (let index = 0; index < 80; index += 1) {
		await page.keyboard.press('Tab');
		focusedHref = await page.evaluate(
			() => document.activeElement?.getAttribute('data-row-link') !== null
				? (document.activeElement?.getAttribute('href') ?? '')
				: ''
		);
		if (focusedHref.length > 0) break;
	}
	expect(focusedHref).toContain('#/details?id=');

	const outline = await page.evaluate(() => {
		const style = getComputedStyle(document.activeElement as Element);
		return { style: style.outlineStyle, width: style.outlineWidth };
	});
	expect(outline.style).not.toBe('none');
	expect(outline.width).not.toBe('0px');

	await page.keyboard.press('ArrowDown');
	const moved = await page.evaluate(() => document.activeElement?.getAttribute('href') ?? '');
	expect(moved).not.toBe(focusedHref);
	expect(moved).toContain('#/details?id=');
});

test('dossier 404 : message d’erreur explicite', async ({ page }) => {
	await page.goto('/web/#/list?parentId=inconnu');
	await expect(page.getByRole('alert')).toContainText('Une erreur est survenue');
	await expect(page.getByRole('alert')).toContainText('Le contenu demandé n’existe pas.');
});

test('le DOM rendu passe html-validate', async ({ page }) => {
	const routes = [
		`#/list?parentId=${LIST_SAGA_ID}`,
		`#/list?parentId=${LIST_90S_ID}`,
		`#/list?parentId=${LIST_EMPTY_ID}`
	];

	for (const route of routes) {
		await page.goto(`/web/${route}`);
		await expect(page.getByTestId('media-list-page')).toBeVisible();
		if (route.includes(LIST_EMPTY_ID)) {
			await expect(
				page.getByRole('heading', {
					level: 2,
					name: "Aucun article n'est actuellement disponible."
				})
			).toBeVisible();
		} else {
			await expect(page.getByTestId('media-list-item').first()).toBeVisible();
		}

		const report = await createHtmlValidator({ frameworkShell: true }).validateString(
			await page.content()
		);
		expect(messagesOf(report), route).toEqual([]);
		expect(report.valid, route).toBe(true);
	}
});

test('aucun débordement horizontal à 390, 1440 et 1920', async ({ page }) => {
	for (const width of [390, 1440, 1920]) {
		await page.setViewportSize({ width, height: 900 });
		await page.goto(`/web/#/list?parentId=${LIST_SAGA_ID}`);
		await expect(page.getByTestId('media-list-item').first()).toBeVisible();

		const overflow = await page.evaluate(
			() => document.documentElement.scrollWidth - document.documentElement.clientWidth
		);
		expect(overflow, `largeur ${width}px`).toBe(0);
	}
});

test('bascule grille réutilise la grille existante', async ({ page }) => {
	await page.goto(`/web/#/list?parentId=${LIST_SAGA_ID}`);
	await expect(page.getByTestId('media-list-item').first()).toBeVisible();

	await page.getByTestId('media-list-view-grid').click();
	await expect(page).toHaveURL(/view=grid/);
	await expect(page.getByTestId('media-grid-item').first()).toBeVisible();
	await expect(page.getByTestId('media-list')).toHaveCount(0);
	await expect(page.getByRole('link', { name: /The Matrix/ })).toHaveAttribute(
		'href',
		`#/details?id=${LIST_MATRIX_ID}`
	);

	await page.getByTestId('media-list-view-list').click();
	await expect(page).not.toHaveURL(/view=grid/);
	await expect(page.getByTestId('media-list-item').first()).toBeVisible();
});

test.describe('porte visuelle', () => {
	mkdirSync(SCREENSHOTS, { recursive: true });

	for (const width of [390, 1440, 1920]) {
		const viewport = { width, height: width === 1920 ? 1080 : width === 390 ? 844 : 900 };

		test(`liste remplie ${width}`, async ({ page }) => {
			await page.setViewportSize(viewport);
			await page.goto(`/web/#/list?parentId=${LIST_SAGA_ID}`);
			await expect(page.getByTestId('media-list-item').first()).toBeVisible();
			await page.waitForLoadState('networkidle');
			await page.screenshot({ path: `${SCREENSHOTS}/remplie-${width}.png` });
		});

		test(`tri actif ${width}`, async ({ page }) => {
			await page.setViewportSize(viewport);
			await page.goto(`/web/#/list?parentId=${LIST_SAGA_ID}`);
			await expect(page.getByTestId('media-list-item').first()).toBeVisible();
			await page.getByTestId('media-list-sort-name').click();
			await expect(page.getByTestId('media-list-item').first()).toBeVisible();
			await page.waitForLoadState('networkidle');
			await page.screenshot({ path: `${SCREENSHOTS}/tri-actif-${width}.png` });
		});

		test(`sélection ${width}`, async ({ page }) => {
			await page.setViewportSize(viewport);
			await page.goto(`/web/#/list?parentId=${LIST_SAGA_ID}`);
			await expect(page.getByTestId('media-list-item').first()).toBeVisible();
			await page.getByTestId('media-list-checkbox').nth(0).check();
			await page.getByTestId('media-list-checkbox').nth(1).check();
			await page.screenshot({ path: `${SCREENSHOTS}/selection-${width}.png` });
		});

		test(`dossier et fil d’Ariane ${width}`, async ({ page }) => {
			await page.setViewportSize(viewport);
			await page.goto(`/web/#/list?parentId=${LIST_90S_ID}`);
			await expect(page.getByTestId('media-list-breadcrumb')).toContainText('Vidéos perso');
			await expect(page.getByTestId('media-list-item').first()).toBeVisible();
			await page.waitForLoadState('networkidle');
			await page.screenshot({ path: `${SCREENSHOTS}/dossier-${width}.png` });
		});

		test(`dossier vide ${width}`, async ({ page }) => {
			await page.setViewportSize(viewport);
			await page.goto(`/web/#/list?parentId=${LIST_EMPTY_ID}`);
			await expect(
				page.getByRole('heading', {
					level: 2,
					name: "Aucun article n'est actuellement disponible."
				})
			).toBeVisible();
			await page.screenshot({ path: `${SCREENSHOTS}/vide-${width}.png` });
		});
	}

	test('focus clavier 1440x900', async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto(`/web/#/list?parentId=${LIST_LIBRARY_ID}`);
		await expect(page.getByTestId('media-list-item').first()).toBeVisible();

		for (let index = 0; index < 80; index += 1) {
			await page.keyboard.press('Tab');
			const isRow = await page.evaluate(
				() => document.activeElement?.hasAttribute('data-row-link') ?? false
			);
			if (isRow) break;
		}

		await page.screenshot({ path: `${SCREENSHOTS}/focus-clavier-1440x900.png` });
	});
});

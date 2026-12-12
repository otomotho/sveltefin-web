import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';

import { createHtmlValidator, messagesOf } from '../helpers/html';
import { mockDetailsRoutes } from './details';
import {
	BOXSET_ID,
	BOXSET_MATRIX_ID,
	BOXSET_SERIES_ID,
	mockBoxsetRoutes,
	type BoxsetRequests
} from './boxsets';
import { signInWithFixture } from './session';

const SCREENSHOTS = 'qa/visual/boxsets';

function watchConsole(page: import('@playwright/test').Page): {
	consoleErrors: string[];
	pageErrors: string[];
	externalRequests: string[];
} {
	const consoleErrors: string[] = [];
	const pageErrors: string[] = [];
	const externalRequests: string[] = [];

	page.on('console', (message) => {
		if (message.type() === 'error') consoleErrors.push(message.text());
	});
	page.on('pageerror', (error) => pageErrors.push(error.message));
	page.on('request', (request) => {
		const url = request.url();
		if (!url.startsWith('http://127.0.0.1:4173/')) externalRequests.push(url);
	});

	return { consoleErrors, pageErrors, externalRequests };
}

async function openBoxsets(
	page: import('@playwright/test').Page,
	options: { failRemove?: boolean } = {}
): Promise<BoxsetRequests> {
	await mockDetailsRoutes(page);
	await signInWithFixture(page);
	return mockBoxsetRoutes(page, options);
}

// Les images passent par le service worker en production : on le bloque pour
// laisser `page.route` servir les fixtures (même choix que l'accueil/détails).
test.use({ serviceWorkers: 'block' });

test('grille → détail → retrait d’un item → retour, zéro erreur console', async ({ page }) => {
	const requests = await openBoxsets(page);
	const { consoleErrors, pageErrors, externalRequests } = watchConsole(page);

	await page.goto('/web/#/boxsets');
	await expect(page.getByRole('heading', { level: 1, name: 'Collections' })).toBeVisible();

	const card = page.getByTestId('media-grid-item').first().getByRole('link');
	await expect(card).toHaveAttribute('href', `#/details?id=${BOXSET_ID}`);
	await card.click();

	await expect(page).toHaveURL(new RegExp(`#/details\\?id=${BOXSET_ID}$`));
	await expect(
		page.getByRole('heading', { level: 1, name: 'The Matrix Collection' })
	).toBeVisible();

	// Ordre du serveur : Matrix puis Severance, sans tri imposé côté client.
	const children = page.getByTestId('details-section').getByRole('link');
	await expect(children).toHaveCount(2);
	await expect(children.nth(0)).toHaveAttribute('href', `#/details?id=${BOXSET_MATRIX_ID}`);
	await expect(children.nth(1)).toHaveAttribute('href', `#/details?id=${BOXSET_SERIES_ID}`);

	await page.getByRole('button', { name: 'Supprimer de la collection' }).first().click();
	await expect(page.getByRole('link', { name: 'The Matrix' })).toHaveCount(0);
	await expect
		.poll(() => requests.removes[0])
		.toEqual({
			pathname: `/Collections/${BOXSET_ID}/Items`,
			ids: [BOXSET_MATRIX_ID]
		});

	await page.goBack();
	await expect(page).toHaveURL(/#\/boxsets$/);
	await expect(page.getByTestId('media-grid')).toBeVisible();

	expect(consoleErrors).toEqual([]);
	expect(pageErrors).toEqual([]);
	expect(externalRequests).toEqual([]);
});

test('le retrait échoué restaure l’item (rollback)', async ({ page }) => {
	await openBoxsets(page, { failRemove: true });

	await page.goto(`/web/#/details?id=${BOXSET_ID}`);
	await expect(
		page.getByRole('heading', { level: 1, name: 'The Matrix Collection' })
	).toBeVisible();

	const remove = page.getByRole('button', { name: 'Supprimer de la collection' }).first();
	await remove.click();

	// Retrait optimiste immédiat, puis restauration à la place d'origine.
	await expect(page.getByRole('link', { name: 'The Matrix' })).toBeVisible();
	await expect(page.getByRole('alert')).toContainText('L’action n’a pas pu être enregistrée.');
	const children = page.getByTestId('details-section').getByRole('link');
	await expect(children.nth(0)).toHaveAttribute('href', `#/details?id=${BOXSET_MATRIX_ID}`);
});

test('le bouton de retrait est visible sans survol, au tactile', async ({ page }) => {
	await openBoxsets(page);
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto(`/web/#/details?id=${BOXSET_ID}`);
	await expect(
		page.getByRole('heading', { level: 1, name: 'The Matrix Collection' })
	).toBeVisible();

	// Aucun survol n'a eu lieu : le bouton doit rester visible et cliquable.
	const buttons = page.getByRole('button', { name: 'Supprimer de la collection' });
	await expect(buttons).toHaveCount(2);
	await expect(buttons.first()).toBeVisible();

	const style = await buttons.first().evaluate((element) => {
		const computed = getComputedStyle(element);
		return {
			opacity: computed.opacity,
			pointerEvents: computed.pointerEvents,
			visibility: computed.visibility
		};
	});
	expect(style).toEqual({ opacity: '1', pointerEvents: 'auto', visibility: 'visible' });

	await buttons.first().scrollIntoViewIfNeeded();
	await expect(buttons.first()).toBeInViewport();
});

/**
 * L'ajout à une collection vit dans le menu « Plus… » de la barre d'actions :
 * on l'ouvre avant toute interaction avec le déclencheur.
 */
async function openMore(page: import('@playwright/test').Page): Promise<void> {
	await page.getByTestId('details-more').click();
	await expect(page.getByTestId('details-more-panel')).toBeVisible();
}

test('le menu pousse le synopsis sans le recouvrir', async ({ page }) => {
	await openBoxsets(page);
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto(`/web/#/details?id=${BOXSET_MATRIX_ID}`);

	await openMore(page);
	const trigger = page.getByRole('button', { name: 'Ajouter à la collection' });
	await trigger.click();

	const menu = page.getByRole('menu');
	const synopsis = page.getByRole('heading', { level: 2, name: 'Synopsis' });
	await expect(menu).toBeVisible();

	await expect
		.poll(async () => {
			const [triggerBox, menuBox, synopsisBox] = await Promise.all([
				trigger.boundingBox(),
				menu.boundingBox(),
				synopsis.boundingBox()
			]);
			if (!triggerBox || !menuBox || !synopsisBox) return Number.POSITIVE_INFINITY;
			// 8 px sous le bouton, et le panneau reste au-dessus du bloc synopsis.
			return Math.max(
				triggerBox.y + triggerBox.height + 8 - menuBox.y,
				menuBox.y + menuBox.height - synopsisBox.y
			);
		})
		.toBeLessThanOrEqual(0);
});

test('le DOM rendu de la grille, du détail et du menu passe html-validate', async ({ page }) => {
	await openBoxsets(page);
	const validator = createHtmlValidator({ frameworkShell: true });

	await page.goto('/web/#/boxsets');
	await expect(page.getByTestId('media-grid-item').first()).toBeVisible();
	expect(messagesOf(await validator.validateString(await page.content()))).toEqual([]);

	await page.goto(`/web/#/details?id=${BOXSET_ID}`);
	await expect(
		page.getByRole('button', { name: 'Supprimer de la collection' }).first()
	).toBeVisible();
	expect(messagesOf(await validator.validateString(await page.content()))).toEqual([]);

	await page.goto(`/web/#/details?id=${BOXSET_MATRIX_ID}`);
	await expect(page.getByRole('heading', { level: 1, name: 'The Matrix' })).toBeVisible();
	await openMore(page);
	await page.getByRole('button', { name: 'Ajouter à la collection' }).click();
	await expect(page.getByRole('menuitemcheckbox', { name: /The Matrix Collection/ })).toBeVisible();
	expect(messagesOf(await validator.validateString(await page.content()))).toEqual([]);
});

test('le focus clavier atteint le menu de collection et reste visible', async ({ page }) => {
	await openBoxsets(page);
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto(`/web/#/details?id=${BOXSET_MATRIX_ID}`);
	await expect(page.getByRole('heading', { level: 1, name: 'The Matrix' })).toBeVisible();
	await openMore(page);

	let focusedText = '';
	for (let index = 0; index < 120; index += 1) {
		await page.keyboard.press('Tab');
		focusedText = await page.evaluate(() => document.activeElement?.textContent?.trim() ?? '');
		if (/Ajouter à la collection/i.test(focusedText)) break;
	}

	expect(focusedText).toMatch(/Ajouter à la collection/i);
	const outline = await page.evaluate(() => {
		const element = document.activeElement;
		if (!element) return { style: 'none', width: '0px' };
		const style = getComputedStyle(element);
		return { style: style.outlineStyle, width: style.outlineWidth };
	});
	expect(outline.style).not.toBe('none');
	expect(outline.width).not.toBe('0px');
});

test('aucun débordement horizontal à 390, 1440 et 1920', async ({ page }) => {
	await openBoxsets(page);

	for (const [path, name] of [
		['#/boxsets', 'Collections'],
		[`#/details?id=${BOXSET_ID}`, 'The Matrix Collection']
	] as const) {
		for (const width of [390, 1440, 1920]) {
			await page.setViewportSize({ width, height: 900 });
			await page.goto(`/web/${path}`);
			await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();

			const overflow = await page.evaluate(
				() => document.documentElement.scrollWidth - document.documentElement.clientWidth
			);
			expect(overflow, `${path} à ${width}px`).toBe(0);
		}
	}
});

test.describe('porte visuelle', () => {
	mkdirSync(SCREENSHOTS, { recursive: true });

	for (const viewport of [
		{ name: '390x844', width: 390, height: 844 },
		{ name: '1440x900', width: 1440, height: 900 }
	]) {
		test(`grille coffrets ${viewport.name}`, async ({ page }) => {
			await openBoxsets(page);
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.goto('/web/#/boxsets');
			await expect(page.getByRole('heading', { level: 1, name: 'Collections' })).toBeVisible();
			await expect(page.getByTestId('media-grid-item').first()).toBeVisible();
			await page.waitForLoadState('networkidle');
			await page.waitForTimeout(200);

			await page.screenshot({ path: `${SCREENSHOTS}/grille-${viewport.name}.png` });
		});

		test(`détail collection ${viewport.name}`, async ({ page }) => {
			await openBoxsets(page);
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.goto(`/web/#/details?id=${BOXSET_ID}`);
			await expect(
				page.getByRole('heading', { level: 1, name: 'The Matrix Collection' })
			).toBeVisible();
			await expect(
				page.getByRole('button', { name: 'Supprimer de la collection' }).first()
			).toBeVisible();
			await page.waitForLoadState('networkidle');
			await page.waitForTimeout(200);

			// Vue entière : les boutons de retrait sont sous la grille, hors du
			// premier écran de 900 px, et doivent rester visibles dans la capture.
			await page.screenshot({
				path: `${SCREENSHOTS}/detail-${viewport.name}.png`,
				fullPage: true
			});
		});

		test(`menu ajout ${viewport.name}`, async ({ page }) => {
			await openBoxsets(page);
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.goto(`/web/#/details?id=${BOXSET_MATRIX_ID}`);
			await expect(page.getByRole('heading', { level: 1, name: 'The Matrix' })).toBeVisible();
			await openMore(page);
			await page.getByRole('button', { name: 'Ajouter à la collection' }).click();
			await expect(
				page.getByRole('menuitemcheckbox', { name: /The Matrix Collection/ })
			).toBeVisible();
			await page.waitForTimeout(200);

			await page.screenshot({ path: `${SCREENSHOTS}/menu-${viewport.name}.png` });
		});
	}

	test('focus clavier 1440x900', async ({ page }) => {
		await openBoxsets(page);
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto(`/web/#/details?id=${BOXSET_ID}`);
		await expect(
			page.getByRole('heading', { level: 1, name: 'The Matrix Collection' })
		).toBeVisible();

		const remove = page.getByRole('button', { name: 'Supprimer de la collection' }).first();
		await remove.focus();
		await page.waitForTimeout(100);

		await page.screenshot({ path: `${SCREENSHOTS}/focus-clavier-1440x900.png`, fullPage: true });
	});
});

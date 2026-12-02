import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';

import { createHtmlValidator, messagesOf } from '../helpers/html';
import { BOOK_ID, BOOK_TITLE, mockBooksRoutes, openBookReader } from './books';
import { signInWithFixture } from './session';

const SCREENSHOTS = 'qa/visual/books';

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
		const host = url.startsWith('http') ? new URL(url).hostname : '';
		if (host !== '127.0.0.1' && host !== 'localhost') externalRequests.push(url);
	});

	return { consoleErrors, pageErrors, externalRequests };
}

async function expectProgress(
	page: import('@playwright/test').Page,
	expected: { chapter: string; page: string }
): Promise<void> {
	const progress = page.getByTestId('book-reader-progress');

	await expect(progress).toHaveAttribute('data-chapter-index', expected.chapter);
	await expect(progress).toHaveAttribute('data-page', expected.page);
}

test.use({ serviceWorkers: 'block' });

test.beforeEach(async ({ page }) => {
	await signInWithFixture(page);
	await mockBooksRoutes(page);
});

test('livres : grille → fiche → lecteur EPUB, page tournée et position reprise', async ({ page }) => {
	const { consoleErrors, pageErrors, externalRequests } = watchConsole(page);

	await page.goto('/web/#/books');
	await expect(page.getByRole('heading', { level: 1, name: 'Livres' })).toBeVisible();
	await expect(page.getByTestId('media-grid')).toBeVisible();
	await expect(page.getByRole('link', { name: BOOK_TITLE })).toHaveAttribute(
		'href',
		`#/details?id=${BOOK_ID}`
	);

	await page.getByTestId('media-grid-item').first().getByRole('link').click();
	await expect(page).toHaveURL(new RegExp(`#/details\\?id=${BOOK_ID}$`));
	await expect(page.getByRole('heading', { level: 1, name: BOOK_TITLE })).toBeVisible();

	await page.getByRole('button', { name: 'Lire' }).click();
	const reader = page.getByTestId('book-reader');
	await expect(reader).toBeVisible();
	await expect(reader).toHaveAttribute('role', 'dialog');

	const frame = page.frameLocator('[data-testid="book-reader-page"]');
	await expect(frame.locator('h1').first()).toHaveText('Chapitre 1 — Le cluster');
	await expectProgress(page, { chapter: '0', page: '0' });

	// Le contenu du livre ne peut pas exécuter de script ni toucher au DOM de l'app.
	await expect(page.locator('[data-testid="book-reader-page"]')).toHaveAttribute(
		'sandbox',
		'allow-same-origin'
	);
	expect(await page.evaluate(() => (window as { __epubScriptExecuted?: boolean }).__epubScriptExecuted)).toBeUndefined();
	expect(await page.evaluate(() => (window as { __epubInlineHandler?: boolean }).__epubInlineHandler)).toBeUndefined();

	await page.getByTestId('book-reader').getByRole('button', { name: 'Suivant' }).click();
	await expect.poll(async () => {
		const chapter = await page.getByTestId('book-reader-progress').getAttribute('data-chapter-index');
		const pageIndex = await page.getByTestId('book-reader-progress').getAttribute('data-page');
		return `${chapter}:${pageIndex}`;
	}).not.toBe('0:0');

	const chapter = (await page.getByTestId('book-reader-progress').getAttribute('data-chapter-index')) ?? '';
	const pageIndex = (await page.getByTestId('book-reader-progress').getAttribute('data-page')) ?? '';

	await page.keyboard.press('Escape');
	await expect(reader).toBeHidden();
	await expect(page.getByRole('heading', { level: 1, name: BOOK_TITLE })).toBeVisible();

	await page.getByRole('button', { name: 'Lire' }).click();
	await expect(reader).toBeVisible();
	await expectProgress(page, { chapter, page: pageIndex });

	expect(consoleErrors).toEqual([]);
	expect(pageErrors).toEqual([]);
	expect(externalRequests).toEqual([]);
});

test('lecteur : table des matières, taille de police, thème et focus', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await openBookReader(page);

	const reader = page.getByTestId('book-reader');
	await expect(page.getByTestId('book-reader-progress')).toBeVisible();

	// Le focus entre dans le lecteur et reste piégé dans le dialogue.
	await expect
		.poll(() => page.evaluate(() => document.activeElement?.textContent?.trim() ?? ''))
		.toMatch(/Retour|Fermer/);

	const frame = page.frameLocator('[data-testid="book-reader-page"]');
	await expect(frame.locator('h1').first()).toBeVisible();

	// Le titre est dans la même colonne que le corps, pas collé au bord.
	const alignment = await frame.locator('#reader-content').evaluate((main) => {
		const heading = main.querySelector('h1');
		const paragraph = main.querySelector('p');
		if (!heading || !paragraph) return null;
		return {
			heading: heading.getBoundingClientRect().x,
			paragraph: paragraph.getBoundingClientRect().x
		};
	});
	expect(alignment).not.toBeNull();
	expect(Math.abs(alignment!.heading - alignment!.paragraph)).toBeLessThan(1);

	// Ouvrir le sommaire ne change ni la largeur de l'iframe ni la page lue :
	// le panneau est en surimpression, pas une colonne qui repagine le livre.
	const frameBefore = await page.getByTestId('book-reader-page').boundingBox();
	const progressBefore = await page
		.getByTestId('book-reader-progress')
		.evaluate((element) => [element.getAttribute('data-chapter-index'), element.getAttribute('data-page')]);

	await page.getByTestId('book-reader').getByRole('button', { name: 'Sommaire' }).click();
	const toc = page.getByTestId('book-reader-toc');
	await expect(toc).toBeVisible();
	const frameAfter = await page.getByTestId('book-reader-page').boundingBox();
	const progressAfter = await page
		.getByTestId('book-reader-progress')
		.evaluate((element) => [element.getAttribute('data-chapter-index'), element.getAttribute('data-page')]);
	expect(frameAfter?.width).toBe(frameBefore?.width);
	expect(progressAfter).toEqual(progressBefore);

	await toc.getByRole('button', { name: 'Chapitre 3 — La reprise' }).click();
	await expect(toc).toBeHidden();
	await expect(page.getByTestId('book-reader-progress')).toHaveAttribute(
		'data-chapter-index',
		'2'
	);

	const paragraph = frame.locator('p').first();
	const sizeBefore = await paragraph.evaluate((element) => getComputedStyle(element).fontSize);
	await page.getByTestId('book-reader').getByRole('button', { name: 'Plus grand' }).click();
	await expect
		.poll(() => paragraph.evaluate((element) => getComputedStyle(element).fontSize))
		.not.toBe(sizeBefore);

	const backgroundBefore = await paragraph.evaluate(
		(element) => getComputedStyle(element.ownerDocument.body).backgroundColor
	);
	await page.getByTestId('book-reader').getByRole('button', { name: 'Thème' }).click();
	await expect
		.poll(() =>
			paragraph.evaluate((element) => getComputedStyle(element.ownerDocument.body).backgroundColor)
		)
		.not.toBe(backgroundBefore);

	await page.keyboard.press('Tab');
	const outline = await page.evaluate(() => {
		const element = document.activeElement;
		if (!element) return { style: 'none', width: '0px' };
		const style = getComputedStyle(element);
		return { style: style.outlineStyle, width: style.outlineWidth };
	});
	expect(outline.style).not.toBe('none');
	expect(outline.width).not.toBe('0px');

	await page.keyboard.press('Escape');
	await expect(reader).toBeHidden();
	await expect
		.poll(() => page.evaluate(() => document.activeElement?.textContent?.trim() ?? ''))
		.toBe('Lire');
});

test('lecteur : un EPUB corrompu affiche une erreur avec retour, pas un écran blanc', async ({
	page
}) => {
	await mockBooksRoutes(page, { download: 'corrupt' });

	await page.goto(`/web/#/details?id=${BOOK_ID}`);
	await expect(page.getByRole('heading', { level: 1, name: BOOK_TITLE })).toBeVisible();
	await page.getByRole('button', { name: 'Lire' }).click();

	const reader = page.getByTestId('book-reader');
	await expect(reader).toBeVisible();
	await expect(page.getByTestId('book-reader-error')).toBeVisible();
	await expect(page.getByTestId('book-reader-error')).toContainText('EPUB');
	await expect(page.getByTestId('book-reader-page')).toHaveCount(0);

	await page.getByTestId('book-reader-error-back').click();
	await expect(reader).toBeHidden();
	await expect(page.getByRole('heading', { level: 1, name: BOOK_TITLE })).toBeVisible();
});

test('le DOM rendu du lecteur passe html-validate', async ({ page }) => {
	await openBookReader(page);
	await expect(page.getByTestId('book-reader-progress')).toBeVisible();

	const report = await createHtmlValidator({ frameworkShell: true }).validateString(
		await page.content()
	);

	expect(messagesOf(report)).toEqual([]);
	expect(report.valid).toBe(true);
});

test.describe('captures du lecteur', () => {
	mkdirSync(SCREENSHOTS, { recursive: true });

	for (const viewport of [
		{ name: '390x844', width: 390, height: 844 },
		{ name: '1440x900', width: 1440, height: 900 }
	] as const) {
		test(`capture ${viewport.name}`, async ({ page }) => {
			await page.setViewportSize({ width: viewport.width, height: viewport.height });

			await page.goto('/web/#/books');
			await expect(page.getByRole('heading', { level: 1, name: 'Livres' })).toBeVisible();
			await page.waitForLoadState('networkidle');
			await page.screenshot({ path: `${SCREENSHOTS}/grille-${viewport.name}.png` });

			await page.getByTestId('media-grid-item').first().getByRole('link').click();
			await page.getByRole('button', { name: 'Lire' }).click();
			await expect(page.getByTestId('book-reader-page')).toBeVisible();
			await expect(page.getByTestId('book-reader-progress')).toBeVisible();
			await page.waitForTimeout(200);
			await page.screenshot({ path: `${SCREENSHOTS}/lecteur-${viewport.name}.png` });

			await page.getByTestId('book-reader').getByRole('button', { name: 'Sommaire' }).click();
			await expect(page.getByTestId('book-reader-toc')).toBeVisible();
			await page.screenshot({ path: `${SCREENSHOTS}/sommaire-${viewport.name}.png` });
		});
	}

	test('capture focus clavier 1440x900', async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await openBookReader(page);
		await expect(page.getByTestId('book-reader-progress')).toBeVisible();
		await page.getByTestId('book-reader').getByRole('button', { name: 'Sommaire' }).click();
		await page.keyboard.press('Shift+Tab');
		await page.screenshot({ path: `${SCREENSHOTS}/focus-clavier-1440x900.png` });
	});

	for (const viewport of [
		{ name: '390x844', width: 390, height: 844 },
		{ name: '1440x900', width: 1440, height: 900 }
	] as const) {
		test(`capture erreur ${viewport.name}`, async ({ page }) => {
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await mockBooksRoutes(page, { download: 'missing' });
			await page.goto(`/web/#/details?id=${BOOK_ID}`);
			await page.getByRole('button', { name: 'Lire' }).click();
			await expect(page.getByTestId('book-reader-error')).toBeVisible();
			await page.screenshot({ path: `${SCREENSHOTS}/erreur-${viewport.name}.png` });
		});
	}
});

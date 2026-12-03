import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';

import { createHtmlValidator, messagesOf } from '../helpers/html';
import { BOOK_FIXTURES, mockBooksRoutes } from './books';
import { signInWithFixture } from './session';

const SCREENSHOTS = 'qa/visual/books';

function watchPage(page: import('@playwright/test').Page): {
	consoleErrors: string[];
	pageErrors: string[];
	externalRequests: string[];
	requests: string[];
	badResponses: string[];
} {
	const consoleErrors: string[] = [];
	const pageErrors: string[] = [];
	const externalRequests: string[] = [];
	const requests: string[] = [];
	const badResponses: string[] = [];

	page.on('console', (message) => {
		if (message.type() === 'error') consoleErrors.push(message.text());
	});
	page.on('pageerror', (error) => pageErrors.push(error.message));
	page.on('request', (request) => {
		const url = request.url();
		requests.push(url);
		// `blob:` (pages CBZ/PDF) et `data:` restent locaux : pas un appel externe.
		if (!/^https?:/i.test(url)) return;
		const host = new URL(url).hostname;
		if (host !== '127.0.0.1' && host !== 'localhost') externalRequests.push(url);
	});
	page.on('response', (response) => {
		if (response.status() >= 400) badResponses.push(`${response.status()} ${response.url()}`);
	});

	return { consoleErrors, pageErrors, externalRequests, requests, badResponses };
}

function pageAttrs(page: import('@playwright/test').Page) {
	return page.getByTestId('book-reader-progress').evaluate((element) => ({
		page: element.getAttribute('data-page'),
		count: element.getAttribute('data-page-count')
	}));
}

async function openReader(
	page: import('@playwright/test').Page,
	format: 'pdf' | 'cbz'
): Promise<void> {
	const fixture = BOOK_FIXTURES[format];

	await page.goto(`/web/#/details?id=${fixture.id}`);
	await expect(page.getByRole('heading', { level: 1, name: fixture.title })).toBeVisible();
	await page.getByRole('button', { name: 'Lire' }).click();

	const reader = page.getByTestId('book-reader');
	await expect(reader).toBeVisible();
	await expect(reader).toHaveAttribute('data-format', format);
	await expect(page.getByTestId('book-reader-progress')).toBeVisible();
}

test.use({ serviceWorkers: 'block' });

test.beforeEach(async ({ page }) => {
	await signInWithFixture(page);
});

test('PDF : pages, zoom, clavier, reprise et pdf.js chargé seulement à l’ouverture', async ({
	page
}) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await mockBooksRoutes(page, { format: 'pdf' });
	const { consoleErrors, pageErrors, externalRequests, requests, badResponses } = watchPage(page);

	await page.goto('/web/#/books');
	await expect(page.getByRole('heading', { level: 1, name: 'Livres' })).toBeVisible();
	await expect(page.getByRole('link', { name: BOOK_FIXTURES.pdf.title })).toBeVisible();

	// Tant que le lecteur n'est pas ouvert, ni pdf.js ni son worker ne sont demandés.
	expect(requests.some((url) => url.includes('pdf.worker'))).toBe(false);

	await openReader(page, 'pdf');
	await expect(page.getByTestId('book-reader')).toHaveAttribute('data-zoom', '1');
	await expect(page.getByTestId('book-reader')).toHaveAttribute('data-direction', 'ltr');
	expect(await pageAttrs(page)).toEqual({ page: '0', count: '3' });

	const canvas = page.getByTestId('book-reader-page');
	await expect(canvas).toBeVisible();
	await expect
		.poll(() => canvas.evaluate((element) => (element as HTMLCanvasElement).width))
		.not.toBe(0);
	expect(requests.some((url) => url.includes('pdf.worker'))).toBe(true);
	// La police standard passe par la factory `.txt` (Jellyfin ne sert pas .ttf brut).
	await expect
		.poll(() => requests.some((url) => url.includes('/pdfjs/standard_fonts/')))
		.toBe(true);
	await expect.poll(() => requests.some((url) => url.endsWith('.ttf.txt'))).toBe(true);
	expect(badResponses).toEqual([]);

	const first = await canvas.evaluate((element) => (element as HTMLCanvasElement).toDataURL());
	expect(first.length).toBeGreaterThan(1000);

	// Le focus entre dans le dialogue, sur le bouton retour.
	await expect
		.poll(() => page.evaluate(() => document.activeElement?.textContent?.trim() ?? ''))
		.toMatch(/Retour/);

	// Navigation bouton puis clavier, et le rendu change réellement de page.
	await page.getByTestId('book-reader').getByRole('button', { name: 'Suivant' }).click();
	expect((await pageAttrs(page)).page).toBe('1');
	await expect
		.poll(() => canvas.evaluate((element) => (element as HTMLCanvasElement).toDataURL()))
		.not.toBe(first);

	await page.keyboard.press('ArrowLeft');
	expect((await pageAttrs(page)).page).toBe('0');
	await page.keyboard.press('ArrowRight');
	expect((await pageAttrs(page)).page).toBe('1');

	// Zoom clavier et bouton, borné puis remis à 100 %.
	await page.keyboard.press('+');
	await expect(page.getByTestId('book-reader')).toHaveAttribute('data-zoom', '1.25');
	await page.getByRole('button', { name: 'Zoom arrière' }).click();
	await expect(page.getByTestId('book-reader')).toHaveAttribute('data-zoom', '1');
	await page.keyboard.press('0');

	// Échap ferme et la position se reprend à la réouverture.
	const pageIndex = (await pageAttrs(page)).page;
	await page.keyboard.press('Escape');
	await expect(page.getByTestId('book-reader')).toBeHidden();

	await page.getByRole('button', { name: 'Lire' }).click();
	await expect(page.getByTestId('book-reader')).toBeVisible();
	await expect(page.getByTestId('book-reader-progress')).toHaveAttribute(
		'data-page',
		pageIndex ?? '1'
	);

	await page.keyboard.press('Escape');
	await expect(page.getByTestId('book-reader')).toBeHidden();
	await expect(page.getByRole('heading', { level: 1, name: BOOK_FIXTURES.pdf.title })).toBeVisible();

	expect(consoleErrors).toEqual([]);
	expect(pageErrors).toEqual([]);
	expect(externalRequests).toEqual([]);
});

test('PDF piégé : le JavaScript /OpenAction ne s’exécute pas', async ({ page }) => {
	await mockBooksRoutes(page, { format: 'pdf', download: 'trapped' });

	await openReader(page, 'pdf');
	const canvas = page.getByTestId('book-reader-page');
	await expect
		.poll(() => canvas.evaluate((element) => (element as HTMLCanvasElement).width))
		.not.toBe(0);

	expect(await pageAttrs(page)).toEqual({ page: '0', count: '2' });
	expect(
		await page.evaluate(
			() => (window as { __pdfScriptExecuted?: boolean }).__pdfScriptExecuted
		)
	).toBeUndefined();
});

test('CBZ : pages image isolées, zoom, sens de lecture et reprise', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await mockBooksRoutes(page, { format: 'cbz' });
	const { consoleErrors, pageErrors, externalRequests } = watchPage(page);

	await page.goto('/web/#/books');
	await expect(page.getByRole('link', { name: BOOK_FIXTURES.cbz.title })).toBeVisible();
	await openReader(page, 'cbz');

	expect(await pageAttrs(page)).toEqual({ page: '0', count: '3' });
	const frameElement = page.getByTestId('book-reader-page');
	await expect(frameElement).toHaveAttribute('sandbox', 'allow-same-origin');

	const frame = page.frameLocator('[data-testid="book-reader-page"]');
	const image = frame.locator('#comic-page');
	await expect(image).toBeVisible();
	await expect.poll(() => image.getAttribute('src')).toMatch(/^blob:/);

	// Aucun script de l'archive n'est rendu ni exécuté.
	await expect(frame.locator('script')).toHaveCount(0);
	expect(await frame.locator('body').innerText()).not.toContain('Cette page');
	expect(
		await page.evaluate(
			() => (window as { __cbzScriptExecuted?: boolean }).__cbzScriptExecuted
		)
	).toBeUndefined();

	await page.getByRole('button', { name: 'Suivant' }).click();
	await expect(page.getByTestId('book-reader-progress')).toHaveAttribute('data-page', '1');
	await expect.poll(() => image.getAttribute('src')).toMatch(/^blob:/);

	// Sens de lecture : en RTL, la flèche gauche avance.
	const directionButton = page.getByRole('button', { name: /Sens de lecture/ });
	await directionButton.click();
	await expect(page.getByTestId('book-reader')).toHaveAttribute('data-direction', 'rtl');
	await page.keyboard.press('ArrowLeft');
	await expect(page.getByTestId('book-reader-progress')).toHaveAttribute('data-page', '2');
	await page.keyboard.press('ArrowRight');
	await expect(page.getByTestId('book-reader-progress')).toHaveAttribute('data-page', '1');

	await page.getByRole('button', { name: 'Zoom avant' }).click();
	await expect(page.getByTestId('book-reader')).toHaveAttribute('data-zoom', '1.25');
	const width = await image.evaluate((element) => (element as HTMLImageElement).style.width);
	expect(width).not.toBe('');

	// Reprise de page au retour, et sens de lecture conservé pour ce livre.
	await page.keyboard.press('ArrowLeft');
	await expect(page.getByTestId('book-reader-progress')).toHaveAttribute('data-page', '2');
	await page.keyboard.press('Escape');
	await expect(page.getByTestId('book-reader')).toBeHidden();

	await page.getByRole('button', { name: 'Lire' }).click();
	await expect(page.getByTestId('book-reader-progress')).toHaveAttribute('data-page', '2');
	await expect(page.getByTestId('book-reader')).toHaveAttribute('data-direction', 'rtl');

	await page.keyboard.press('Escape');
	await expect(page.getByTestId('book-reader')).toBeHidden();

	expect(consoleErrors).toEqual([]);
	expect(pageErrors).toEqual([]);
	expect(externalRequests).toEqual([]);
});

test('fichier corrompu : erreur propre pour PDF et CBZ, retour utilisable', async ({ page }) => {
	for (const format of ['pdf', 'cbz'] as const) {
		await mockBooksRoutes(page, { format, download: 'corrupt' });
		const fixture = BOOK_FIXTURES[format];

		await page.goto(`/web/#/details?id=${fixture.id}`);
		await page.getByRole('button', { name: 'Lire' }).click();

		const error = page.getByTestId('book-reader-error');
		await expect(error).toBeVisible();
		await expect(error).toContainText('corrompu');
		await expect(page.getByTestId('book-reader-page')).toHaveCount(0);
		await expect(page.getByTestId('book-reader')).toHaveAttribute('data-format', format);

		await page.getByTestId('book-reader-error-back').click();
		await expect(page.getByTestId('book-reader')).toBeHidden();
		await expect(page.getByRole('heading', { level: 1, name: fixture.title })).toBeVisible();
	}
});

test('format non pris en charge : message dédié, aucun téléchargement', async ({ page }) => {
	await mockBooksRoutes(page, { format: 'mobi' });
	const { requests } = watchPage(page);
	const fixture = BOOK_FIXTURES.mobi;

	await page.goto(`/web/#/details?id=${fixture.id}`);
	await page.getByRole('button', { name: 'Lire' }).click();

	const error = page.getByTestId('book-reader-error');
	await expect(error).toBeVisible();
	await expect(error).toContainText('pas pris en charge');
	expect(requests.some((url) => url.includes('/Download'))).toBe(false);

	await page.getByTestId('book-reader-error-back').click();
	await expect(page.getByTestId('book-reader')).toBeHidden();
});

test('le DOM rendu des lecteurs paginés passe html-validate', async ({ page }) => {
	for (const format of ['pdf', 'cbz'] as const) {
		await mockBooksRoutes(page, { format });
		await openReader(page, format);

		const report = await createHtmlValidator({ frameworkShell: true }).validateString(
			await page.content()
		);

		expect(messagesOf(report), format).toEqual([]);
		expect(report.valid).toBe(true);

		await page.keyboard.press('Escape');
	}
});

test.describe('captures des lecteurs paginés', () => {
	mkdirSync(SCREENSHOTS, { recursive: true });

	for (const viewport of [
		{ name: '390x844', width: 390, height: 844 },
		{ name: '1440x900', width: 1440, height: 900 }
	] as const) {
		for (const format of ['pdf', 'cbz'] as const) {
			test(`capture ${format} ${viewport.name}`, async ({ page }) => {
				await page.setViewportSize({ width: viewport.width, height: viewport.height });
				await mockBooksRoutes(page, { format });
				await openReader(page, format);

				if (format === 'pdf') {
					await expect
						.poll(() =>
							page
								.getByTestId('book-reader-page')
								.evaluate((element) => (element as HTMLCanvasElement).width)
						)
						.not.toBe(0);
				} else {
					await expect(
						page.frameLocator('[data-testid="book-reader-page"]').locator('#comic-page')
					).toBeVisible();
				}

				await page.waitForTimeout(250);
				await page.screenshot({ path: `${SCREENSHOTS}/${format}-${viewport.name}.png` });
			});
		}

		test(`capture erreur ${viewport.name}`, async ({ page }) => {
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await mockBooksRoutes(page, { format: 'pdf', download: 'corrupt' });
			await page.goto(`/web/#/details?id=${BOOK_FIXTURES.pdf.id}`);
			await page.getByRole('button', { name: 'Lire' }).click();
			await expect(page.getByTestId('book-reader-error')).toBeVisible();
			await page.screenshot({ path: `${SCREENSHOTS}/erreur-pdf-${viewport.name}.png` });
		});
	}

	test('capture focus clavier 1440x900', async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await mockBooksRoutes(page, { format: 'pdf' });
		await openReader(page, 'pdf');
		await page.keyboard.press('Tab');
		await page.screenshot({ path: `${SCREENSHOTS}/focus-pdf-1440x900.png` });
	});
});

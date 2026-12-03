import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';

import { createHtmlValidator, messagesOf } from '../helpers/html';
import { mockDetailsRoutes } from './details';
import {
	MUSIC_VIDEO_ID,
	MUSIC_VIDEO_NAME,
	mockMusicVideoRoutes
} from './musicvideos';
import { signInWithFixture } from './session';

const SCREENSHOTS = 'qa/visual/musicvideos';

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

// Les affiches passent par le service worker en production : on le bloque pour
// laisser `page.route` servir les fixtures (même choix que les autres grilles).
test.use({ serviceWorkers: 'block' });

test.beforeEach(async ({ page }) => {
	await mockDetailsRoutes(page);
	await signInWithFixture(page);
	await mockMusicVideoRoutes(page);
});

test('Clips musicaux → clip → retour, zéro erreur console', async ({ page }) => {
	const { consoleErrors, pageErrors, externalRequests } = watchConsole(page);

	await page.goto('/web/#/musicvideos');
	await expect(page.getByRole('heading', { level: 1, name: 'Clips musicaux' })).toBeVisible();

	const first = page.getByTestId('media-grid-item').first().getByRole('link');
	await expect(first).toHaveAttribute('href', `#/details?id=${MUSIC_VIDEO_ID}`);
	await first.click();

	await expect(page).toHaveURL(new RegExp(`#/details\\?id=${MUSIC_VIDEO_ID}$`));
	await expect(page.getByRole('heading', { level: 1, name: MUSIC_VIDEO_NAME })).toBeVisible();

	await page.goBack();
	await expect(page).toHaveURL(/#\/musicvideos$/);
	await expect(page.getByTestId('media-grid')).toBeVisible();

	expect(consoleErrors).toEqual([]);
	expect(pageErrors).toEqual([]);
	expect(externalRequests).toEqual([]);
});

test('scroll infini : 2 pages, aucun doublon, arrêt en fin de liste', async ({ page }) => {
	const starts: string[] = [];
	page.on('request', (request) => {
		const url = new URL(request.url());
		if (url.pathname !== '/Items') return;
		if (url.searchParams.get('includeItemTypes') !== 'MusicVideo') return;
		starts.push(url.searchParams.get('startIndex') ?? '');
	});

	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/web/#/musicvideos');
	await expect(page.getByTestId('media-grid-item')).toHaveCount(100);

	await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
	await expect(page.getByTestId('media-grid-item')).toHaveCount(120);

	await expect(page.getByTestId('media-grid-sentinel')).toHaveCount(0);
	await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
	// État observable, pas un délai : le réseau doit être au repos (aucune
	// requête /Items tardive) avant de figer la liste des pages demandées.
	await page.waitForLoadState('networkidle');
	await expect(page.getByTestId('media-grid-item')).toHaveCount(120);
	expect(starts).toEqual(['0', '100']);
});

test('le tri de la route change la requête et garde la grille', async ({ page }) => {
	const sortBy: string[] = [];
	page.on('request', (request) => {
		const url = new URL(request.url());
		if (url.pathname !== '/Items') return;
		if (url.searchParams.get('includeItemTypes') !== 'MusicVideo') return;
		sortBy.push(url.searchParams.getAll('sortBy').join(','));
	});

	await page.goto('/web/#/musicvideos');
	await expect(page.getByTestId('media-grid-item').first()).toBeVisible();

	const select = page.getByRole('combobox', { name: 'Trier' });
	await expect(select.locator('option')).toHaveCount(9);
	await select.selectOption('datePlayed');

	await expect.poll(() => sortBy.at(-1)).toBe('DatePlayed,SortName');
	await expect(page.getByTestId('media-grid-item')).toHaveCount(100);
});

test('Tout lire prépare la file, sans lecteur', async ({ page }) => {
	const { consoleErrors } = watchConsole(page);

	await page.goto('/web/#/musicvideos');
	await expect(page.getByTestId('media-grid-item').first()).toBeVisible();

	await page.getByRole('button', { name: 'Tout lire' }).click();

	await expect(page.getByText('File de lecture prête (100 éléments).')).toBeVisible();
	await expect(page.getByTestId('media-grid')).toBeVisible();
	expect(consoleErrors).toEqual([]);
});

test('le DOM rendu passe html-validate', async ({ page }) => {
	await page.goto('/web/#/musicvideos');
	await expect(page.getByRole('heading', { level: 1, name: 'Clips musicaux' })).toBeVisible();
	await expect(page.getByTestId('media-grid-item').first()).toBeVisible();

	const report = await createHtmlValidator({ frameworkShell: true }).validateString(
		await page.content()
	);
	expect(messagesOf(report)).toEqual([]);
	expect(report.valid).toBe(true);
});

test('le focus clavier atteint une carte et reste visible', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/web/#/musicvideos');
	await expect(page.getByTestId('media-grid-item').first()).toBeVisible();

	let focused: { href: string; outline: string; width: string } | null = null;
	for (let index = 0; index < 140; index += 1) {
		await page.keyboard.press('Tab');
		focused = await page.evaluate(() => {
			const element = document.activeElement as HTMLElement | null;
			if (!element) return { href: '', outline: 'none', width: '0px' };
			const style = getComputedStyle(element);
			return {
				href: element.getAttribute('href') ?? '',
				outline: style.outlineStyle,
				width: style.outlineWidth
			};
		});
		if (focused.href.includes('#/details?id=')) break;
	}

	expect(focused?.href).toContain('#/details?id=');
	expect(focused?.outline).not.toBe('none');
	expect(focused?.width).not.toBe('0px');
});

test('aucun débordement horizontal à 390, 1440 et 1920', async ({ page }) => {
	for (const width of [390, 1440, 1920]) {
		await page.setViewportSize({ width, height: 900 });
		await page.goto('/web/#/musicvideos');
		await expect(page.getByRole('heading', { level: 1, name: 'Clips musicaux' })).toBeVisible();
		await expect(page.getByTestId('media-grid-item').first()).toBeVisible();

		const overflow = await page.evaluate(
			() => document.documentElement.scrollWidth - document.documentElement.clientWidth
		);
		expect(overflow, `musicvideos à ${width}px`).toBe(0);
	}
});

test.describe('porte visuelle', () => {
	mkdirSync(SCREENSHOTS, { recursive: true });

	const viewports = [
		{ name: '390x844', width: 390, height: 844 },
		{ name: '1440x900', width: 1440, height: 900 }
	];

	for (const viewport of viewports) {
		test(`chargé ${viewport.name}`, async ({ page }) => {
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.goto('/web/#/musicvideos');
			await expect(page.getByTestId('media-grid-item').first()).toBeVisible();
			await page.waitForLoadState('networkidle');
			await page.waitForTimeout(200);

			await page.screenshot({ path: `${SCREENSHOTS}/clips-${viewport.name}.png` });
		});

		test(`chargement ${viewport.name}`, async ({ page }) => {
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.route(
				(url) => url.pathname === '/Items',
				async (routeRequest) => {
					await new Promise((resolve) => setTimeout(resolve, 2_500));
					await routeRequest.fallback();
				}
			);

			await page.goto('/web/#/musicvideos');
			await expect(page.getByTestId('media-grid-skeleton').first()).toBeVisible();
			await page.screenshot({ path: `${SCREENSHOTS}/clips-chargement-${viewport.name}.png` });
		});

		test(`vide ${viewport.name}`, async ({ page }) => {
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.route(
				(url) => url.pathname === '/Items',
				(routeRequest) =>
					routeRequest.fulfill({
						status: 200,
						contentType: 'application/json',
						body: JSON.stringify({ Items: [], TotalRecordCount: 0, StartIndex: 0 })
					})
			);

			await page.goto('/web/#/musicvideos');
			await expect(
				page.getByRole('heading', {
					level: 2,
					name: "Aucun article n'est actuellement disponible."
				})
			).toBeVisible();
			await page.screenshot({ path: `${SCREENSHOTS}/clips-vide-${viewport.name}.png` });
		});
	}

	test('focus clavier 1440x900', async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/musicvideos');
		await expect(page.getByTestId('media-grid-item').first()).toBeVisible();

		for (let index = 0; index < 140; index += 1) {
			await page.keyboard.press('Tab');
			const href = await page.evaluate(
				() => document.activeElement?.getAttribute('href') ?? ''
			);
			if (href.includes('#/details?id=')) break;
		}

		await page.screenshot({ path: `${SCREENSHOTS}/focus-clavier-1440x900.png` });
	});
});

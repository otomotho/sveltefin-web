import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';

import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models';

import { createHtmlValidator, messagesOf } from '../helpers/html';
import { mockDetailsRoutes } from './details';
import { signInWithFixture } from './session';
import {
	SHOWS_EPISODE_ID,
	SHOWS_SEASON_ID,
	SHOWS_SERIES_ID,
	mockShowsRoutes
} from './shows';

const SCREENSHOTS = 'qa/visual/shows';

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
// laisser `page.route` servir les fixtures (même choix que les autres écrans).
test.use({ serviceWorkers: 'block' });

test.beforeEach(async ({ page }) => {
	await mockDetailsRoutes(page);
	await signInWithFixture(page);
	await mockShowsRoutes(page);
});

test('Séries → série → saison → épisode, zéro erreur console', async ({ page }) => {
	const { consoleErrors, pageErrors, externalRequests } = watchConsole(page);

	await page.goto('/web/#/tv');
	await expect(page.getByRole('heading', { level: 1, name: 'Séries' })).toBeVisible();
	await expect(page.getByTestId('media-grid-item')).toHaveCount(3);

	const first = page.getByTestId('media-grid-item').first().getByRole('link');
	await expect(first).toHaveAttribute('href', `#/details?id=${SHOWS_SERIES_ID}`);
	await first.click();

	await expect(page).toHaveURL(new RegExp(`#/details\\?id=${SHOWS_SERIES_ID}$`));
	await expect(page.getByRole('heading', { level: 1, name: 'Severance' })).toBeVisible();

	const season = page.getByRole('link', { name: /Saison 1/ });
	await expect(season).toHaveAttribute('href', `#/details?id=${SHOWS_SEASON_ID}`);
	await season.click();

	await expect(page).toHaveURL(new RegExp(`#/details\\?id=${SHOWS_SEASON_ID}$`));
	await expect(page.getByRole('heading', { level: 1, name: 'Saison 1' })).toBeVisible();
	await expect(page.getByText('À venir')).toBeVisible();

	await page
		.getByRole('link', { name: 'Good News About Hell', exact: true })
		.click();

	await expect(page).toHaveURL(new RegExp(`#/details\\?id=${SHOWS_EPISODE_ID}$`));
	await expect(
		page.getByRole('heading', { level: 1, name: 'Good News About Hell' })
	).toBeVisible();
	await expect(page.getByRole('link', { name: 'Severance' })).toHaveAttribute(
		'href',
		`#/details?id=${SHOWS_SERIES_ID}`
	);

	expect(consoleErrors).toEqual([]);
	expect(pageErrors).toEqual([]);
	expect(externalRequests).toEqual([]);
});

test('scroll infini : deux pages, aucun doublon, arrêt en fin de liste', async ({ page }) => {
	const series: BaseItemDto[] = Array.from({ length: 130 }, (_, index) => ({
		Id: `series-${String(index).padStart(3, '0')}`,
		Name: `Série ${index}`,
		SortName: `serie ${index}`,
		Type: 'Series',
		MediaType: 'Video',
		ProductionYear: 2020 + (index % 5),
		ImageTags: { Primary: `series-tag-${index}` }
	}));
	const starts: string[] = [];
	page.on('request', (request) => {
		const url = new URL(request.url());
		if (url.pathname !== '/Items') return;
		starts.push(url.searchParams.get('startIndex') ?? '');
	});
	await page.route((url) => url.pathname === '/Items', (route) => {
		const startIndex = Number(
			new URL(route.request().url()).searchParams.get('startIndex') ?? '0'
		);
		return route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({
				Items: series.slice(startIndex, startIndex + 100),
				TotalRecordCount: series.length,
				StartIndex: startIndex
			})
		});
	});

	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/web/#/tv');
	await expect(page.getByTestId('media-grid-item')).toHaveCount(100);

	await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
	await expect(page.getByTestId('media-grid-item')).toHaveCount(130);
	await expect(page.getByTestId('media-grid-sentinel')).toHaveCount(0);

	await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
	await page.waitForTimeout(400);
	await expect(page.getByTestId('media-grid-item')).toHaveCount(130);
	expect(starts).toEqual(['0', '100']);
});

test('bibliothèque sans série : état vide explicite', async ({ page }) => {
	await page.route(
		(url) => url.pathname === '/Items',
		(route) =>
			route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({ Items: [], TotalRecordCount: 0, StartIndex: 0 })
			})
	);

	await page.goto('/web/#/tv');
	await expect(
		page.getByRole('heading', {
			level: 2,
			name: "Aucun article n'est actuellement disponible."
		})
	).toBeVisible();
});

test('le DOM rendu de #/tv passe html-validate', async ({ page }) => {
	await page.goto('/web/#/tv');
	await expect(page.getByTestId('media-grid-item').first()).toBeVisible();

	const report = await createHtmlValidator({ frameworkShell: true }).validateString(
		await page.content()
	);
	expect(messagesOf(report)).toEqual([]);
	expect(report.valid).toBe(true);
});

test('le focus clavier atteint une carte et reste visible', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/web/#/tv');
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
		await page.goto('/web/#/tv');
		await expect(page.getByRole('heading', { level: 1, name: 'Séries' })).toBeVisible();
		await expect(page.getByTestId('media-grid-item').first()).toBeVisible();

		const overflow = await page.evaluate(
			() => document.documentElement.scrollWidth - document.documentElement.clientWidth
		);
		expect(overflow, `débordement à ${width}px`).toBe(0);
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
			await page.goto('/web/#/tv');
			await expect(page.getByRole('heading', { level: 1, name: 'Séries' })).toBeVisible();
			await expect(page.getByTestId('media-grid-item').first()).toBeVisible();
			await page.waitForLoadState('networkidle');
			await page.waitForTimeout(200);

			await page.screenshot({ path: `${SCREENSHOTS}/grille-${viewport.name}.png` });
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

			await page.goto('/web/#/tv');
			await expect(page.getByTestId('media-grid-skeleton').first()).toBeVisible();
			await page.screenshot({ path: `${SCREENSHOTS}/chargement-${viewport.name}.png` });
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

			await page.goto('/web/#/tv');
			await expect(
				page.getByRole('heading', {
					level: 2,
					name: "Aucun article n'est actuellement disponible."
				})
			).toBeVisible();
			await page.screenshot({ path: `${SCREENSHOTS}/vide-${viewport.name}.png` });
		});
	}

	test('chargé 1920x1080', async ({ page }) => {
		await page.setViewportSize({ width: 1920, height: 1080 });
		await page.goto('/web/#/tv');
		await expect(page.getByTestId('media-grid-item').first()).toBeVisible();
		await page.waitForLoadState('networkidle');
		await page.waitForTimeout(200);

		await page.screenshot({ path: `${SCREENSHOTS}/grille-1920x1080.png` });
	});

	test('focus clavier 1440x900', async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/tv');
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

	test('page série 1440x900', async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto(`/web/#/details?id=${SHOWS_SERIES_ID}`);
		await expect(page.getByRole('heading', { level: 1, name: 'Severance' })).toBeVisible();
		await expect(page.getByRole('link', { name: /Saison 1/ })).toBeVisible();
		await page.waitForLoadState('networkidle');
		await page.waitForTimeout(200);

		await page.screenshot({ path: `${SCREENSHOTS}/serie-1440x900.png` });
	});

	for (const viewport of viewports) {
		test(`page saison ${viewport.name}`, async ({ page }) => {
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.goto(`/web/#/details?id=${SHOWS_SEASON_ID}`);
			await expect(page.getByRole('heading', { level: 1, name: 'Saison 1' })).toBeVisible();
			await expect(page.getByText('À venir')).toBeVisible();
			await page.waitForLoadState('networkidle');
			await page.waitForTimeout(200);

			await page.screenshot({ path: `${SCREENSHOTS}/saison-${viewport.name}.png` });
		});
	}
});

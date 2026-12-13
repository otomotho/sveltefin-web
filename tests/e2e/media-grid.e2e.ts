import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';

import { createHtmlValidator, messagesOf } from '../helpers/html';
import { mockDetailsRoutes } from './details';
import { GRID_MATRIX_ID, mockMediaGridRoutes, type GridRoute } from './media-grid';
import { signInWithFixture } from './session';

const SCREENSHOTS = 'qa/visual/media-grid';

const ROUTES: readonly { id: GridRoute; path: string; title: string }[] = [
	{ id: 'movies', path: '#/movies', title: 'Films' },
	{ id: 'mixed', path: '#/mixed', title: 'Films et séries mélangés' },
	{ id: 'homevideos', path: '#/homevideos', title: 'Vidéos' }
];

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
// laisser `page.route` servir les fixtures (même choix que l'accueil/détails).
test.use({ serviceWorkers: 'block' });

test.beforeEach(async ({ page }) => {
	await mockDetailsRoutes(page);
	await signInWithFixture(page);
	await mockMediaGridRoutes(page);
});

test('Films → carte → détails → retour, zéro erreur console', async ({ page }) => {
	const { consoleErrors, pageErrors, externalRequests } = watchConsole(page);

	await page.goto('/web/#/movies');
	await expect(page.getByRole('heading', { level: 1, name: 'Films' })).toBeVisible();

	// État de pagination de la référence : « 1-N sur total » dès que le serveur
	// donne le total (la grille charge par pages successives).
	await expect(page.getByTestId('media-grid-range')).toContainText('sur');

	const first = page.getByTestId('media-grid-item').first().getByRole('link');
	await expect(first).toHaveAttribute('href', `#/details?id=${GRID_MATRIX_ID}`);
	await first.click();

	await expect(page).toHaveURL(new RegExp(`#/details\\?id=${GRID_MATRIX_ID}$`));
	await expect(page.getByRole('heading', { level: 1, name: 'The Matrix' })).toBeVisible();

	// La barre « Retour » de la page détails ramène à l'accueil (#28) ; ici on
	// vérifie le retour navigateur, qui doit restaurer la grille d'origine.
	await page.goBack();
	await expect(page).toHaveURL(/#\/movies$/);
	await expect(page.getByTestId('media-grid')).toBeVisible();

	expect(consoleErrors).toEqual([]);
	expect(pageErrors).toEqual([]);
	expect(externalRequests).toEqual([]);
});

test('scroll infini : 3 pages, aucun doublon, arrêt en fin de liste', async ({ page }) => {
	const starts: string[] = [];
	page.on('request', (request) => {
		const url = new URL(request.url());
		if (url.pathname !== '/Items') return;
		starts.push(url.searchParams.get('startIndex') ?? '');
	});

	// Le navigateur ancre le scroll sur la sentinelle quand des cartes sont
	// ajoutées : elle peut rester intersectée, ou le devenir pendant que
	// `loadMore` est en vol (l'événement est alors perdu). Repasser par le haut
	// force la transition non-intersectée → intersectée que l'observer guette ;
	// le double rAF laisse le premier état être livré.
	const scrollToEnd = async (): Promise<void> => {
		await page.evaluate(() => window.scrollTo(0, 0));
		await page.evaluate(
			() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
		);
		await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
	};

	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/web/#/movies');
	await expect(page.getByTestId('media-grid-item')).toHaveCount(100);
	// `aria-busy` est posé tant que la page suivante est en vol : scroller avant
	// qu'il retombe peut perdre l'appel de `loadMore`.
	await expect(page.getByTestId('media-grid')).not.toHaveAttribute('aria-busy', 'true');

	await scrollToEnd();
	await expect(page.getByTestId('media-grid-item')).toHaveCount(200);
	await expect(page.getByTestId('media-grid')).not.toHaveAttribute('aria-busy', 'true');

	await scrollToEnd();
	await expect(page.getByTestId('media-grid-item')).toHaveCount(250);

	await expect(page.getByTestId('media-grid-sentinel')).toHaveCount(0);
	await scrollToEnd();
	// État observable, pas un délai : le réseau doit être au repos (aucune
	// requête /Items tardive) avant de figer la liste des pages demandées.
	await page.waitForLoadState('networkidle');
	await expect(page.getByTestId('media-grid-item')).toHaveCount(250);
	expect(starts).toEqual(['0', '100', '200']);
});

test('le DOM rendu passe html-validate sur les trois routes', async ({ page }) => {
	for (const route of ROUTES) {
		await page.goto(`/web/${route.path}`);
		await expect(page.getByRole('heading', { level: 1, name: route.title })).toBeVisible();
		await expect(page.getByTestId('media-grid-item').first()).toBeVisible();

		const report = await createHtmlValidator({ frameworkShell: true }).validateString(
			await page.content()
		);
		expect(messagesOf(report), route.path).toEqual([]);
		expect(report.valid, route.path).toBe(true);
	}
});

test('le focus clavier atteint une carte et reste visible', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/web/#/movies');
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
	for (const route of ROUTES) {
		for (const width of [390, 1440, 1920]) {
			await page.setViewportSize({ width, height: 900 });
			await page.goto(`/web/${route.path}`);
			await expect(page.getByRole('heading', { level: 1, name: route.title })).toBeVisible();
			await expect(page.getByTestId('media-grid-item').first()).toBeVisible();

			const overflow = await page.evaluate(
				() => document.documentElement.scrollWidth - document.documentElement.clientWidth
			);
			expect(overflow, `${route.path} à ${width}px`).toBe(0);
		}
	}
});

test.describe('porte visuelle', () => {
	mkdirSync(SCREENSHOTS, { recursive: true });

	const viewports = [
		{ name: '390x844', width: 390, height: 844 },
		{ name: '1440x900', width: 1440, height: 900 }
	];

	for (const route of ROUTES) {
		for (const viewport of viewports) {
			test(`chargé ${route.id} ${viewport.name}`, async ({ page }) => {
				await page.setViewportSize({ width: viewport.width, height: viewport.height });
				await page.goto(`/web/${route.path}`);
				await expect(page.getByRole('heading', { level: 1, name: route.title })).toBeVisible();
				await expect(page.getByTestId('media-grid-item').first()).toBeVisible();
				await page.waitForLoadState('networkidle');
				await page.waitForTimeout(200);

				await page.screenshot({
					path: `${SCREENSHOTS}/${route.id}-${viewport.name}.png`
				});
			});

			test(`chargement ${route.id} ${viewport.name}`, async ({ page }) => {
				await page.setViewportSize({ width: viewport.width, height: viewport.height });
				await page.route(
					(url) => url.pathname === '/Items',
					async (routeRequest) => {
						await new Promise((resolve) => setTimeout(resolve, 2_500));
						await routeRequest.fallback();
					}
				);

				await page.goto(`/web/${route.path}`);
				await expect(page.getByTestId('media-grid-skeleton').first()).toBeVisible();
				await page.screenshot({
					path: `${SCREENSHOTS}/${route.id}-chargement-${viewport.name}.png`
				});
			});

			test(`vide ${route.id} ${viewport.name}`, async ({ page }) => {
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

				await page.goto(`/web/${route.path}`);
				await expect(
					page.getByRole('heading', {
						level: 2,
						name: "Aucun article n'est actuellement disponible."
					})
				).toBeVisible();
				await page.screenshot({
					path: `${SCREENSHOTS}/${route.id}-vide-${viewport.name}.png`
				});
			});
		}
	}

	test('chargé films 1920x1080', async ({ page }) => {
		await page.setViewportSize({ width: 1920, height: 1080 });
		await page.goto('/web/#/movies');
		await expect(page.getByRole('heading', { level: 1, name: 'Films' })).toBeVisible();
		await expect(page.getByTestId('media-grid-item').first()).toBeVisible();
		await page.waitForLoadState('networkidle');
		await page.waitForTimeout(200);

		await page.screenshot({ path: `${SCREENSHOTS}/movies-1920x1080.png` });
	});

	test('focus clavier 1440x900', async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/movies');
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

test('index alphabétique : une lettre filtre la grille et l’URL, un second clic retire', async ({
	page
}) => {
	await page.goto('/web/#/movies');
	await expect(page.getByRole('heading', { level: 1, name: 'Films' })).toBeVisible();
	await expect(page.getByTestId('media-grid-item')).not.toHaveCount(0);

	const picker = page.getByTestId('media-grid-alpha');
	await expect(picker).toBeVisible();

	// « T » : The Matrix (et les films commençant par T), tri côté fixture.
	await picker.getByRole('button', { name: 'T', exact: true }).click();
	await expect(page).toHaveURL(/nameStartsWith=T/);
	await expect(picker.getByRole('button', { name: 'T', exact: true })).toHaveAttribute(
		'aria-pressed',
		'true'
	);
	await expect(page.getByTestId('media-grid-item').first()).toContainText('The Matrix');

	// Second clic : le filtre tombe, les autres cartes reviennent.
	await picker.getByRole('button', { name: 'T', exact: true }).click();
	await expect(page).not.toHaveURL(/nameStartsWith=/);
	await expect(picker.getByRole('button', { name: 'T', exact: true })).toHaveAttribute(
		'aria-pressed',
		'false'
	);
});

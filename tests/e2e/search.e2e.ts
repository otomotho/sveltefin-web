import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';

import { createHtmlValidator, messagesOf } from '../helpers/html';
import { mockDetailsRoutes } from './details';
import { mockSearchRoutes, SEARCH_MOVIE_ID, SEARCH_PERSON_ID } from './search';
import { signInWithFixture } from './session';

const SCREENSHOTS = 'tests/e2e/visual/search';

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

test.use({ serviceWorkers: 'block' });

test.beforeEach(async ({ page }) => {
	await mockDetailsRoutes(page);
	await signInWithFixture(page);
	await mockSearchRoutes(page);
});

test('recherche : debounce, résultats par catégorie et clic vers les détails', async ({ page }) => {
	const { consoleErrors, pageErrors, externalRequests } = watchConsole(page);
	const searchTerms: string[] = [];
	page.on('request', (request) => {
		const url = new URL(request.url());
		if (url.pathname !== '/Items') return;
		const term = url.searchParams.get('searchTerm');
		if (term) searchTerms.push(term);
	});

	await page.goto('/web/#/search');
	const input = page.getByRole('searchbox');
	await expect(input).toBeFocused();
	await expect(page.getByRole('heading', { level: 2, name: 'Suggestions' })).toBeVisible();
	expect(searchTerms).toEqual([]);

	await input.pressSequentially('matrix', { delay: 60 });
	await expect(page.getByRole('heading', { level: 2, name: 'Films' })).toBeVisible();
	await expect(page.getByRole('heading', { level: 2, name: 'Séries' })).toBeVisible();
	await expect(page.getByRole('heading', { level: 2, name: 'Personnes' })).toBeVisible();

	// Une frappe = un seul palier : aucun terme intermédiaire n'est parti.
	expect([...new Set(searchTerms)]).toEqual(['matrix']);
	expect(searchTerms).toHaveLength(2); // résultat principal + vidéos

	const movie = page.getByTestId('search-grid-Movies').getByRole('link', { name: /The Matrix/ });
	await expect(movie).toHaveAttribute('href', `#/details?id=${SEARCH_MOVIE_ID}`);

	await expect(
		page.getByTestId('search-grid-People').getByRole('link', { name: /Keanu Reeves/ })
	).toHaveAttribute('href', `#/details?id=${SEARCH_PERSON_ID}`);

	await movie.click();
	await expect(page).toHaveURL(new RegExp(`#/details\\?id=${SEARCH_MOVIE_ID}$`));
	await expect(page.getByRole('heading', { level: 1, name: 'The Matrix' })).toBeVisible();

	expect(consoleErrors).toEqual([]);
	expect(pageErrors).toEqual([]);
	expect(externalRequests).toEqual([]);
});

test('effacement : retour à l’état initial, focus sur le champ, sans requête', async ({ page }) => {
	const { consoleErrors, pageErrors } = watchConsole(page);

	await page.goto('/web/#/search?query=matrix');
	await expect(page.getByRole('heading', { level: 2, name: 'Films' })).toBeVisible();

	const searchTerms: string[] = [];
	page.on('request', (request) => {
		const url = new URL(request.url());
		if (url.pathname === '/Items' && url.searchParams.get('searchTerm')) {
			searchTerms.push(url.searchParams.get('searchTerm')!);
		}
	});

	await page.getByRole('button', { name: 'Effacer la recherche' }).click();

	const input = page.getByRole('searchbox');
	await expect(input).toHaveValue('');
	await expect(input).toBeFocused();
	await expect(page.getByRole('heading', { level: 2, name: 'Suggestions' })).toBeVisible();
	await expect(page).toHaveURL(/#\/search$/);
	expect(searchTerms).toEqual([]);

	expect(consoleErrors).toEqual([]);
	expect(pageErrors).toEqual([]);
});

test('aucun résultat : état vide explicite', async ({ page }) => {
	const { consoleErrors, pageErrors } = watchConsole(page);

	const empty = JSON.stringify({ Items: [], TotalRecordCount: 0, StartIndex: 0 });
	await page.route(
		(url) => url.pathname === '/Items',
		(route) => route.fulfill({ status: 200, contentType: 'application/json', body: empty })
	);
	await page.route(
		(url) => url.pathname === '/Persons',
		(route) => route.fulfill({ status: 200, contentType: 'application/json', body: empty })
	);
	await page.route(
		(url) => url.pathname === '/Studios',
		(route) => route.fulfill({ status: 200, contentType: 'application/json', body: empty })
	);

	await page.goto('/web/#/search?query=zzz');
	await expect(
		page.getByRole('heading', { level: 2, name: /Aucun résultat trouvé pour/ })
	).toBeVisible();

	expect(consoleErrors).toEqual([]);
	expect(pageErrors).toEqual([]);
});

test('le focus clavier sur le champ est visible au chargement', async ({ page }) => {
	await page.goto('/web/#/search');
	const input = page.getByRole('searchbox');
	await expect(input).toBeFocused();

	const fieldStyle = await input.evaluate((element) => {
		const field = element.closest('.search-field');
		if (!field) return { outlineStyle: 'none', outlineWidth: '0px' };
		const style = getComputedStyle(field);
		return { outlineStyle: style.outlineStyle, outlineWidth: style.outlineWidth };
	});

	expect(fieldStyle.outlineStyle).not.toBe('none');
	expect(fieldStyle.outlineWidth).not.toBe('0px');
});

test('le DOM rendu de la recherche passe html-validate', async ({ page }) => {
	for (const path of ['#/search', '#/search?query=matrix']) {
		await page.goto(`/web/${path}`);
		const heading = path.includes('matrix') ? 'Films' : 'Suggestions';
		await expect(page.getByRole('heading', { level: 2, name: heading })).toBeVisible();

		const report = await createHtmlValidator({ frameworkShell: true }).validateString(
			await page.content()
		);
		expect(messagesOf(report), path).toEqual([]);
		expect(report.valid, path).toBe(true);
	}
});

test('aucun débordement horizontal à 390, 1440 et 1920', async ({ page }) => {
	for (const width of [390, 1440, 1920]) {
		await page.setViewportSize({ width, height: 900 });
		await page.goto('/web/#/search?query=matrix');
		await expect(page.getByRole('heading', { level: 2, name: 'Films' })).toBeVisible();

		const overflow = await page.evaluate(
			() => document.documentElement.scrollWidth - document.documentElement.clientWidth
		);
		expect(overflow, `${width}px`).toBe(0);
	}
});

test.describe('porte visuelle', () => {
	mkdirSync(SCREENSHOTS, { recursive: true });

	const viewports = [
		{ name: '390x844', width: 390, height: 844 },
		{ name: '1440x900', width: 1440, height: 900 }
	];

	for (const viewport of viewports) {
		test(`initial ${viewport.name}`, async ({ page }) => {
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.goto('/web/#/search');
			await expect(page.getByRole('heading', { level: 2, name: 'Suggestions' })).toBeVisible();
			await page.waitForLoadState('networkidle');
			await page.waitForTimeout(200);
			await page.screenshot({ path: `${SCREENSHOTS}/initial-${viewport.name}.png` });
		});

		test(`résultats ${viewport.name}`, async ({ page }) => {
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.goto('/web/#/search?query=matrix');
			await expect(page.getByRole('heading', { level: 2, name: 'Films' })).toBeVisible();
			await page.waitForLoadState('networkidle');
			await page.waitForTimeout(200);
			await page.screenshot({ path: `${SCREENSHOTS}/resultats-${viewport.name}.png` });
		});

		test(`vide ${viewport.name}`, async ({ page }) => {
			const empty = JSON.stringify({ Items: [], TotalRecordCount: 0, StartIndex: 0 });
			await page.route(
				(url) => url.pathname === '/Items',
				(route) => route.fulfill({ status: 200, contentType: 'application/json', body: empty })
			);
			await page.route(
				(url) => url.pathname === '/Persons',
				(route) => route.fulfill({ status: 200, contentType: 'application/json', body: empty })
			);
			await page.route(
				(url) => url.pathname === '/Studios',
				(route) => route.fulfill({ status: 200, contentType: 'application/json', body: empty })
			);

			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.goto('/web/#/search?query=zzz');
			await expect(
				page.getByRole('heading', { level: 2, name: /Aucun résultat trouvé pour/ })
			).toBeVisible();
			await page.screenshot({ path: `${SCREENSHOTS}/vide-${viewport.name}.png` });
		});
	}

	test('focus clavier 1440x900', async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/search');
		await expect(page.getByRole('searchbox')).toBeFocused();
		await page.screenshot({ path: `${SCREENSHOTS}/focus-clavier-1440x900.png` });
	});
});

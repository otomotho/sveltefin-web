import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';

import { DEMO_USER_ID } from '../fixtures/api';
import { createHtmlValidator, messagesOf } from '../helpers/html';
import { MATRIX_ID, mockDetailsRoutes, movie } from './details';
import { signInWithFixture } from './session';

const SCREENSHOTS = 'qa/visual/user-actions';

// Les images de cartes sont servies par le service worker ; on le bloque pour
// que `page.route` intercepte les visuels et les actions.
test.use({ serviceWorkers: 'block' });

test.beforeEach(async ({ page }) => {
	await mockDetailsRoutes(page);
	await signInWithFixture(page);
});

function matrixCard(page: import('@playwright/test').Page) {
	return page
		.locator('[data-section-id="resume"]')
		.getByRole('link', { name: /the matrix/i });
}

/** Clique au centre du cran demandé (1–10) sur le slider d'étoiles. */
async function clickRatingStep(page: import('@playwright/test').Page, step: number): Promise<void> {
	const slider = page.getByRole('slider', { name: 'Votre note' });
	const box = await slider.boundingBox();
	if (!box) throw new Error('slider de note sans boîte');
	await page.mouse.click(box.x + (box.width * (step - 0.5)) / 10, box.y + box.height / 2);
}

test('bascule le favori depuis une carte et met à jour les autres cartes', async ({ page }) => {
	const consoleErrors: string[] = [];
	page.on('console', (message) => {
		if (message.type() === 'error') consoleErrors.push(message.text());
	});
	await page.goto('/web/#/home');
	const card = matrixCard(page);
	await expect(card).toBeVisible();
	await card.hover();

	const favorite = card.locator('xpath=..').getByTestId('card-favorite');
	await expect(favorite).toHaveAttribute('aria-pressed', 'false');
	const [request] = await Promise.all([
		page.waitForRequest((request) => request.url().includes('/UserFavoriteItems/')),
		favorite.click()
	]);

	await expect(favorite).toHaveAttribute('aria-pressed', 'true');
	await expect(favorite).toHaveAccessibleName('Retirer des favoris');
	expect(request.url()).toContain(`/UserFavoriteItems/${MATRIX_ID}`);

	const report = await createHtmlValidator({ frameworkShell: true }).validateString(
		await page.content()
	);
	expect(messagesOf(report)).toEqual([]);
	expect(consoleErrors).toEqual([]);
});

test('deux onglets restent cohérents via les storage events', async ({ context, page }) => {
	await page.goto('/web/#/home');
	const first = matrixCard(page);
	await expect(first).toBeVisible();
	await first.hover();

	const secondPage = await context.newPage();
	await mockDetailsRoutes(secondPage);
	await signInWithFixture(secondPage);
	await secondPage.goto('/web/#/home');
	const second = matrixCard(secondPage);
	await expect(second).toBeVisible();
	await second.hover();
	await expect(
		second.locator('xpath=..').getByTestId('card-favorite')
	).toHaveAttribute('aria-pressed', 'false');

	await first.locator('xpath=..').getByTestId('card-favorite').click();

	await expect(
		second.locator('xpath=..').getByTestId('card-favorite')
	).toHaveAttribute('aria-pressed', 'true');
	await secondPage.close();
});

test('un échec réseau rétablit l’état et affiche le message', async ({ page }) => {
	await page.route('**/UserFavoriteItems/**', (route) =>
		route.fulfill({
			status: 500,
			contentType: 'application/json',
			body: JSON.stringify({ message: 'boom' })
		})
	);

	await page.goto('/web/#/home');
	const card = matrixCard(page);
	await expect(card).toBeVisible();
	await card.hover();
	const favorite = card.locator('xpath=..').getByTestId('card-favorite');

	await favorite.click();

	const alert = page.getByTestId('user-action-error');
	await expect(alert).toBeVisible();
	await expect(alert).toContainText('L’affichage a été rétabli');
	await expect(favorite).toHaveAttribute('aria-pressed', 'false');
});

test('plugin absent de config.json : la page détails reste sans note', async ({ page }) => {
	await page.route('**/config.json', (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({ sveltefin: { plugins: [] } })
		})
	);

	await page.goto('/web/#/details?id=' + MATRIX_ID);
	await expect(page.getByRole('heading', { level: 1, name: 'The Matrix' })).toBeVisible();
	await expect(page.getByTestId('details-rating')).toHaveCount(0);
	await expect(page.getByRole('slider')).toHaveCount(0);
});

test('note par crans 1–10 : la position X choisit le cran 8, puis le reclic retire la note', async ({ page }) => {
	await page.goto('/web/#/details?id=' + MATRIX_ID);
	const hero = page.getByTestId('details-hero');
	const slider = hero.getByRole('slider', { name: 'Votre note' });
	const group = page.getByTestId('details-rating');

	const [first] = await Promise.all([
		page.waitForRequest(
			(request) =>
				request.method() === 'POST' &&
				new URL(request.url()).pathname === `/UserItems/${MATRIX_ID}/UserData`
		),
		clickRatingStep(page, 8)
	]);
	expect(first.postDataJSON()).toEqual({ Rating: 8 });
	await expect(slider).toHaveAttribute('aria-valuenow', '8');
	await expect(hero.locator('.rating-value')).toHaveText('8/10');
	await expect(group).toHaveAttribute('aria-busy', 'false');

	const [second] = await Promise.all([
		page.waitForRequest(
			(request) =>
				request.method() === 'POST' &&
				new URL(request.url()).pathname === `/UserItems/${MATRIX_ID}/UserData`
		),
		clickRatingStep(page, 8)
	]);
	expect(second.postDataJSON()).toEqual({ Rating: 0 });
	await expect(slider).toHaveAttribute('aria-valuenow', '1');
	await expect(hero.locator('.rating-value')).toHaveText('0/10');
});

test('plugin simkl : la note est écrite dans Jellyfin puis poussée vers Simkl', async ({ page }) => {
	await page.route('**/config.json', (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({
				sveltefin: { plugins: ['rating', 'simkl'], simkl: { clientId: 'e2e-client' } }
			})
		})
	);
	await page.addInitScript(
		(key) =>
			localStorage.setItem(
				key,
				JSON.stringify({
					accessToken: 'e2e-token',
					refreshToken: 'e2e-refresh',
					expiresAt: Date.now() + 3_600_000
				})
			),
		`sveltefin.simkl.session.v1.${DEMO_USER_ID}`
	);
	// La fixture n'a pas de ProviderIds : on en ajoute un pour la preuve Simkl.
	await page.route(
		(url) => url.pathname === `/Items/${MATRIX_ID}`,
		(route) =>
			route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({ ...movie, ProviderIds: { Tmdb: '603' } })
			})
	);
	await page.route('https://api.simkl.com/sync/ratings', (route) =>
		route.fulfill({
			status: 201,
			contentType: 'application/json',
			body: JSON.stringify({ added: { movies: 1 } })
		})
	);

	const order: string[] = [];
	page.on('request', (request) => {
		if (request.method() !== 'POST') return;
		const url = new URL(request.url());
		if (url.pathname === `/UserItems/${MATRIX_ID}/UserData` || url.pathname === '/sync/ratings') {
			order.push(url.pathname);
		}
	});

	await page.goto('/web/#/details?id=' + MATRIX_ID);
	await expect(page.getByRole('heading', { level: 1, name: 'The Matrix' })).toBeVisible();
	await expect(page.getByTestId('details-rating')).toBeVisible();

	const [simklRequest] = await Promise.all([
		page.waitForRequest(
			(request) =>
				request.method() === 'POST' &&
				request.url().startsWith('https://api.simkl.com/sync/ratings')
		),
		clickRatingStep(page, 8)
	]);

	expect(simklRequest.postDataJSON()).toEqual({
		movies: [{ rating: 8, ids: { tmdb: '603' } }]
	});
	expect(order).toEqual([`/UserItems/${MATRIX_ID}/UserData`, '/sync/ratings']);
});

test('plugin simkl inactif : la note Jellyfin part sans aucune requête Simkl', async ({ page }) => {
	await page.route('**/config.json', (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({ sveltefin: { plugins: ['rating'] } })
		})
	);
	// Même connecté (token présent), un plugin non activé ne doit rien appeler.
	await page.addInitScript(
		(key) =>
			localStorage.setItem(
				key,
				JSON.stringify({
					accessToken: 'e2e-token',
					refreshToken: 'e2e-refresh',
					expiresAt: Date.now() + 3_600_000
				})
			),
		`sveltefin.simkl.session.v1.${DEMO_USER_ID}`
	);

	const simklRequests: string[] = [];
	await page.route('https://api.simkl.com/**', (route) => {
		simklRequests.push(route.request().url());
		return route.abort();
	});

	await page.goto('/web/#/details?id=' + MATRIX_ID);
	await expect(page.getByRole('heading', { level: 1, name: 'The Matrix' })).toBeVisible();

	const [written] = await Promise.all([
		page.waitForRequest(
			(request) =>
				request.method() === 'POST' &&
				new URL(request.url()).pathname === `/UserItems/${MATRIX_ID}/UserData`
		),
		clickRatingStep(page, 8)
	]);
	expect(written.postDataJSON()).toEqual({ Rating: 8 });

	await expect(page.getByTestId('details-rating')).toHaveAttribute('aria-busy', 'false');
	await page.waitForTimeout(500);
	expect(simklRequests).toEqual([]);
});

test('note au clavier : End, Home et Retour arrière changent le cran', async ({ page }) => {
	await page.goto('/web/#/details?id=' + MATRIX_ID);
	const hero = page.getByTestId('details-hero');
	const slider = hero.getByRole('slider', { name: 'Votre note' });
	const group = page.getByTestId('details-rating');

	await slider.focus();
	const ratingRequest = () =>
		page.waitForRequest(
			(request) =>
				request.method() === 'POST' &&
				new URL(request.url()).pathname === `/UserItems/${MATRIX_ID}/UserData`
		);

	const [toEnd] = await Promise.all([ratingRequest(), page.keyboard.press('End')]);
	expect(toEnd.postDataJSON()).toEqual({ Rating: 10 });
	await expect(slider).toHaveAttribute('aria-valuenow', '10');
	await expect(group).toHaveAttribute('aria-busy', 'false');

	const [toHome] = await Promise.all([ratingRequest(), page.keyboard.press('Home')]);
	expect(toHome.postDataJSON()).toEqual({ Rating: 1 });
	await expect(slider).toHaveAttribute('aria-valuenow', '1');
	await expect(group).toHaveAttribute('aria-busy', 'false');

	const [cleared] = await Promise.all([ratingRequest(), page.keyboard.press('Backspace')]);
	expect(cleared.postDataJSON()).toEqual({ Rating: 0 });
	await expect(hero.locator('.rating-value')).toHaveText('0/10');
});

test.describe('captures visuelles', () => {
	test('carte avec favori actif et note — 1440x900', async ({ page }) => {
		mkdirSync(SCREENSHOTS, { recursive: true });
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/details?id=' + MATRIX_ID);
		await expect(page.getByTestId('details-page')).toBeVisible();

		await page.route('**/UserItems/*/UserData', (route) =>
			route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({ Rating: 8, Likes: true })
			})
		);
		const hero = page.getByTestId('details-hero');
		await hero.getByRole('button', { name: 'Ajouter aux favoris' }).click();
		await expect(hero.getByRole('button', { name: 'Retirer des favoris' })).toBeVisible();

		await clickRatingStep(page, 8);
		await expect(hero.getByRole('slider', { name: 'Votre note' })).toHaveAttribute(
			'aria-valuenow',
			'8'
		);

		await page.screenshot({ path: `${SCREENSHOTS}/favori-note-1440x900.png` });
	});

	test('carte avec favori actif — 390x844', async ({ page }) => {
		mkdirSync(SCREENSHOTS, { recursive: true });
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto('/web/#/home');
		const card = matrixCard(page);
		await expect(card).toBeVisible();

		await card.hover();
		const favorite = card.locator('xpath=..').getByTestId('card-favorite');
		await favorite.click();
		await expect(favorite).toHaveAttribute('aria-pressed', 'true');

		await page.screenshot({ path: `${SCREENSHOTS}/favori-actif-390x844.png` });
	});

	test('échec simulé avec retour arrière — 1440x900', async ({ page }) => {
		mkdirSync(SCREENSHOTS, { recursive: true });
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.route((url) => /^\/UserFavoriteItems\/[^/]+$/.test(url.pathname), (route) =>
			route.fulfill({
				status: 500,
				contentType: 'application/json',
				body: JSON.stringify({ message: 'boom' })
			})
		);

		await page.goto('/web/#/home');
		const card = matrixCard(page);
		await expect(card).toBeVisible();
		await card.hover();
		await card.locator('xpath=..').getByTestId('card-favorite').click();
		await expect(page.getByTestId('user-action-error')).toBeVisible();

		await page.screenshot({ path: `${SCREENSHOTS}/echec-1440x900.png` });
	});
});

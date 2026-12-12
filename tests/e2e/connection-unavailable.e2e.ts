import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type Route } from '@playwright/test';

import { publicSystemInfoResponse, userResponse } from '../fixtures/api';
import { mockHomeRoutes } from './session';

const SERVER_ID = publicSystemInfoResponse.Id;
const USER_ID = userResponse.Id;
const TOKEN = 'e2e-serveur-indisponible';

async function seedSession(page: Page): Promise<void> {
	await page.addInitScript(
		(credentials) => {
			localStorage.setItem('jellyfin_credentials', credentials as string);
		},
		JSON.stringify({
			Servers: [
				{
					Id: SERVER_ID,
					Name: 'guinness',
					ManualAddress: 'http://127.0.0.1:4173',
					LastConnectionMode: 2,
					DateLastAccessed: 1,
					AccessToken: TOKEN,
					UserId: USER_ID
				}
			]
		})
	);
}

async function mockConfigAndInfo(page: Page): Promise<void> {
	await page.route('**/config.json', (route: Route) =>
		route.fulfill({ status: 200, contentType: 'application/json', body: '{"servers":[]}' })
	);
	await page.route('**/System/Info/Public', (route: Route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(publicSystemInfoResponse)
		})
	);
	await page.route('**/Branding/Configuration', (route: Route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({ LoginDisclaimer: '', CustomCss: '', SplashscreenEnabled: false })
		})
	);
}

test('serveur momentanément indisponible : écran applicatif, chrome conservé, reprise automatique', async ({
	page
}) => {
	await seedSession(page);
	await mockConfigAndInfo(page);
	await mockHomeRoutes(page);

	let failing = true;
	await page.route('**/Users/Me', (route: Route) =>
		failing
			? route.abort('failed')
			: route.fulfill({
					status: 200,
					contentType: 'application/json',
					body: JSON.stringify(userResponse)
				})
	);

	await page.goto('/web/#/home');

	await expect(
		page.getByRole('heading', { level: 1, name: /serveur indisponible/i })
	).toBeVisible();
	await expect(page.getByRole('button', { name: /^réessayer$/i })).toBeVisible();
	await expect(page.getByRole('link', { name: /choisir un autre serveur/i })).toHaveAttribute(
		'href',
		'#/selectserver'
	);
	// Le chrome du shell est conservé, et la zone de contenu reste unique.
	await expect(page.getByRole('banner')).toBeVisible();
	await expect(page.getByRole('main')).toHaveCount(1);
	await expect(page.getByText(/no available server/i)).toHaveCount(0);

	const report = await new AxeBuilder({ page })
		.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
		.analyze();
	const blocking = report.violations.filter(
		(violation) => violation.impact === 'critical' || violation.impact === 'serious'
	);
	expect(
		blocking.map((violation) => `${violation.id} ${violation.help}`),
		'violations axe critiques ou sérieuses'
	).toEqual([]);

	failing = false;

	// La reprise automatique (backoff initial 2 s) ramène l'écran sans rechargement.
	await expect(page.getByTestId('home-page')).toBeVisible({ timeout: 15_000 });
	await expect(page).toHaveURL(/#\/home$/);
});

test('« Choisir un autre serveur » ouvre la sélection sans perdre la session', async ({ page }) => {
	await seedSession(page);
	await mockConfigAndInfo(page);

	await page.route('**/Users/Me', (route: Route) => route.abort('failed'));

	await page.goto('/web/#/home');
	await expect(
		page.getByRole('heading', { level: 1, name: /serveur indisponible/i })
	).toBeVisible();

	await page.getByRole('link', { name: /choisir un autre serveur/i }).click();

	await expect(page).toHaveURL(/#\/selectserver$/);
	await expect(
		page.getByRole('heading', { level: 1, name: /sélectionnez un serveur/i })
	).toBeVisible();
});

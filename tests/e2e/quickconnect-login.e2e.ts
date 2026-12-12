import { expect, test, type Page, type Route } from '@playwright/test';

import { publicSystemInfoResponse, userResponse } from '../fixtures/api';
import { mockHomeRoutes } from './session';

const SERVER_ID = publicSystemInfoResponse.Id;
const TOKEN = 'e2e-connexion-rapide';
const CODE = '482913';
const SECRET = 'e2e-secret-connexion-rapide';

async function seedServer(page: Page): Promise<void> {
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
					DateLastAccessed: 1
				}
			]
		})
	);
}

async function mockQuickConnect(page: Page): Promise<void> {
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
	await page.route('**/QuickConnect/Initiate', (route: Route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({ Code: CODE, Secret: SECRET, Authenticated: false })
		})
	);
	// Polling simulé : la demande est approuvée dès la première interrogation.
	await page.route('**/QuickConnect/Connect**', (route: Route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({ Code: CODE, Secret: SECRET, Authenticated: true })
		})
	);
	await page.route('**/Users/AuthenticateWithQuickConnect', (route: Route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({ User: userResponse, AccessToken: TOKEN, ServerId: SERVER_ID })
		})
	);
	await mockHomeRoutes(page);
}

test.beforeEach(async ({ page }) => {
	await seedServer(page);
	await mockQuickConnect(page);
});

test('connexion rapide : le bouton affiche le code, l’approbation ouvre la session', async ({
	page
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/web/#/login');

	const start = page.getByRole('button', { name: /^connexion rapide$/i });
	await expect(start).toBeVisible();
	await start.click();

	await expect(page.getByTestId('quick-connect-code')).toHaveText(/^\d{6}$/);
	await expect(page.getByTestId('quick-connect-code')).toHaveText(CODE);
	await expect(page.getByRole('status')).toContainText(/en attente d’autorisation/i);

	await expect(page).toHaveURL(/#\/home$/, { timeout: 15_000 });
	await expect(page.getByTestId('home-page')).toBeVisible();
});

test('TV / grand écran : la connexion rapide est proposée d’emblée, sans clic', async ({ page }) => {
	await page.setViewportSize({ width: 1920, height: 1080 });
	await page.goto('/web/#/login');

	// Le code apparaît sans interaction : priorité au parcours sans mot de passe.
	await expect(page.getByTestId('quick-connect-code')).toHaveText(CODE);
	await expect(page).toHaveURL(/#\/home$/, { timeout: 15_000 });
});

test('annulation : le polling s’arrête et le formulaire reste utilisable', async ({ page }) => {
	await page.route('**/QuickConnect/Connect**', (route: Route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({ Code: CODE, Secret: SECRET, Authenticated: false })
		})
	);

	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/web/#/login');

	await page.getByRole('button', { name: /^connexion rapide$/i }).click();
	await expect(page.getByTestId('quick-connect-code')).toBeVisible();

	await page.getByRole('button', { name: /annuler la connexion rapide/i }).click();

	await expect(page.getByRole('button', { name: /^connexion rapide$/i })).toBeVisible();
	await expect(page.getByLabel(/^mot de passe$/i)).toBeVisible();
});

import { expect, test, type Page, type Route } from '@playwright/test';

import { publicSystemInfoResponse, userResponse } from '../fixtures/api';
import { mockHomeRoutes } from './session';

const SERVER_NAME = 'maison-e2e';
const TOKEN = 'e2e-premiere-visite';
const PASSWORD = 'mot-de-passe-e2e';

const SERVER = { ...publicSystemInfoResponse, ServerName: SERVER_NAME };

/**
 * Première visite : `jellyfin_credentials` ne contient aucun serveur. Le client
 * est servi par le serveur (`/web`), donc son origine est un candidat valide et
 * l'utilisateur n'a aucune URL à saisir.
 */
async function clearCredentials(page: Page): Promise<void> {
	await page.addInitScript(() => {
		localStorage.removeItem('jellyfin_credentials');
	});
}

async function mockFirstVisit(page: Page): Promise<void> {
	await page.route('**/config.json', (route: Route) =>
		route.fulfill({ status: 200, contentType: 'application/json', body: '{"servers":[]}' })
	);
	await page.route('**/System/Info/Public', (route: Route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(SERVER)
		})
	);
	await page.route('**/Branding/Configuration', (route: Route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({ LoginDisclaimer: '', CustomCss: '', SplashscreenEnabled: false })
		})
	);
	await page.route('**/Users/AuthenticateByName', (route: Route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({ User: userResponse, AccessToken: TOKEN, ServerId: SERVER.Id })
		})
	);
	await mockHomeRoutes(page);
}

test.beforeEach(async ({ page }) => {
	await clearCredentials(page);
	await mockFirstVisit(page);
});

test('première visite : le serveur qui sert /web est découvert, le login mène à l’accueil', async ({
	page
}) => {
	await page.goto('/web/#/login');

	// Le formulaire est là, mais plus l'invite « aucun serveur configuré ».
	await expect(
		page.getByRole('heading', { level: 1, name: /merci de vous identifier/i })
	).toBeVisible();
	await expect(page.getByText(/aucun serveur n’est configuré/i)).toHaveCount(0);
	await expect(page.getByText(SERVER_NAME)).toBeVisible();

	await page.getByLabel(/^utilisateur$/i).fill('thomas');
	await page.getByLabel(/^mot de passe$/i).fill(PASSWORD);
	await page.getByRole('button', { name: /^se connecter$/i }).click();

	await expect(page).toHaveURL(/#\/home$/);
	await expect(page.getByTestId('home-page')).toBeVisible();
});

test('première visite : #/addserver est prérempli avec l’origine qui sert /web', async ({ page }) => {
	await page.goto('/web/#/addserver');
	const origin = await page.evaluate(() => window.location.origin);

	const host = page.getByLabel(/^nom d.hôte$/i);
	await expect(host).toBeVisible();
	await expect(host).toHaveValue(origin);
});

test('première visite : #/selectserver liste le serveur qui sert /web', async ({ page }) => {
	await page.goto('/web/#/selectserver');

	await expect(page.getByTestId('server-card').first()).toContainText(SERVER_NAME);
	await expect(page.getByText(/aucun serveur n’a été trouvé/i)).toHaveCount(0);
});

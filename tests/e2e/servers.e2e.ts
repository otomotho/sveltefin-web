import { expect, test, type Page, type Route } from '@playwright/test';
import { mkdirSync } from 'node:fs';

import { publicSystemInfoResponse } from '../fixtures/api';
import { createHtmlValidator, messagesOf } from '../helpers/html';

const SCREENSHOTS = 'tests/e2e/visual/servers';
const SERVER_ID = publicSystemInfoResponse.Id;

function watchConsole(page: Page): { consoleErrors: string[]; pageErrors: string[] } {
	const consoleErrors: string[] = [];
	const pageErrors: string[] = [];

	page.on('console', (message) => {
		if (message.type() === 'error') consoleErrors.push(message.text());
	});
	page.on('pageerror', (error) => pageErrors.push(error.message));

	return { consoleErrors, pageErrors };
}

/** `config.json` est optionnel : on le sert vide pour éviter un 404 dans la console. */
async function mockConfig(page: Page): Promise<void> {
	await page.route('**/config.json', (route: Route) =>
		route.fulfill({ status: 200, contentType: 'application/json', body: '{"servers":[]}' })
	);
}

async function mockPublicInfo(
	page: Page,
	response: Record<string, unknown> = publicSystemInfoResponse
): Promise<void> {
	await page.route('**/System/Info/Public', (route: Route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(response)
		})
	);

	// La connexion lit aussi l'image de marque : sans handler, le 404 réseau
	// apparaîtrait comme erreur console dans les tests de sélection de serveur.
	await page.route('**/Branding/Configuration', (route: Route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({ LoginDisclaimer: '', CustomCss: '', SplashscreenEnabled: false })
		})
	);
}

async function seedCredentials(page: Page, servers: unknown[]): Promise<void> {
	await page.addInitScript((serialized) => {
		localStorage.setItem('jellyfin_credentials', serialized as string);
	}, JSON.stringify({ Servers: servers }));
}

function knownServers(): unknown[] {
	return [
		{
			Id: SERVER_ID,
			Name: 'guinness',
			ManualAddress: 'http://127.0.0.1:4173',
			LastConnectionMode: 2,
			DateLastAccessed: 2
		},
		{
			Id: 'ancien-serveur',
			Name: 'dungarvan',
			ManualAddress: 'http://192.168.1.11:8096',
			LastConnectionMode: 0,
			LocalAddress: 'http://192.168.1.11:8096',
			DateLastAccessed: 1
		}
	];
}

async function htmlMessages(page: Page): Promise<string[]> {
	const report = await createHtmlValidator({ frameworkShell: true }).validateString(
		await page.content()
	);

	return messagesOf(report);
}

test.beforeEach(async ({ page }) => {
	await mockConfig(page);
});

test('ajout manuel : le serveur apparaît dans la liste puis est sélectionné', async ({ page }) => {
	const { consoleErrors, pageErrors } = watchConsole(page);
	await mockPublicInfo(page);

	await page.goto('/web/#/addserver');
	await expect(page.getByRole('heading', { level: 1, name: 'Connexion au serveur' })).toBeVisible();
	await expect(page.getByLabel(/^nom d.hôte$/i)).toBeFocused();

	await page.getByLabel(/^nom d.hôte$/i).fill('127.0.0.1:4173');
	await page.getByRole('button', { name: /^se connecter$/i }).click();

	await expect(page).toHaveURL(new RegExp(`#/login\\?serverid=${SERVER_ID}$`));

	// Le serveur mémorisé est visible dans la sélection, marqué courant.
	await page.goto('/web/#/selectserver');
	await expect(
		page.getByRole('heading', { level: 1, name: 'Sélectionnez un serveur' })
	).toBeVisible();
	const card = page.getByTestId('server-card').first();
	await expect(card).toContainText('guinness');
	await expect(card).toContainText('Serveur actuel');

	expect(await htmlMessages(page), '#/selectserver').toEqual([]);

	await page.getByRole('button', { name: 'Se connecter à guinness' }).click();
	await expect(page).toHaveURL(new RegExp(`#/login\\?serverid=${SERVER_ID}$`));

	expect(consoleErrors).toEqual([]);
	expect(pageErrors).toEqual([]);
});

test('ajout manuel : une URL invalide affiche un message dédié et garde le focus utile', async ({
	page
}) => {
	await page.goto('/web/#/addserver');
	await page.getByLabel(/^nom d.hôte$/i).fill('pas une url');
	await page.getByRole('button', { name: /^se connecter$/i }).click();

	const alert = page.getByRole('alert');
	await expect(alert).toContainText(/adresse valide/i);
	await expect(alert).toBeFocused();

	expect(await htmlMessages(page), '#/addserver (erreur)').toEqual([]);
});

test('sélection : suppression d’un serveur après confirmation', async ({ page }) => {
	await seedCredentials(page, knownServers());
	await page.goto('/web/#/selectserver');

	await expect(page.getByText('dungarvan')).toBeVisible();
	await page.getByRole('button', { name: 'Supprimer dungarvan' }).click();
	await page.getByRole('button', { name: 'Confirmer la suppression' }).click();

	await expect(page.getByText('dungarvan')).toHaveCount(0);
	await expect(page.getByText('guinness')).toBeVisible();

	const stored = await page.evaluate(() =>
		JSON.parse(localStorage.getItem('jellyfin_credentials') ?? '{}')
	);
	expect(stored.Servers.map((entry: { Name: string }) => entry.Name)).toEqual(['guinness']);
});

test.describe('porte visuelle', () => {
	mkdirSync(SCREENSHOTS, { recursive: true });

	const viewports = [
		{ name: '390x844', width: 390, height: 844 },
		{ name: '1440x900', width: 1440, height: 900 }
	];

	for (const viewport of viewports) {
		test(`selectserver avec serveurs ${viewport.name}`, async ({ page }) => {
			await seedCredentials(page, knownServers());
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.goto('/web/#/selectserver');
			await expect(page.getByText('Serveur actuel')).toBeVisible();
			await page.waitForLoadState('networkidle');
			await page.screenshot({
				path: `${SCREENSHOTS}/selectserver-serveurs-${viewport.name}.png`,
				animations: 'disabled'
			});
		});

		test(`selectserver vide ${viewport.name}`, async ({ page }) => {
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.goto('/web/#/selectserver');
			await expect(page.getByRole('link', { name: 'Ajouter un serveur' })).toBeVisible();
			await page.waitForLoadState('networkidle');
			await page.screenshot({
				path: `${SCREENSHOTS}/selectserver-vide-${viewport.name}.png`,
				animations: 'disabled'
			});
		});

		test(`addserver initial ${viewport.name}`, async ({ page }) => {
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.goto('/web/#/addserver');
			await expect(page.getByLabel(/^nom d.hôte$/i)).toBeFocused();
			await page.screenshot({
				path: `${SCREENSHOTS}/addserver-initial-${viewport.name}.png`,
				animations: 'disabled'
			});
		});

		test(`addserver erreur ${viewport.name}`, async ({ page }) => {
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.goto('/web/#/addserver');
			await page.getByLabel(/^nom d.hôte$/i).fill('pas une url');
			await page.getByRole('button', { name: /^se connecter$/i }).click();
			await expect(page.getByRole('alert')).toContainText(/adresse valide/i);
			await page.screenshot({
				path: `${SCREENSHOTS}/addserver-erreur-${viewport.name}.png`,
				animations: 'disabled'
			});
		});
	}
});

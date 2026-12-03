import { expect, test, type Page, type Route } from '@playwright/test';
import { mkdirSync } from 'node:fs';

import { userResponse } from '../fixtures/api';
import { createHtmlValidator, messagesOf } from '../helpers/html';
import { mockHomeRoutes } from './session';

const SCREENSHOTS = 'qa/visual/quickconnect';
const SERVER_ID = '9c8f0e0a1b2c4d3e8f7a6b5c4d3e2f10';
const CODE = '482913';
const SECRET = 'e2e-quick-connect-secret';
const TOKEN = 'e2e-quick-connect-token';

async function seedCredentials(page: Page): Promise<void> {
	await page.addInitScript(
		(serialized) => localStorage.setItem('jellyfin_credentials', serialized),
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

interface QuickConnectOptions {
	/** Nombre de polls avant que la demande soit approuvée ; `null` = jamais. */
	approveAfter?: number | null;
	/** Statut renvoyé par le polling à partir du premier appel. */
	connectStatus?: number;
	/** Statut renvoyé par l'initiation. */
	initiateStatus?: number;
	code?: string;
}

function mockQuickConnect(page: Page, options: QuickConnectOptions = {}) {
	const state = { polls: 0, exchanges: 0 };

	page.route('**/QuickConnect/Initiate', (route: Route) => {
		const status = options.initiateStatus ?? 200;
		return route.fulfill({
			status,
			contentType: 'application/json',
			body:
				status === 200
					? JSON.stringify({
							Secret: SECRET,
							Code: options.code ?? CODE,
							Authenticated: false
						})
					: JSON.stringify({ message: 'Quick connect is disabled' })
		});
	});

	page.route('**/QuickConnect/Connect**', (route: Route) => {
		state.polls += 1;

		if (options.connectStatus && options.connectStatus !== 200) {
			return route.fulfill({
				status: options.connectStatus,
				contentType: 'application/json',
				body: JSON.stringify({ message: 'Unknown secret' })
			});
		}

		const approved =
			options.approveAfter !== undefined &&
			options.approveAfter !== null &&
			state.polls >= options.approveAfter;

		return route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({
				Secret: SECRET,
				Code: options.code ?? CODE,
				Authenticated: approved
			})
		});
	});

	page.route('**/Users/AuthenticateWithQuickConnect', (route: Route) => {
		state.exchanges += 1;
		return route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({ User: userResponse, AccessToken: TOKEN, ServerId: SERVER_ID })
		});
	});

	page.route(/\/Users\/Me$/, (route: Route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(userResponse)
		})
	);

	return state;
}

async function openQuickConnect(page: Page, hash = '#/quickconnect'): Promise<void> {
	await page.goto(`/web/${hash}`);
	await expect(page.getByRole('heading', { level: 1, name: /connexion rapide/i })).toBeVisible();
	await expect(page.getByTestId('quickconnect-code')).toContainText(/482 913/);
}

test('approbation simulée : le code s’affiche, la session s’ouvre et #/home arrive', async ({
	page
}) => {
	await seedCredentials(page);
	const state = mockQuickConnect(page, { approveAfter: 1 });
	await mockHomeRoutes(page);

	await openQuickConnect(page);

	// Le code est annoncé chiffre par chiffre aux lecteurs d'écran.
	await expect(page.getByTestId('quickconnect-announcement')).toContainText(
		/saisir le code 4 8 2 9 1 3/i
	);

	await expect(page).toHaveURL(/#\/home$/, { timeout: 15_000 });
	await expect(page.getByTestId('home-page')).toBeVisible();
	expect(state.polls).toBe(1);
	expect(state.exchanges).toBe(1);

	const stored = await page.evaluate(() => localStorage.getItem('jellyfin_credentials') ?? '');
	expect(stored).toContain(TOKEN);
});

test('code expiré : alerte annoncée, polling arrêté après le 404', async ({ page }) => {
	await seedCredentials(page);
	const state = mockQuickConnect(page, { connectStatus: 404 });

	await openQuickConnect(page);

	const alert = page.getByRole('alert');
	await expect(alert).toContainText(/code expiré/i, { timeout: 15_000 });

	// Laisse passer plus d'un intervalle de polling : aucune requête supplémentaire.
	await page.waitForTimeout(6_000);
	expect(state.polls).toBe(1);
	await expect(page).toHaveURL(/#\/quickconnect$/);
});

test('connexion rapide désactivée : message distinct à l’initiation', async ({ page }) => {
	await seedCredentials(page);
	mockQuickConnect(page, { initiateStatus: 401 });

	await page.goto('/web/#/quickconnect');

	const alert = page.getByRole('alert');
	await expect(alert).toContainText(/connexion rapide indisponible/i);
	await expect(alert).toContainText(/n'est pas activée sur ce serveur/i);
});

test('focus clavier : le bouton de copie est le premier arrêt et reste visible', async ({
	page
}) => {
	await seedCredentials(page);
	mockQuickConnect(page);
	await openQuickConnect(page);

	await page.keyboard.press('Tab');
	await expect(page.getByRole('button', { name: /copier le code/i })).toBeFocused();
});

test('le DOM rendu du quick connect passe html-validate sans erreur', async ({ page }) => {
	await seedCredentials(page);
	mockQuickConnect(page);

	for (const viewport of [
		{ width: 390, height: 844 },
		{ width: 1440, height: 900 }
	]) {
		await page.setViewportSize(viewport);
		await openQuickConnect(page);

		const report = await createHtmlValidator({ frameworkShell: true }).validateString(
			await page.content()
		);

		expect(messagesOf(report), `${viewport.width}px`).toEqual([]);
		expect(report.valid).toBe(true);
	}
});

test.describe('captures de la porte visuelle', () => {
	mkdirSync(SCREENSHOTS, { recursive: true });

	const viewports = [
		{ name: '390x844', width: 390, height: 844 },
		{ name: '1440x900', width: 1440, height: 900 }
	];

	for (const viewport of viewports) {
		test(`attente-${viewport.name}`, async ({ page }) => {
			await page.setViewportSize(viewport);
			await seedCredentials(page);
			mockQuickConnect(page);
			await openQuickConnect(page);

			await expect(page.getByText(/en attente de l’approbation/i)).toBeVisible();
			await page.screenshot({ path: `${SCREENSHOTS}/attente-${viewport.name}.png` });
		});

		test(`erreur-${viewport.name}`, async ({ page }) => {
			await page.setViewportSize(viewport);
			await seedCredentials(page);
			mockQuickConnect(page, { connectStatus: 404 });
			await openQuickConnect(page);

			await expect(page.getByRole('alert')).toContainText(/code expiré/i, { timeout: 15_000 });
			await page.screenshot({ path: `${SCREENSHOTS}/erreur-${viewport.name}.png` });
		});
	}

	test('focus-copier-1440x900', async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await seedCredentials(page);
		mockQuickConnect(page);
		await openQuickConnect(page);

		await page.keyboard.press('Tab');
		await expect(page.getByRole('button', { name: /copier le code/i })).toBeFocused();
		await page.screenshot({ path: `${SCREENSHOTS}/focus-copier-1440x900.png` });
	});
});

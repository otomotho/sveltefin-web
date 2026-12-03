import { expect, test, type Page, type Route } from '@playwright/test';
import { mkdirSync } from 'node:fs';

import { userResponse } from '../fixtures/api';
import { createHtmlValidator, messagesOf } from '../helpers/html';
import { signInWithFixture } from './session';

const SCREENSHOTS = 'qa/visual/quickconnect';
const CODE = '482913';
const OTHER_USER_ID = '7a6b5c4d3e2f10908172a3b4c5d6e7f8';

const OTHER_USER = { ...userResponse, Id: OTHER_USER_ID, Name: 'invité' };
const DISABLED_USER = {
	...userResponse,
	Id: '5e4d3c2b1a09182736455463728190a1',
	Name: 'désactivé',
	Policy: { ...userResponse.Policy, IsDisabled: true }
};

interface AuthorizeOptions {
	readonly status?: number;
}

function mockUsers(page: Page): void {
	page.route(/\/Users$/, (route: Route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify([userResponse, OTHER_USER, DISABLED_USER])
		})
	);
}

function mockAuthorize(page: Page, options: AuthorizeOptions = {}) {
	const calls: Array<{ code: string | null; userId: string | null }> = [];

	page.route('**/QuickConnect/Authorize**', (route: Route) => {
		const url = new URL(route.request().url());
		calls.push({ code: url.searchParams.get('code'), userId: url.searchParams.get('userId') });

		const status = options.status ?? 200;
		return route.fulfill({
			status,
			contentType: 'application/json',
			body: status === 200 ? 'true' : JSON.stringify({ message: 'refusé' })
		});
	});

	return calls;
}

async function openAuthorizer(page: Page): Promise<void> {
	await page.goto('/web/#/quickconnect');
	await expect(page.getByRole('heading', { level: 1, name: /connexion rapide/i })).toBeVisible();
	await expect(page.getByLabel(/code de connexion rapide/i)).toBeVisible();
}

test('autorisation : le code saisi est envoyé, le succès mène à l’accueil', async ({ page }) => {
	await signInWithFixture(page);
	mockUsers(page);
	const calls = mockAuthorize(page);
	await openAuthorizer(page);

	// Le code est recopié depuis la TV : espaces compris.
	await page.getByLabel(/code de connexion rapide/i).fill('482 913');
	await page.getByLabel(/^utilisateur$/i).selectOption(OTHER_USER_ID);
	await page.getByRole('button', { name: /^autoriser$/i }).click();

	await expect(page.getByRole('status')).toContainText(/authentifié votre appareil/i);
	expect(calls).toEqual([{ code: CODE, userId: OTHER_USER_ID }]);

	await page.getByRole('link', { name: /retour à l.accueil/i }).click();
	await expect(page).toHaveURL(/#\/home$/);
	await expect(page.getByTestId('home-page')).toBeVisible();
});

test('code inconnu : alerte dédiée, aucun départ de l’écran', async ({ page }) => {
	await signInWithFixture(page);
	mockUsers(page);
	mockAuthorize(page, { status: 404 });
	await openAuthorizer(page);

	await page.getByLabel(/code de connexion rapide/i).fill(CODE);
	await page.getByRole('button', { name: /^autoriser$/i }).click();

	await expect(page.getByRole('alert')).toContainText(/code de connexion rapide inconnu/i);
	await expect(page).toHaveURL(/#\/quickconnect$/);
});

test('code incomplet : refus local, aucune requête d’autorisation', async ({ page }) => {
	await signInWithFixture(page);
	mockUsers(page);
	const calls = mockAuthorize(page);
	await openAuthorizer(page);

	await page.getByLabel(/code de connexion rapide/i).fill('12');
	await page.getByRole('button', { name: /^autoriser$/i }).click();

	await expect(page.getByRole('alert')).toContainText(/code de connexion rapide invalide/i);
	expect(calls).toEqual([]);
});

test('route protégée : sans session, l’autorisation exige une connexion', async ({ page }) => {
	await page.goto('/web/#/quickconnect');

	await expect(page.getByRole('heading', { level: 1, name: /connexion requise/i })).toBeVisible();
});

test('focus initial : la saisie du code est le premier point d’entrée', async ({ page }) => {
	await signInWithFixture(page);
	mockUsers(page);
	mockAuthorize(page);
	await openAuthorizer(page);

	await expect(page.getByLabel(/code de connexion rapide/i)).toBeFocused();
});

test('le DOM rendu de l’autorisation passe html-validate sans erreur', async ({ page }) => {
	await signInWithFixture(page);
	mockUsers(page);
	mockAuthorize(page);

	for (const viewport of [
		{ width: 390, height: 844 },
		{ width: 1440, height: 900 }
	]) {
		await page.setViewportSize(viewport);
		await openAuthorizer(page);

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
		test(`saisie-${viewport.name}`, async ({ page }) => {
			await page.setViewportSize(viewport);
			await signInWithFixture(page);
			mockUsers(page);
			mockAuthorize(page);
			await openAuthorizer(page);

			await page.screenshot({ path: `${SCREENSHOTS}/saisie-${viewport.name}.png` });
		});

		test(`erreur-${viewport.name}`, async ({ page }) => {
			await page.setViewportSize(viewport);
			await signInWithFixture(page);
			mockUsers(page);
			mockAuthorize(page, { status: 404 });
			await openAuthorizer(page);

			await page.getByLabel(/code de connexion rapide/i).fill(CODE);
			await page.getByRole('button', { name: /^autoriser$/i }).click();
			await expect(page.getByRole('alert')).toContainText(/inconnu/i);

			// Le clic a laissé le curseur sur le bouton : on le déplace pour ne pas
			// capturer un état hover en pleine transition.
			await page.mouse.move(0, 0);
			await page.waitForTimeout(250);
			await page.screenshot({ path: `${SCREENSHOTS}/erreur-${viewport.name}.png` });
		});
	}

	test('succes-1440x900', async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await signInWithFixture(page);
		mockUsers(page);
		mockAuthorize(page);
		await openAuthorizer(page);

		await page.getByLabel(/code de connexion rapide/i).fill('482 913');
		await page.getByRole('button', { name: /^autoriser$/i }).click();
		await expect(page.getByRole('status')).toContainText(/authentifié votre appareil/i);

		await page.screenshot({ path: `${SCREENSHOTS}/succes-1440x900.png` });
	});

	test('focus-bouton-1440x900', async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await signInWithFixture(page);
		mockUsers(page);
		mockAuthorize(page);
		await openAuthorizer(page);

		// Ordre du DOM pour un administrateur : utilisateur → code → bouton.
		await page.getByLabel(/code de connexion rapide/i).focus();
		await page.keyboard.press('Tab');
		await expect(page.getByRole('button', { name: /^autoriser$/i })).toBeFocused();

		await page.screenshot({ path: `${SCREENSHOTS}/focus-bouton-1440x900.png` });
	});
});

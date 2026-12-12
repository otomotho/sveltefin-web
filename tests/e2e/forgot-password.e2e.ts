import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type Route } from '@playwright/test';

import { createHtmlValidator, messagesOf } from '../helpers/html';

const SERVER_ID = '9c8f0e0a1b2c4d3e8f7a6b5c4d3e2f10';
const ORIGIN = process.env.E2E_ORIGIN ?? 'http://127.0.0.1:4173';

function credentials(): string {
	return JSON.stringify({
		Servers: [
			{
				Id: SERVER_ID,
				Name: 'guinness',
				ManualAddress: ORIGIN,
				LastConnectionMode: 2,
				DateLastAccessed: 1
			}
		]
	});
}

async function seedServer(page: Page): Promise<void> {
	await page.addInitScript((serialized) => {
		localStorage.setItem('jellyfin_credentials', serialized);
	}, credentials());
}

async function mockForgotPassword(page: Page, body: unknown): Promise<void> {
	await page.route(
		(url) => url.pathname === '/Users/ForgotPassword',
		(route: Route) =>
			route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify(body)
			})
	);
}

async function mockPin(page: Page, body: unknown): Promise<void> {
	await page.route(
		(url) => url.pathname === '/Users/ForgotPassword/Pin',
		(route: Route) =>
			route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify(body)
			})
	);
}

test.beforeEach(async ({ page }) => {
	await seedServer(page);
});

test('mot de passe oublié : le PIN mène à l’écran de réinitialisation', async ({ page }) => {
	const consoleErrors: string[] = [];
	page.on('console', (message) => {
		if (message.type() === 'error') consoleErrors.push(message.text());
	});

	let requestBody: unknown = null;
	await page.route(
		(url) => url.pathname === '/Users/ForgotPassword',
		async (route) => {
			requestBody = route.request().postDataJSON();
			await route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({ Action: 'PinCode', PinFile: 'pin-4821.txt' })
			});
		}
	);

	await page.goto('/web/#/forgotpassword');
	await expect(
		page.getByRole('heading', { level: 1, name: 'Mot de passe oublié' })
	).toBeVisible();

	await page.getByLabel(/utilisateur/i).fill('Camille');
	await page.getByRole('button', { name: 'Soumettre' }).click();

	const success = page.getByTestId('forgot-password-success');
	await expect(success).toBeVisible();
	await expect(success).toHaveAttribute('data-outcome', 'pin-file');
	await expect(success).toContainText('pin-4821.txt');
	expect(requestBody).toEqual({ EnteredUsername: 'Camille' });

	await page.getByRole('button', { name: 'OK' }).click();
	await expect(page).toHaveURL(/#\/forgotpasswordpin$/);
	await expect(
		page.getByRole('heading', { level: 1, name: 'Réinitialisation du mot de passe' })
	).toBeVisible();

	const report = await createHtmlValidator({ frameworkShell: true }).validateString(
		await page.content()
	);
	expect(messagesOf(report)).toEqual([]);
	expect(consoleErrors).toEqual([]);
});

test('contacter l’administrateur : message puis retour à la connexion', async ({ page }) => {
	await mockForgotPassword(page, { Action: 'ContactAdmin' });

	await page.goto('/web/#/forgotpassword');
	await page.getByLabel(/utilisateur/i).fill('Camille');
	await page.getByRole('button', { name: 'Soumettre' }).click();

	const success = page.getByTestId('forgot-password-success');
	await expect(success).toHaveAttribute('data-outcome', 'contact-admin');
	await expect(success).toContainText(/administrateur système/i);

	await page.getByRole('button', { name: 'OK' }).click();
	await expect(page).toHaveURL(/#\/login$/);
});

test('code PIN : réinitialise les comptes puis revient à la connexion', async ({ page }) => {
	let pinBody: unknown = null;
	await page.route(
		(url) => url.pathname === '/Users/ForgotPassword/Pin',
		async (route) => {
			pinBody = route.request().postDataJSON();
			await route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({ Success: true, UsersReset: ['Camille', 'Alex'] })
			});
		}
	);

	await page.goto('/web/#/forgotpasswordpin');
	await expect(
		page.getByRole('heading', { level: 1, name: 'Réinitialisation du mot de passe' })
	).toBeVisible();

	await page.getByLabel(/code pin/i).fill('4821');
	await page.getByRole('button', { name: 'Soumettre' }).click();

	const success = page.getByTestId('forgot-password-pin-success');
	await expect(success).toBeVisible();
	await expect(success).toContainText('Camille');
	await expect(success).toContainText('Alex');
	expect(pinBody).toEqual({ Pin: '4821' });

	await page.getByRole('button', { name: 'OK' }).click();
	await expect(page).toHaveURL(/#\/login$/);
});

test('code PIN invalide : message d’erreur et formulaire conservé', async ({ page }) => {
	await mockPin(page, { Success: false });

	await page.goto('/web/#/forgotpasswordpin');
	await page.getByLabel(/code pin/i).fill('0000');
	await page.getByRole('button', { name: 'Soumettre' }).click();

	await expect(page.getByTestId('forgot-password-pin-error')).toContainText(
		/invalide ou a expiré/i
	);
	await expect(page.getByLabel(/code pin/i)).toBeVisible();
});

for (const screen of [
	{ path: '#/forgotpassword', ready: 'forgot-password-page' },
	{ path: '#/forgotpasswordpin', ready: 'forgot-password-pin-page' }
]) {
	test(`axe — ${screen.path} sans violation critique`, async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto(`/web/${screen.path}`);
		await expect(page.getByTestId(screen.ready)).toBeVisible();

		const violations = (
			await new AxeBuilder({ page })
				.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
				.analyze()
		).violations;

		const blocking = violations.filter(
			(violation) => violation.impact === 'critical' || violation.impact === 'serious'
		);
		expect(
			blocking.map(
				(violation) =>
					`${violation.id} [${violation.impact}] ${violation.help} → ${violation.nodes
						.slice(0, 4)
						.map((node) => node.target.join(' '))
						.join(' | ')}`
			)
		).toEqual([]);
	});
}

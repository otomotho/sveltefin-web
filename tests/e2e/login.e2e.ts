import { expect, test, type Page, type Route } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';

import { publicSystemInfoResponse, userResponse } from '../fixtures/api';
import { createHtmlValidator, messagesOf } from '../helpers/html';
import { mockHomeRoutes } from './session';

const require = createRequire(import.meta.url);
const AXE_PATH = require.resolve('axe-core/axe.min.js');
const SCREENSHOTS = 'qa/visual/login';
const SERVER_ID = '9c8f0e0a1b2c4d3e8f7a6b5c4d3e2f10';
const USER_ID = 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f';
const TOKEN = 'e2e-login-token';
const PASSWORD = 'mot-de-passe-e2e';

interface AxeViolation {
	id: string;
	impact: string | null;
	help: string;
	nodes: Array<{ target: string[] }>;
}

interface AxeReport {
	violations: AxeViolation[];
}

async function runAxe(page: Page): Promise<AxeReport> {
	await page.addScriptTag({ path: AXE_PATH });

	return page.evaluate(async () => {
		const axe = (
			window as unknown as {
				axe: {
					run: (context: Document, options: unknown) => Promise<{ violations: unknown[] }>;
				};
			}
		).axe;

		return (await axe.run(document, {
			runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] }
		})) as unknown as AxeReport;
	});
}

function credentials(options: { token?: string } = {}): string {
	return JSON.stringify({
		Servers: [
			{
				Id: SERVER_ID,
				Name: 'guinness',
				ManualAddress: 'http://127.0.0.1:4173',
				LastConnectionMode: 2,
				DateLastAccessed: 1,
				...(options.token ? { AccessToken: options.token, UserId: USER_ID } : {})
			}
		]
	});
}

async function seedCredentials(page: Page, options: { token?: string } = {}): Promise<void> {
	await page.addInitScript((serialized) => {
		localStorage.setItem('jellyfin_credentials', serialized);
	}, credentials(options));
}

function authenticationResult(): unknown {
	return { User: userResponse, AccessToken: TOKEN, ServerId: SERVER_ID };
}

async function mockJellyfin(
	page: Page,
	options: { loginStatus?: number; meStatus?: number } = {}
): Promise<void> {
	await page.route('**/System/Info/Public', (route: Route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(publicSystemInfoResponse)
		})
	);

	await page.route('**/Users/AuthenticateByName', (route: Route) => {
		const status = options.loginStatus ?? 200;

		return route.fulfill({
			status,
			contentType: 'application/json',
			body:
				status === 200
					? JSON.stringify(authenticationResult())
					: JSON.stringify({ message: 'Invalid username or password.' })
		});
	});

	await page.route('**/Users/Me', (route: Route) =>
		route.fulfill({
			status: options.meStatus ?? 200,
			contentType: 'application/json',
			body: JSON.stringify(userResponse)
		})
	);

	await page.route('**/Branding/Configuration', (route: Route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({ LoginDisclaimer: '', CustomCss: '', SplashscreenEnabled: false })
		})
	);

	await mockHomeRoutes(page);
}

async function openLogin(page: Page, hash = '#/login'): Promise<void> {
	await page.goto(`/web/${hash}`);
	await expect(
		page.getByRole('heading', { level: 1, name: /merci de vous identifier/i })
	).toBeVisible();
}

async function fillAndSubmit(page: Page, password = PASSWORD): Promise<void> {
	await page.getByLabel(/^utilisateur$/i).fill('thomas');
	await page.getByLabel(/^mot de passe$/i).fill(password);
	await page.getByRole('button', { name: /^se connecter$/i }).click();
}

test('login réussi : la session de fixture ouvre #/home et ne persiste aucun mot de passe', async ({
	page
}) => {
	await seedCredentials(page);
	await mockJellyfin(page);
	await openLogin(page);

	await fillAndSubmit(page);

	await expect(page).toHaveURL(/#\/home$/);
	await expect(page.getByTestId('home-page')).toBeVisible();

	const stored = await page.evaluate(() => localStorage.getItem('jellyfin_credentials') ?? '');
	expect(stored).toContain(TOKEN);
	expect(stored).not.toContain(PASSWORD);
});

test('mauvais mot de passe : erreur distincte, annoncée et sans redirection', async ({ page }) => {
	await seedCredentials(page);
	await mockJellyfin(page, { loginStatus: 401 });
	await openLogin(page);

	await fillAndSubmit(page, 'faux');

	const alert = page.getByRole('alert');
	await expect(alert).toBeVisible();
	await expect(alert).toContainText(/nom d'utilisateur ou mot de passe incorrect/i);
	await expect(page).toHaveURL(/#\/login$/);
	await expect(page.getByLabel(/^mot de passe$/i)).toHaveValue('');
});

test('retour demandé : ?returnUrl= reprend la route après authentification', async ({ page }) => {
	await seedCredentials(page);
	await mockJellyfin(page);
	await openLogin(page, '#/login?returnUrl=%23%2Fmovies');

	await fillAndSubmit(page);

	await expect(page).toHaveURL(/#\/movies$/);
	await expect(page.getByTestId('media-grid-page')).toHaveAttribute('data-route-id', 'movies');
});

test('hash précédent : la garde conserve la route bloquée dans le lien de connexion', async ({
	page
}) => {
	await seedCredentials(page);
	await mockJellyfin(page);

	await page.goto('/web/#/movies');
	await expect(page.getByRole('heading', { level: 1, name: /connexion requise/i })).toBeVisible();

	const signIn = page.locator('.state-action');
	await expect(signIn).toHaveAttribute('href', /#\/login\?url=%23%2Fmovies$/);

	await signIn.click();
	await expect(
		page.getByRole('heading', { level: 1, name: /merci de vous identifier/i })
	).toBeVisible();

	await fillAndSubmit(page);
	await expect(page).toHaveURL(/#\/movies$/);
});

test('focus initial : le champ utilisateur est le premier point d’entrée', async ({ page }) => {
	await seedCredentials(page);
	await mockJellyfin(page);
	await openLogin(page);

	await expect(page.getByLabel(/^utilisateur$/i)).toBeFocused();
});

test('session déjà ouverte : #/login redirige vers #/home', async ({ page }) => {
	await seedCredentials(page, { token: TOKEN });
	await mockJellyfin(page);

	await page.goto('/web/#/login');

	await expect(page).toHaveURL(/#\/home$/);
	await expect(page.getByTestId('home-page')).toBeVisible();
});

test('le DOM rendu du login passe html-validate sans erreur', async ({ page }) => {
	await seedCredentials(page);
	await mockJellyfin(page);

	for (const viewport of [
		{ width: 390, height: 844 },
		{ width: 1440, height: 900 }
	]) {
		await page.setViewportSize(viewport);
		await openLogin(page);

		const report = await createHtmlValidator({ frameworkShell: true }).validateString(
			await page.content()
		);

		expect(messagesOf(report), `${viewport.width}px`).toEqual([]);
		expect(report.valid).toBe(true);
	}
});

test('le login ne contient aucune violation axe critique ou sérieuse', async ({ page }) => {
	await seedCredentials(page);
	await mockJellyfin(page);

	for (const viewport of [
		{ name: 'desktop', width: 1440, height: 900 },
		{ name: 'mobile', width: 390, height: 844 }
	]) {
		await page.setViewportSize(viewport);
		await openLogin(page);

		const report = await runAxe(page);
		const blocking = report.violations
			.filter((violation) => violation.impact === 'critical' || violation.impact === 'serious')
			.map((violation) => `${violation.id}: ${violation.help} (${violation.nodes.length})`);

		expect(blocking, `violations critiques ou sérieuses en ${viewport.name}`).toEqual([]);
	}
});

test('aucun débordement horizontal du login aux largeurs de référence', async ({ page }) => {
	await seedCredentials(page);
	await mockJellyfin(page);

	for (const width of [390, 768, 1024, 1440]) {
		await page.setViewportSize({ width, height: 900 });
		await openLogin(page);

		const overflow = await page.evaluate(
			() => document.documentElement.scrollWidth - document.documentElement.clientWidth
		);
		expect(overflow, `débordement à ${width}px`).toBe(0);
	}
});

test.describe('captures de la porte visuelle', () => {
	mkdirSync(SCREENSHOTS, { recursive: true });

	const viewports = [
		{ name: '390x844', width: 390, height: 844 },
		{ name: '1440x900', width: 1440, height: 900 }
	];

	for (const viewport of viewports) {
		test(`initial-${viewport.name}`, async ({ page }) => {
			await page.setViewportSize(viewport);
			await seedCredentials(page);
			await mockJellyfin(page);
			await openLogin(page);

			await page.screenshot({ path: `${SCREENSHOTS}/initial-${viewport.name}.png` });
		});

		test(`erreur-${viewport.name}`, async ({ page }) => {
			await page.setViewportSize(viewport);
			await seedCredentials(page);
			await mockJellyfin(page, { loginStatus: 401 });
			await openLogin(page);

			await fillAndSubmit(page, 'faux');
			await expect(page.getByRole('alert')).toBeVisible();

			await page.screenshot({ path: `${SCREENSHOTS}/erreur-${viewport.name}.png` });
		});

		test(`focus-utilisateur-${viewport.name}`, async ({ page }) => {
			await page.setViewportSize(viewport);
			await seedCredentials(page);
			await mockJellyfin(page);
			await openLogin(page);

			await page.getByLabel(/^utilisateur$/i).focus();
			await expect(page.getByLabel(/^utilisateur$/i)).toBeFocused();

			await page.screenshot({ path: `${SCREENSHOTS}/focus-utilisateur-${viewport.name}.png` });
		});
	}
});

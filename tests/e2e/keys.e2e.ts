import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

import { createHtmlValidator, messagesOf } from '../helpers/html';
import { signInWithFixture } from './session';

const SCREENSHOTS = join('qa', 'visual', 'keys');

const EXISTING_SECRET = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
const CREATED_SECRET = '0123456789abcdef0123456789abcdef';

interface KeyRow {
	Id: number;
	AccessToken: string;
	AppName: string;
	DateCreated: string;
}

interface KeyMock {
	keys: KeyRow[];
	readonly createApps: string[];
	readonly revoked: string[];
}

function initialKeys(): KeyRow[] {
	return [
		{
			Id: 0,
			AccessToken: EXISTING_SECRET,
			AppName: 'Salon',
			DateCreated: '2026-12-03T10:00:00.0000000Z'
		},
		{
			Id: 1,
			AccessToken: 'b1c2d3e4f50617283940a5b6c7d8e9f0',
			AppName: 'Tablette cuisine',
			DateCreated: '2026-12-02T09:30:00.0000000Z'
		}
	];
}

/** Mocks de la couche API des clés, comme la référence (aucun serveur réel). */
async function mockKeys(page: Page, options: { empty?: boolean } = {}): Promise<KeyMock> {
	const mock: KeyMock = {
		keys: options.empty ? [] : initialKeys(),
		createApps: [],
		revoked: []
	};

	await page.route(
		(url) => url.pathname === '/Auth/Keys' || url.pathname.startsWith('/Auth/Keys/'),
		async (route) => {
			const request = route.request();
			const url = new URL(request.url());

			if (request.method() === 'GET') {
				return route.fulfill({
					status: 200,
					contentType: 'application/json',
					body: JSON.stringify({
						Items: mock.keys,
						TotalRecordCount: mock.keys.length,
						StartIndex: 0
					})
				});
			}

			if (request.method() === 'POST') {
				const app = url.searchParams.get('app') ?? '';
				mock.createApps.push(app);
				mock.keys.push({
					Id: mock.keys.length,
					AccessToken: CREATED_SECRET,
					AppName: app,
					DateCreated: '2026-12-03T11:00:00.0000000Z'
				});
				return route.fulfill({ status: 204, body: '' });
			}

			if (request.method() === 'DELETE') {
				const token = decodeURIComponent(url.pathname.split('/').pop() ?? '');
				mock.revoked.push(token);
				mock.keys = mock.keys.filter((entry) => entry.AccessToken !== token);
				return route.fulfill({ status: 204, body: '' });
			}

			return route.fallback();
		}
	);

	return mock;
}

async function openScreen(page: Page): Promise<void> {
	await page.goto('/web/#/dashboard/keys');
	await expect(page.getByRole('heading', { level: 1, name: 'Clés API' })).toBeVisible();
}

async function createKey(page: Page, name: string): Promise<void> {
	await page.getByRole('button', { name: 'Nouvelle clé API' }).click();
	const dialog = page.getByRole('dialog', { name: 'Nouvelle clé API' });
	await dialog.getByLabel("Nom de l'application").fill(name);
	await dialog.getByRole('button', { name: 'Créer' }).click();
}

test.use({ serviceWorkers: 'block', permissions: ['clipboard-read', 'clipboard-write'] });

test.beforeEach(async ({ page }) => {
	await signInWithFixture(page);
	mkdirSync(SCREENSHOTS, { recursive: true });
});

test.describe('clés API — écran du dashboard', () => {
	test('liste les clés sans jamais rendre le secret', async ({ page }) => {
		const mock = await mockKeys(page);
		const consoleErrors: string[] = [];
		page.on('console', (message) => {
			if (message.type() === 'error') consoleErrors.push(message.text());
		});

		await openScreen(page);

		await expect(page.getByRole('row', { name: /Salon/ })).toBeVisible();
		await expect(page.getByRole('row', { name: /Tablette cuisine/ })).toBeVisible();
		await expect(page.getByText('••••••••••••').first()).toBeVisible();
		await expect(page.getByText(EXISTING_SECRET)).toHaveCount(0);

		expect(mock.keys).toHaveLength(2);
		expect(consoleErrors).toEqual([]);
	});

	test('exige un nom, crée la clé, la montre une seule fois et la copie', async ({ page }) => {
		const mock = await mockKeys(page);
		await openScreen(page);

		await page.getByRole('button', { name: 'Nouvelle clé API' }).click();
		const form = page.getByRole('dialog', { name: 'Nouvelle clé API' });
		const submit = form.getByRole('button', { name: 'Créer' });
		await expect(submit).toBeDisabled();
		await form.getByLabel("Nom de l'application").fill('TV du salon');
		await expect(submit).toBeEnabled();
		await submit.click();

		const reveal = page.getByRole('dialog', { name: 'Clé API créée' });
		await expect(reveal).toBeVisible();
		await expect(reveal.getByText(/elle ne sera plus affichée/i)).toBeVisible();
		await expect(reveal.getByTestId('keys-secret')).toHaveText(CREATED_SECRET);

		expect(mock.createApps).toEqual(['TV du salon']);

		// La table ne republie jamais le secret, même quand il est révélé.
		await expect(page.getByRole('table').getByText(CREATED_SECRET)).toHaveCount(0);

		await reveal.getByRole('button', { name: 'Copier la clé' }).click();
		await expect(reveal.getByRole('button', { name: 'Clé copiée' })).toBeVisible();
		expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(CREATED_SECRET);

		await reveal.getByRole('button', { name: 'Fermer' }).click();
		await expect(page.getByText(CREATED_SECRET)).toHaveCount(0);
		await expect(page.getByRole('row', { name: /TV du salon/ })).toBeVisible();

		// Recharger l'écran ne révèle jamais la clé : la liste reste masquée.
		await page.reload();
		await expect(page.getByRole('row', { name: /TV du salon/ })).toBeVisible();
		await expect(page.getByText(CREATED_SECRET)).toHaveCount(0);
		expect(await page.evaluate(() => document.body.innerText.includes('0123456789abcdef'))).toBe(
			false
		);
	});

	test('révoque la clé après confirmation explicite', async ({ page }) => {
		const mock = await mockKeys(page);
		await openScreen(page);

		await page.getByRole('button', { name: 'Révoquer la clé de Salon' }).click();
		const confirm = page.getByRole('dialog', { name: 'Révoquer la clé API' });
		await expect(confirm).toBeVisible();
		await expect(
			confirm.getByText(/La connexion de l'application à ce serveur sera brutalement interrompue/)
		).toBeVisible();

		await confirm.getByRole('button', { name: 'Supprimer' }).click();

		await expect(page.getByRole('row', { name: /Salon/ })).toHaveCount(0);
		await expect(page.getByRole('row', { name: /Tablette cuisine/ })).toBeVisible();
		expect(mock.revoked).toEqual([EXISTING_SECRET]);
	});

	test('annule la révocation sans appel serveur', async ({ page }) => {
		const mock = await mockKeys(page);
		await openScreen(page);

		await page.getByRole('button', { name: 'Révoquer la clé de Salon' }).click();
		const confirm = page.getByRole('dialog', { name: 'Révoquer la clé API' });
		await confirm.getByRole('button', { name: 'Annuler' }).click();

		await expect(confirm).toHaveCount(0);
		await expect(page.getByRole('row', { name: /Salon/ })).toBeVisible();
		expect(mock.revoked).toEqual([]);
	});

	test('le DOM rendu passe html-validate, sans erreur console ni débordement', async ({
		page
	}) => {
		await mockKeys(page);
		const consoleErrors: string[] = [];
		page.on('console', (message) => {
			if (message.type() === 'error') consoleErrors.push(message.text());
		});

		for (const width of [390, 1440]) {
			await page.setViewportSize({ width, height: 844 });
			await page.goto(`/web/?validation=${width}#/dashboard/keys`);
			await expect(page.getByRole('row', { name: /Salon/ })).toBeVisible();

			const overflow = await page.evaluate(
				() => document.documentElement.scrollWidth - document.documentElement.clientWidth
			);
			expect(overflow, `débordement à ${width}px`).toBe(0);

			const report = await createHtmlValidator({ frameworkShell: true }).validateString(
				await page.content()
			);
			expect(messagesOf(report)).toEqual([]);
		}

		expect(consoleErrors).toEqual([]);
	});

	test('captures de la porte visuelle', async ({ page }) => {
		for (const viewport of [
			{ name: '390x844', width: 390, height: 844 },
			{ name: '1440x900', width: 1440, height: 900 }
		]) {
			await mockKeys(page);
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.goto(`/web/?capture=liste-${viewport.name}#/dashboard/keys`);
			await expect(page.getByRole('row', { name: /Salon/ })).toBeVisible();
			await page.screenshot({
				path: join(SCREENSHOTS, `liste-${viewport.name}.png`),
				fullPage: true
			});
		}

		for (const viewport of [
			{ name: '390x844', width: 390, height: 844 },
			{ name: '1440x900', width: 1440, height: 900 }
		]) {
			await mockKeys(page);
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.goto(`/web/?capture=creation-${viewport.name}#/dashboard/keys`);
			await expect(page.getByRole('row', { name: /Salon/ })).toBeVisible();
			await createKey(page, 'TV du salon');
			const reveal = page.getByRole('dialog', { name: 'Clé API créée' });
			await expect(reveal).toBeVisible();
			await page.screenshot({
				path: join(SCREENSHOTS, `creation-${viewport.name}.png`)
			});
		}

		for (const viewport of [
			{ name: '390x844', width: 390, height: 844 },
			{ name: '1440x900', width: 1440, height: 900 }
		]) {
			await mockKeys(page);
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.goto(`/web/?capture=revocation-${viewport.name}#/dashboard/keys`);
			await expect(page.getByRole('row', { name: /Salon/ })).toBeVisible();
			await page.getByRole('button', { name: 'Révoquer la clé de Salon' }).click();
			await expect(page.getByRole('dialog', { name: 'Révoquer la clé API' })).toBeVisible();
			await page.screenshot({
				path: join(SCREENSHOTS, `revocation-${viewport.name}.png`)
			});
		}
	});
});

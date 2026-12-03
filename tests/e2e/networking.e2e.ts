import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

import { createHtmlValidator, messagesOf } from '../helpers/html';
import { signInWithFixture } from './session';

const SCREENSHOTS = join('qa', 'visual', 'networking');

interface NetworkMock {
	readonly posts: Record<string, unknown>[];
	setConfiguration(next: Record<string, unknown>): void;
}

function baseConfiguration(): Record<string, unknown> {
	return {
		BaseUrl: '',
		EnableHttps: false,
		RequireHttps: false,
		CertificatePath: '',
		CertificatePassword: '',
		InternalHttpPort: 8096,
		InternalHttpsPort: 8920,
		PublicHttpPort: 8096,
		PublicHttpsPort: 8920,
		AutoDiscovery: true,
		EnableIPv4: true,
		EnableIPv6: true,
		EnableRemoteAccess: true,
		LocalNetworkSubnets: ['192.168.1.0/24'],
		LocalNetworkAddresses: [],
		KnownProxies: ['192.168.1.2'],
		RemoteIPFilter: [],
		IsRemoteIPFilterBlacklist: false,
		PublishedServerUriBySubnet: ['all=https://media.example.com'],
		IgnoreVirtualInterfaces: true
	};
}

async function mockNetwork(
	page: Page,
	overrides: Record<string, unknown> = {}
): Promise<NetworkMock> {
	let configuration: Record<string, unknown> = { ...baseConfiguration(), ...overrides };
	const posts: Record<string, unknown>[] = [];

	await page.route('**/System/Configuration/network', async (route) => {
		const request = route.request();
		if (request.method() === 'POST') {
			const body = (await request.postDataJSON()) as Record<string, unknown>;
			posts.push(body);
			configuration = body;
			return route.fulfill({ status: 204, body: '' });
		}

		return route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(configuration)
		});
	});

	return {
		posts,
		setConfiguration(next) {
			configuration = next;
		}
	};
}

test.use({ serviceWorkers: 'block' });

test.beforeEach(async ({ page }) => {
	await signInWithFixture(page);
	mkdirSync(SCREENSHOTS, { recursive: true });
});

test.describe('écran réseau', () => {
	test('affiche les valeurs serveur sans signaler de redémarrage', async ({ page }) => {
		await mockNetwork(page, { BaseUrl: '/jellyfin', EnableHttps: true });

		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/dashboard/networking');

		await expect(page.getByRole('heading', { level: 1, name: 'Réseau' })).toBeVisible();
		await expect(page.getByLabel('Numéro de port HTTP local')).toHaveValue('8096');
		await expect(page.getByLabel('Numéro de port HTTPS local')).toHaveValue('8920');
		await expect(page.getByLabel('URL de base')).toHaveValue('/jellyfin');
		await expect(page.getByLabel('Activer HTTPS')).toBeChecked();
		await expect(page.getByTestId('networking-restart')).toHaveCount(0);
	});

	test('annule sans écrire : les valeurs serveur reviennent et aucun POST ne part', async ({
		page
	}) => {
		const mock = await mockNetwork(page);

		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/dashboard/networking');

		const port = page.getByLabel('Numéro de port HTTP local');
		await port.fill('9000');
		await expect(page.getByTestId('networking-restart')).toBeVisible();
		await expect(page.getByText('Redémarrage requis')).toBeVisible();

		await page.getByRole('button', { name: 'Annuler' }).click();

		await expect(port).toHaveValue('8096');
		await expect(page.getByTestId('networking-restart')).toHaveCount(0);
		expect(mock.posts).toHaveLength(0);
	});

	test('enregistre la configuration complète et affiche la confirmation', async ({ page }) => {
		const mock = await mockNetwork(page);

		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/dashboard/networking');

		await page.getByLabel('Numéro de port HTTP local').fill('9000');
		await page.getByLabel('URL de base').fill('/jellyfin');
		await page.getByRole('button', { name: 'Sauvegarder' }).click();

		await expect(page.getByText('Paramètres enregistrés.')).toBeVisible();
		await expect.poll(() => mock.posts.length).toBe(1);
		expect(mock.posts[0]).toMatchObject({
			InternalHttpPort: 9000,
			BaseUrl: '/jellyfin',
			EnableHttps: false,
			LocalNetworkSubnets: ['192.168.1.0/24'],
			PublishedServerUriBySubnet: ['all=https://media.example.com'],
			IgnoreVirtualInterfaces: true
		});
	});

	test('refuse un port hors bornes avant tout appel', async ({ page }) => {
		const mock = await mockNetwork(page);

		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/dashboard/networking');

		await page.getByLabel('Numéro de port HTTP local').fill('70000');
		await page.getByRole('button', { name: 'Sauvegarder' }).click();

		await expect(page.getByText('Saisissez un numéro de port entre 1 et 65535.')).toBeVisible();
		await expect(page.getByLabel('Numéro de port HTTP local')).toHaveAttribute(
			'aria-invalid',
			'true'
		);
		expect(mock.posts).toHaveLength(0);
	});

	test('le DOM rendu passe html-validate, sans erreur console ni débordement', async ({ page }) => {
		await mockNetwork(page);
		const consoleErrors: string[] = [];
		page.on('console', (message) => {
			if (message.type() === 'error') consoleErrors.push(message.text());
		});

		for (const width of [390, 1440]) {
			await page.setViewportSize({ width, height: 844 });
			await page.goto(`/web/?validation=${width}#/dashboard/networking`);
			await expect(page.getByLabel('Numéro de port HTTP local')).toHaveValue('8096');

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
			const mock = await mockNetwork(page);
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.goto(`/web/?capture=formulaire-${viewport.name}#/dashboard/networking`);
			await expect(page.getByLabel('Numéro de port HTTP local')).toHaveValue('8096');
			await page.evaluate(() => window.scrollTo(0, 0));
			await page.screenshot({
				path: join(SCREENSHOTS, `formulaire-${viewport.name}.png`),
				fullPage: true
			});

			await page.getByLabel('Numéro de port HTTP local').fill('9000');
			await expect(page.getByTestId('networking-restart')).toBeVisible();
			await page.evaluate(() => window.scrollTo(0, 0));
			await page.screenshot({
				path: join(SCREENSHOTS, `redemarrage-${viewport.name}.png`),
				fullPage: true
			});

			await page.getByRole('button', { name: 'Sauvegarder' }).click();
			await expect(page.getByText('Paramètres enregistrés.')).toBeVisible();
			await expect.poll(() => mock.posts.length).toBe(1);
			// Le clic sur Sauvegarder a fait défiler jusqu'au bas du formulaire : le
			// header collant serait recapturé au milieu d'une capture pleine page.
			await page.evaluate(() => window.scrollTo(0, 0));
			await page.screenshot({
				path: join(SCREENSHOTS, `modifie-${viewport.name}.png`),
				fullPage: true
			});
		}
	});
});

import { expect, test } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { publicSystemInfoResponse } from '../fixtures/api';
import { createHtmlValidator, messagesOf } from '../helpers/html';

const SCREENSHOTS = join('qa', 'visual', 'branding');
const IMAGE = join('qa', 'fixtures', 'artwork', 'e2e', 'dune-part-two.png');
const SERVER_ID = '9c8f0e0a1b2c4d3e8f7a6b5c4d3e2f10';

test.use({ serviceWorkers: 'block' });

test.beforeEach(async ({ page }) => {
	mkdirSync(SCREENSHOTS, { recursive: true });
	await page.addInitScript((serverId) => {
		localStorage.setItem(
			'jellyfin_credentials',
			JSON.stringify({
				Servers: [
					{
						Id: serverId,
						Name: 'guinness',
						ManualAddress: 'http://127.0.0.1:4173',
						LastConnectionMode: 2,
						DateLastAccessed: 1
					}
				]
			})
		);
	}, SERVER_ID);

	await page.route('**/System/Info/Public', (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(publicSystemInfoResponse)
		})
	);

	await page.route('**/Branding/Configuration', (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({
				LoginDisclaimer: 'Bienvenue sur guinness',
				CustomCss: '',
				SplashscreenEnabled: true
			})
		})
	);

	await page.route('**/Branding/Splashscreen**', (route) =>
		route.fulfill({
			status: 200,
			contentType: 'image/png',
			body: readFileSync(IMAGE)
		})
	);
});

test.describe('connexion — aperçu de l’image de marque', () => {
	test('affiche le splashscreen et l’avertissement configurés', async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/login');

		await expect(
			page.getByRole('img', { name: 'Aperçu de l’image de connexion' })
		).toHaveAttribute('src', /Branding\/Splashscreen\?t=\d+$/);
		await expect(page.getByText('Bienvenue sur guinness')).toBeVisible();
		await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

		const report = await createHtmlValidator({ frameworkShell: true }).validateString(
			await page.content()
		);
		expect(messagesOf(report)).toEqual([]);
	});

	test('captures de l’aperçu de connexion', async ({ page }) => {
		for (const viewport of [
			{ name: '390x844', width: 390, height: 844 },
			{ name: '1440x900', width: 1440, height: 900 }
		]) {
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.goto(`/web/?capture=login-${viewport.name}#/login`);
			await expect(
				page.getByRole('img', { name: 'Aperçu de l’image de connexion' })
			).toBeVisible();
			await page.screenshot({
				path: join(SCREENSHOTS, `login-${viewport.name}.png`),
				fullPage: true
			});
		}
	});
});

import { expect, test } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { signInWithFixture } from './session';

const SCREENSHOTS = join('qa', 'visual', 'plugins');

// Affiche réelle des fixtures : le logo du plugin est servi par `/Plugins/.../Image`.
const PLUGIN_LOGO = readFileSync(join('qa', 'fixtures', 'artwork', 'e2e', 'dune-part-two.png'));

const AUDIODB_ID = 'a629c0dafac54c7e931a7174223f14c8';
const STUDIO_ID = '872a78491171458da6fb3de3d442ad30';
const OPEN_SUBS_ID = 'f1e2d3c4b5a697887766554433221100';

const installed = [
	{
		Id: AUDIODB_ID,
		Name: 'AudioDb',
		Version: '1.0.0.0',
		Status: 'Active',
		Description: 'Music metadata from TheAudioDB.',
		CanUninstall: true,
		HasImage: true
	},
	{
		Id: STUDIO_ID,
		Name: 'Studio Images',
		Version: '2.0.0.0',
		Status: 'Restart',
		CanUninstall: false
	}
];

const packages = [
	{
		name: 'AudioDb',
		guid: AUDIODB_ID,
		category: 'Music',
		owner: 'jellyfin',
		versions: [{ version: '1.0.1.0', repositoryUrl: 'https://repo.jellyfin.org/files/plugins/a' }]
	},
	{
		name: 'Open Subtitles',
		guid: OPEN_SUBS_ID,
		category: 'Subtitles',
		versions: [{ version: '0.2.0.0', repositoryUrl: 'https://repo.jellyfin.org/files/plugins/o' }]
	}
];

test.use({ serviceWorkers: 'block' });

async function mockPlugins(
	page: import('@playwright/test').Page,
	options: { offlineCatalog?: boolean } = {}
): Promise<void> {
	await page.route(/\/Plugins$/, (route) =>
		route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(installed) })
	);
	await page.route(/\/Plugins\/[^/]+\/[^/]+\/Image(\?.*)?$/, (route) =>
		route.fulfill({ status: 200, contentType: 'image/png', body: PLUGIN_LOGO })
	);
	await page.route(/\/Packages$/, (route) =>
		options.offlineCatalog
			? route.fulfill({ status: 503, body: 'Service Unavailable' })
			: route.fulfill({
					status: 200,
					contentType: 'application/json',
					body: JSON.stringify(packages)
				})
	);
	await page.route(/\/web\/ConfigurationPages(\?.*)?$/, (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify([{ Name: 'AudioDbPage', PluginId: AUDIODB_ID }])
		})
	);
	await page.route(/\/Repositories$/, (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify([
				{
					Name: 'Jellyfin Stable',
					Url: 'https://repo.jellyfin.org/files/plugins/manifest.json',
					Enabled: true
				}
			])
		})
	);
}

async function mockConfigurationPage(
	page: import('@playwright/test').Page,
	status = 200
): Promise<void> {
	await page.route(/\/web\/configurationpage(\?.*)?$/, (route) =>
		route.fulfill({
			status,
			contentType: 'text/html',
			body:
				status === 200
					? '<!DOCTYPE html><html><body><div id="configPage">AudioDb configuration</div></body></html>'
					: 'Not Found'
		})
	);
}

test.describe('plugins — écrans admin', () => {
	test.beforeEach(async ({ page }) => {
		await signInWithFixture(page);
	});

	test('liste les plugins installés, leur état et la mise à jour', async ({ page }) => {
		await mockPlugins(page);
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/dashboard/plugins');

		await expect(page.getByRole('heading', { level: 1, name: 'Extensions' })).toBeVisible();
		const list = page.getByTestId('plugins-list');
		await expect(list.getByText('AudioDb', { exact: true })).toBeVisible();
		await expect(list.getByText('Studio Images', { exact: true })).toBeVisible();
		await expect(list.getByText('Actif', { exact: true })).toBeVisible();
		await expect(page.getByText('Redémarrage requis')).toBeVisible();
		await expect(page.getByText('Version 1.0.1.0 disponible')).toBeVisible();
		await expect(page.getByText(/redémarrage du serveur est nécessaire/i)).toBeVisible();
		// AudioDb déclare une image : logo dans un slot 40 × 40.
		await expect(list.getByTestId('plugin-logo')).toBeVisible();
		// Studio Images n'en a pas : icône puzzle de repli.
		await expect(list.getByTestId('plugin-logo-fallback')).toBeVisible();
	});

	test('le catalogue ne liste que les plugins non installés', async ({ page }) => {
		await mockPlugins(page);
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/dashboard/plugins?status=available');

		const list = page.getByTestId('plugins-list');
		await expect(list.getByText('Open Subtitles', { exact: true })).toBeVisible();
		await expect(list.getByText('AudioDb', { exact: true })).toHaveCount(0);
	});

	test('un catalogue hors ligne laisse les installés utilisables', async ({ page }) => {
		await mockPlugins(page, { offlineCatalog: true });
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/dashboard/plugins');

		await expect(
			page.getByTestId('plugins-list').getByText('AudioDb', { exact: true })
		).toBeVisible();
		await expect(page.getByRole('alert')).toContainText(/catalogue de plugins est indisponible/i);
	});

	test('la page de configuration est chargée dans une iframe serveur', async ({ page }) => {
		await mockPlugins(page);
		await mockConfigurationPage(page);
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto(`/web/#/dashboard/plugins/${AUDIODB_ID}?name=AudioDb`);

		await page.getByRole('link', { name: 'Paramètres' }).click();
		await expect(page).toHaveURL(/#\/configurationpage\?name=AudioDbPage$/);

		const frame = page.getByTitle('Configuration du plugin');
		const origin = new URL(page.url()).origin;
		await expect(frame).toHaveAttribute('src', `${origin}/web/configurationpage?name=AudioDbPage`);
		await expect(
			page
				.frameLocator('iframe[title="Configuration du plugin"]')
				.getByText('AudioDb configuration')
		).toBeVisible();
	});

	test('une page de configuration absente affiche un message', async ({ page }) => {
		await mockPlugins(page);
		await mockConfigurationPage(page, 404);
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/configurationpage?name=Inconnu');

		await expect(page.getByRole('alert')).toContainText(/ne fournit pas de page de configuration/i);
		await expect(page.getByTitle('Configuration du plugin')).toHaveCount(0);
	});

	test('captures de la porte visuelle', async ({ page }) => {
		mkdirSync(SCREENSHOTS, { recursive: true });

		for (const viewport of [
			{ name: '390', width: 390, height: 844 },
			{ name: '1440', width: 1440, height: 900 }
		]) {
			await mockPlugins(page);
			await mockConfigurationPage(page);
			await page.setViewportSize({ width: viewport.width, height: viewport.height });

			await page.goto('/web/#/dashboard/plugins');
			await expect(
				page.getByTestId('plugins-list').getByText('AudioDb', { exact: true })
			).toBeVisible();
			// Le logo est lazy : attendre son décodage avant la capture, sinon la
			// comparaison visuelle fige un slot vide.
			const logo = page.getByTestId('plugin-logo');
			await expect
				.poll(() => logo.evaluate((element) => (element as HTMLImageElement).naturalWidth))
				.toBeGreaterThan(0);
			await expect(page.getByTestId('plugin-logo-fallback')).toBeVisible();
			await page.screenshot({
				path: join(SCREENSHOTS, `${viewport.name}-liste.png`),
				fullPage: true
			});

			await page.goto('/web/#/dashboard/plugins?status=available');
			await expect(
				page.getByTestId('plugins-list').getByText('Open Subtitles', { exact: true })
			).toBeVisible();
			await page.screenshot({
				path: join(SCREENSHOTS, `${viewport.name}-catalogue.png`),
				fullPage: true
			});

			await page.goto('/web/#/dashboard/plugins/repositories');
			await expect(
				page.getByTestId('repositories-list').getByText('Jellyfin Stable', { exact: true })
			).toBeVisible();
			await page.screenshot({
				path: join(SCREENSHOTS, `${viewport.name}-depots.png`),
				fullPage: true
			});

			await page.goto(`/web/#/configurationpage?name=AudioDbPage`);
			await expect(page.getByTitle('Configuration du plugin')).toBeVisible();
			await page.screenshot({
				path: join(SCREENSHOTS, `${viewport.name}-configuration.png`),
				fullPage: true
			});
		}
	});
});

import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const SCREENSHOTS = 'qa/visual/states';

async function waitForServiceWorker(page: Page): Promise<void> {
	await page.evaluate(async () => {
		await navigator.serviceWorker.ready;
	});
	await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
}

async function prepareOfflineShell(page: Page): Promise<void> {
	// `_states` est publique : l'app shell peut être vérifiée sans session.
	await page.goto('/web/#/_states');
	await waitForServiceWorker(page);

	// Un rechargement contrôlé remplit le cache d'exécution (locale, chunks dynamiques).
	await page.reload();
	await expect(page.getByRole('banner')).toBeVisible();
	await waitForServiceWorker(page);
}

test('une route qui jette affiche l’état d’erreur sans casser le header ni le drawer', async ({
	page
}) => {
	const consoleErrors: string[] = [];
	const pageErrors: string[] = [];
	page.on('console', (message) => {
		if (message.type() === 'error') consoleErrors.push(message.text());
	});
	page.on('pageerror', (error) => pageErrors.push(error.message));

	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/web/#/_states?scenario=throw');

	const alert = page.getByRole('alert');
	await expect(alert).toBeVisible();
	await expect(page.getByRole('heading', { level: 1, name: 'Une erreur est survenue' })).toBeVisible();
	expect(await alert.textContent()).not.toContain('SECRET');
	await expect(page.getByRole('banner')).toBeVisible();
	await expect(page.getByRole('link', { name: /sveltefin/i })).toBeVisible();

	// Le drawer reste opérationnel : l'erreur est confinée à la route.
	await page.getByRole('button', { name: /ouvrir le menu/i }).click();
	await expect(page.getByRole('dialog', { name: /menu principal/i })).toBeVisible();

	expect(pageErrors).toEqual([]);
	expect(consoleErrors).toEqual([]);
});

test('hors ligne : bandeau visible et app shell toujours servi au rechargement', async ({
	page,
	context
}) => {
	await prepareOfflineShell(page);
	await context.setOffline(true);

	const banner = page.getByTestId('offline-banner');
	await expect(banner).toBeVisible();
	await expect(banner).toHaveAttribute('role', 'status');
	await expect(banner).toHaveAttribute('aria-live', 'polite');
	await expect(page.getByRole('banner')).toBeVisible();
	await expect(page.getByRole('main')).toBeVisible();

	await page.reload();

	// Le service worker répond avec l'app shell en cache ; pas de page d'erreur navette.
	await expect(page.getByRole('banner')).toBeVisible();
	await expect(page.getByRole('main')).toBeVisible();
	await expect(page.getByRole('heading', { level: 1, name: 'États d’écran' })).toBeVisible();
	await expect(page.getByTestId('offline-banner')).toBeVisible();
});

test('un rechargement ne sert qu’une seule version de l’app shell', async ({ page }) => {
	await page.goto('/web/');
	await waitForServiceWorker(page);

	const response = await page.request.get('/web/sw.js');
	const source = await response.text();
	const version = /const VERSION = '([a-f0-9]+)'/.exec(source)?.[1];
	expect(version, 'version générée dans sw.js').toBeTruthy();

	const caches = await page.evaluate(() => window.caches.keys());
	const shellCaches = caches.filter((name) => name.startsWith('sveltefin-shell-'));

	expect(shellCaches).toEqual([`sveltefin-shell-${version}`]);
});

test('la reconnexion relance une action idempotente en attente', async ({ page, context }) => {
	await page.goto('/web/#/_states');
	const loaded = page.getByTestId('states-action-result');
	await expect(loaded).toHaveText('Données chargées (0)');

	await context.setOffline(true);
	await page.getByRole('button', { name: 'Charger les données' }).click();
	await expect(page.getByTestId('states-action-result')).toHaveText(
		'Action en attente de la connexion'
	);

	await context.setOffline(false);
	await expect(page.getByTestId('states-action-result')).toHaveText('Données chargées (1)');
});

test.describe('captures de la porte visuelle', () => {
	mkdirSync(SCREENSHOTS, { recursive: true });

	const viewports = [
		{ name: 'mobile-390x844', width: 390, height: 844 },
		{ name: 'desktop-1440x900', width: 1440, height: 900 }
	];

	for (const viewport of viewports) {
		for (const scenario of ['loading', 'empty', 'throw'] as const) {
			test(`${scenario}-${viewport.name}`, async ({ page }) => {
				await page.setViewportSize({ width: viewport.width, height: viewport.height });
				await page.goto(`/web/#/_states?scenario=${scenario}`);
				await page.waitForLoadState('networkidle');
				await page.screenshot({
					path: `${SCREENSHOTS}/${scenario}-${viewport.name}.png`,
					animations: 'disabled'
				});
			});
		}

		test(`offline-${viewport.name}`, async ({ page, context }) => {
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await prepareOfflineShell(page);
			await page.goto('/web/#/_states');
			await context.setOffline(true);
			await expect(page.getByTestId('offline-banner')).toBeVisible();
			await page.screenshot({
				path: `${SCREENSHOTS}/offline-${viewport.name}.png`,
				animations: 'disabled'
			});
		});
	}
});

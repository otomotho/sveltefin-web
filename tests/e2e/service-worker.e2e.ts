import { expect, test, type Page } from '@playwright/test';

async function waitForServiceWorker(page: Page): Promise<void> {
	await page.evaluate(async () => {
		await navigator.serviceWorker.ready;
	});
	await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
}

async function prepareOfflineShell(page: Page): Promise<void> {
	// Route inconnue publique : le shell est rendu sans session.
	await page.goto('/web/#/inconnue');
	await waitForServiceWorker(page);

	// Un rechargement contrôlé remplit le cache d'exécution (locale, chunks dynamiques).
	await page.reload();
	// Desktop : la coquille est la sidebar (le bandeau n'existe qu'en mobile).
	await expect(page.locator('.sidebar')).toBeVisible();
	await waitForServiceWorker(page);
}

test('la route de démonstration #/_states n’existe pas en production', async ({ page }) => {
	await page.goto('/web/#/_states');

	// `_states` retombe sur le fallback normal des routes inconnues.
	await expect(page.getByRole('heading', { level: 1, name: 'Page introuvable' })).toBeVisible();
	await expect(
		page.getByRole('heading', { level: 1, name: 'États d’écran' })
	).toHaveCount(0);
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
	await expect(page.locator('.sidebar')).toBeVisible();
	await expect(page.locator('#main-content')).toBeVisible();

	await page.reload();

	// Le service worker répond avec l'app shell en cache ; pas de page d'erreur navigateur.
	await expect(page.locator('.sidebar')).toBeVisible();
	await expect(page.locator('#main-content')).toBeVisible();
	await expect(page.getByRole('heading', { level: 1, name: 'Page introuvable' })).toBeVisible();
	await expect(page.getByTestId('offline-banner')).toBeVisible();
});

test('enregistre /web/sw.js avec un scope /web/ explicite', async ({ page }) => {
	await page.goto('/web/');
	await waitForServiceWorker(page);

	const registration = await page.evaluate(async () => {
		const ready = await navigator.serviceWorker.ready;
		const current = await navigator.serviceWorker.getRegistration();
		return { scriptURL: ready.active?.scriptURL, scope: current?.scope };
	});

	expect(new URL(registration.scriptURL!).pathname).toBe('/web/sw.js');
	expect(new URL(registration.scope!).pathname).toBe('/web/');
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

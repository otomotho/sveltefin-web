import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const SCREENSHOTS = 'qa/visual/states';
const DEV_ORIGIN = 'http://127.0.0.1:4174';

// `#/_states` n'existe qu'en DEV : ces scénarios tournent sur le serveur de dev.
test.use({ baseURL: DEV_ORIGIN });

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
	// En DEV, le hook journalise une forme assainie : ni jeton, ni en-tête, ni corps.
	const logged = consoleErrors.join('\n');
	expect(logged).not.toContain('SECRET');
	expect(logged).not.toContain('Authorization');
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

				if (scenario === 'throw') {
					await expect(page.getByRole('alert')).toBeVisible();
				} else {
					await expect(
						page.getByRole('heading', { level: 1, name: 'États d’écran' })
					).toBeVisible();
				}

				await page.screenshot({
					path: `${SCREENSHOTS}/${scenario}-${viewport.name}.png`,
					animations: 'disabled'
				});
			});
		}

		test(`offline-${viewport.name}`, async ({ page, context }) => {
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.goto('/web/#/_states');
			await expect(page.getByRole('heading', { level: 1, name: 'États d’écran' })).toBeVisible();

			await context.setOffline(true);
			await expect(page.getByTestId('offline-banner')).toBeVisible();

			await page.screenshot({
				path: `${SCREENSHOTS}/offline-${viewport.name}.png`,
				animations: 'disabled'
			});
		});
	}
});

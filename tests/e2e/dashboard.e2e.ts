import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

import { signInAsStandardUser, signInWithFixture } from './session';

const SCREENSHOTS = join('qa', 'visual', 'dashboard');

test.use({ serviceWorkers: 'block' });

function adminNavigation(page: import('@playwright/test').Page) {
	return page.getByRole('navigation', { name: /navigation de l’administration/i });
}

test.describe('dashboard administrateur', () => {
	test.beforeEach(async ({ page }) => {
		await signInWithFixture(page);
	});

	test('navigue entre deux sections puis revient', async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/dashboard');

		await expect(page.getByRole('heading', { level: 1, name: 'Tableau de bord' })).toBeVisible();
		const navigation = adminNavigation(page);
		await expect(navigation.getByRole('link', { name: 'Tableau de bord' })).toHaveAttribute(
			'aria-current',
			'page'
		);

		await navigation.getByRole('link', { name: 'Utilisateurs' }).click();
		await expect(page).toHaveURL(/#\/dashboard\/users$/);
		await expect(page.getByRole('heading', { level: 1, name: 'Utilisateurs' })).toBeVisible();

		await navigation.getByRole('link', { name: 'Réseau' }).click();
		await expect(page).toHaveURL(/#\/dashboard\/networking$/);
		await expect(page.getByRole('heading', { level: 1, name: 'Réseau' })).toBeVisible();
		await expect(navigation.getByRole('link', { name: 'Réseau' })).toHaveAttribute(
			'aria-current',
			'page'
		);

		await page.goBack();
		await expect(page).toHaveURL(/#\/dashboard\/users$/);
		await expect(page.getByRole('heading', { level: 1, name: 'Utilisateurs' })).toBeVisible();
	});

	test('ouvre la sous-navigation d’un groupe', async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/dashboard/libraries/display');

		const tabs = page.getByRole('navigation', { name: /sous-navigation/i });
		await expect(tabs.getByRole('link')).toHaveCount(4);
		await expect(tabs.getByRole('link', { name: 'Affichage' })).toHaveAttribute(
			'aria-current',
			'page'
		);

		await tabs.getByRole('link', { name: 'Paramètres NFO' }).click();
		await expect(page).toHaveURL(/#\/dashboard\/libraries\/nfo$/);
		await expect(page.getByRole('heading', { level: 1, name: 'Paramètres NFO' })).toBeVisible();
	});

	test('replie les sous-sections et les ouvre au clic', async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/dashboard');

		const navigation = adminNavigation(page);
		const libraries = navigation.getByRole('button', { name: 'Médiathèques' });

		await expect(libraries).toHaveAttribute('aria-expanded', 'false');
		await expect(navigation.getByRole('link', { name: 'Affichage' })).toHaveCount(0);

		await libraries.click();
		await expect(libraries).toHaveAttribute('aria-expanded', 'true');
		await expect(navigation.getByRole('link', { name: 'Affichage' })).toBeVisible();

		await navigation.getByRole('link', { name: 'Affichage' }).click();
		await expect(page).toHaveURL(/#\/dashboard\/libraries\/display$/);
		await expect(libraries).toHaveAttribute('aria-expanded', 'true');

		await libraries.click();
		await expect(libraries).toHaveAttribute('aria-expanded', 'false');
		await expect(navigation.getByRole('link', { name: 'Affichage' })).toHaveCount(0);
	});

	test('un utilisateur standard est redirigé sans charger d’écran admin', async ({ page }) => {
		await signInAsStandardUser(page);
		const adminRequests: string[] = [];
		page.on('request', (request) => {
			const { pathname } = new URL(request.url());
			if (
				pathname === '/System/Configuration' ||
				pathname === '/Users' ||
				pathname.startsWith('/Library/') ||
				pathname.startsWith('/ScheduledTasks') ||
				pathname.startsWith('/Plugins')
			) {
				adminRequests.push(pathname);
			}
		});

		await page.goto('/web/#/dashboard/users');

		await expect(page).toHaveURL(/#\/home$/);
		await expect(page.getByRole('navigation', { name: /navigation de l’administration/i })).toHaveCount(0);
		await expect(page.getByRole('link', { name: /quitter l’administration/i })).toHaveCount(0);
		expect(adminRequests).toEqual([]);
	});

	test('une route inconnue du dashboard tombe sur le 404 explicite', async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/dashboard/inconnu');

		await expect(page.getByRole('heading', { level: 1, name: 'Route introuvable' })).toBeVisible();
		await expect(page.getByRole('navigation', { name: /navigation de l’administration/i })).toHaveCount(0);
	});

	test('captures de la porte visuelle', async ({ page }) => {
		mkdirSync(SCREENSHOTS, { recursive: true });

		for (const viewport of [
			{ name: '390', width: 390, height: 844 },
			{ name: '1440', width: 1440, height: 900 },
			{ name: '1920', width: 1920, height: 1080 }
		]) {
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.goto('/web/#/dashboard');
			await expect(page.getByRole('heading', { level: 1, name: 'Tableau de bord' })).toBeVisible();
			await page.screenshot({
				path: join(SCREENSHOTS, `${viewport.name}-racine.png`),
				fullPage: true
			});

			if (viewport.width < 768) {
				await page
					.getByRole('button', { name: /ouvrir la navigation d’administration/i })
					.click();
				const dialog = page.getByRole('dialog', {
					name: /navigation de l’administration/i
				});
				await expect(dialog).toBeVisible();
				// Laisse l'animation d'ouverture se terminer : une capture en plein
				// translateX(-100%) montrerait le tiroir à moitié hors écran.
				await page.waitForTimeout(250);
				await page.screenshot({
					path: join(SCREENSHOTS, `${viewport.name}-navigation.png`),
					fullPage: true
				});
				await dialog
					.getByRole('button', { name: /fermer la navigation d’administration/i })
					.click();
			}

			await page.goto('/web/#/dashboard/libraries/display');
			await expect(page.getByRole('heading', { level: 1, name: 'Affichage' })).toBeVisible();
			await page.screenshot({
				path: join(SCREENSHOTS, `${viewport.name}-enfant.png`),
				fullPage: true
			});
		}
	});
});

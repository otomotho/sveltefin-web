import { expect, test } from '@playwright/test';

import { signInWithFixture } from './session';

test.use({ serviceWorkers: 'block' });

let posts: Record<string, unknown>[] = [];

function adminNavigation(page: import('@playwright/test').Page) {
	return page.getByRole('navigation', { name: /navigation de l’administration/i });
}

test.beforeEach(async ({ page }) => {
	posts = [];
	await signInWithFixture(page);

	// La configuration complète est renvoyée telle quelle au POST : une preuve
	// que l'écran ne poste pas un patch partiel (la référence fait pareil).
	const configuration: Record<string, unknown> = {
		ServerName: 'guinness',
		UICulture: 'fr',
		CachePath: '/config/cache',
		MetadataPath: '/config/metadata',
		QuickConnectAvailable: true,
		LibraryScanFanoutConcurrency: 4,
		ParallelImageEncodingLimit: 2,
		EnableMetrics: true
	};
	await page.route('**/System/Configuration', async (route) => {
		if (route.request().method() === 'POST') {
			const body = (await route.request().postDataJSON()) as Record<string, unknown>;
			posts.push(body);
			Object.assign(configuration, body);
			return route.fulfill({ status: 204, body: '' });
		}

		return route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(configuration)
		});
	});

	// Le serveur 12.4 renvoie plusieurs lignes pour un même code de langue :
	// l'écran doit dédupliquer sans casser le select.
	await page.route('**/Localization/Options', (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify([
				{ Name: 'Français', Value: 'fr' },
				{ Name: 'Français (doublon)', Value: 'fr' },
				{ Name: 'English', Value: 'en' }
			])
		})
	);
});

test('rend le titre de la référence et enregistre les champs', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/web/#/dashboard/settings');

	// H1 de la référence (`Typography variant='h1'` → « Paramètres »), tandis
	// que l'entrée de navigation reste « Général » (`General`).
	await expect(page.getByRole('heading', { level: 1, name: 'Paramètres' })).toBeVisible();
	await expect(adminNavigation(page).getByRole('link', { name: 'Général' })).toHaveAttribute(
		'aria-current',
		'page'
	);

	const serverName = page.getByLabel('Nom du serveur');
	await expect(serverName).toHaveValue('guinness');
	await expect(page.getByLabel("Langue d'affichage préférée")).toHaveValue('fr');
	// Deux options seulement : le doublon `fr` est dédupliqué.
	await expect(page.getByLabel("Langue d'affichage préférée").locator('option')).toHaveCount(2);

	await serverName.fill('sveltefin');
	await page.getByTestId('settings-save').click();

	await expect(page.getByTestId('settings-saved')).toBeVisible();
	expect(posts).toHaveLength(1);
	expect(posts[0]).toMatchObject({
		ServerName: 'sveltefin',
		UICulture: 'fr',
		CachePath: '/config/cache',
		MetadataPath: '/config/metadata',
		QuickConnectAvailable: true,
		LibraryScanFanoutConcurrency: 4,
		ParallelImageEncodingLimit: 2,
		EnableMetrics: true
	});
});

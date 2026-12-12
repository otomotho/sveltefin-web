import { expect, test } from '@playwright/test';

test('bascule fr → en-us : les libellés réels du shell changent', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/web/');

	await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
	// Titre par écran : route traduite + nom du client.
	await expect(page).toHaveTitle('Accueil — Sveltefin');
	await expect(page.getByRole('link', { name: 'Accueil', exact: true })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Films', exact: true })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Séries', exact: true })).toBeVisible();

	// Préférence au format jellyfin-web (clé `language`, valeur brute), puis la SPA la relit.
	await page.evaluate(() => localStorage.setItem('language', 'en-us'));
	await page.reload();

	await expect(page.locator('html')).toHaveAttribute('lang', 'en-us');
	await expect(page).toHaveTitle('Home — Sveltefin');
	for (const name of ['Home', 'Movies', 'Shows', 'Music', 'Search']) {
		await expect(page.getByRole('link', { name, exact: true })).toBeVisible();
	}
	await expect(page.getByRole('link', { name: 'Accueil', exact: true })).toHaveCount(0);

	// Le drawer (mobile) est traduit lui aussi : titre, ouverture et fermeture.
	await page.setViewportSize({ width: 390, height: 844 });
	await page.getByRole('button', { name: 'Open Menu' }).click();
	await expect(page.getByRole('dialog', { name: 'Main menu' })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Close Menu' }).first()).toBeVisible();
});

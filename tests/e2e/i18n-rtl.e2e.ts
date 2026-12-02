import { expect, test } from '@playwright/test';

test.describe('locale RTL', () => {
	test.use({ locale: 'ar-SA' });

	test('ar-SA pose dir=rtl, lang et ouvre le drawer depuis la droite', async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto('/web/');

		await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
		await expect(page.locator('html')).toHaveAttribute('lang', 'ar-sa');
		await expect(page.locator('body')).toHaveAttribute('dir', 'rtl');

		await page.getByRole('button', { name: /ouvrir le menu/i }).click();

		const drawer = page.locator('#app-drawer');
		await expect(drawer).toBeVisible();
		// Le shell n'est pas modifié : direction.css inverse l'animation d'entrée.
		await expect(drawer).toHaveCSS('animation-name', 'drawer-in-rtl');
	});
});

test.describe('locale LTR', () => {
	test.use({ locale: 'fr-FR' });

	test('fr-FR pose dir=ltr et garde l’animation d’origine', async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto('/web/');

		await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
		await expect(page.locator('html')).toHaveAttribute('lang', 'fr');

		await page.getByRole('button', { name: /ouvrir le menu/i }).click();

		const drawer = page.locator('#app-drawer');
		await expect(drawer).toBeVisible();
		await expect(drawer).not.toHaveCSS('animation-name', 'drawer-in-rtl');
	});
});

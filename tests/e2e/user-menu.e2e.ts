import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

import { signInWithFixture } from './session';

const ORIGIN = process.env.E2E_ORIGIN ?? 'http://127.0.0.1:4173';

test.beforeEach(async ({ page }) => {
	await signInWithFixture(page);
	// SyncPlay est ouvert depuis le bandeau : la machine liste les groupes au
	// premier affichage, comme depuis l'OSD vidéo.
	await page.route(`${ORIGIN}/SyncPlay/List`, (route) =>
		route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
	);
});

test('le menu utilisateur expose Cast et SyncPlay et piège le focus du panneau', async ({
	page
}) => {
	await page.goto('/web/#/home');

	const trigger = page.getByRole('button', { name: /menu utilisateur/i });
	await trigger.click();

	const menu = page.getByRole('menu', { name: /menu utilisateur/i });
	await expect(menu).toBeVisible();
	await expect(menu.getByRole('menuitem', { name: 'Profil' })).toBeVisible();
	await expect(menu.getByRole('menuitem', { name: /diffuser sur l.appareil/i })).toBeVisible();
	await expect(menu.getByRole('menuitem', { name: 'SyncPlay' })).toBeVisible();
	// `#/metadata` sans id n'affiche qu'un état vide : l'entrée admin cassée
	// reste retirée (voir UserArea.svelte).
	await expect(menu.getByRole('menuitem', { name: 'Gestionnaire de métadonnées' })).toHaveCount(0);

	const violations = (
		await new AxeBuilder({ page })
			.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
			.analyze()
	).violations;
	const blocking = violations.filter(
		(violation) => violation.impact === 'critical' || violation.impact === 'serious'
	);
	expect(
		blocking.map(
			(violation) =>
				`${violation.id} [${violation.impact}] ${violation.help} → ${violation.nodes
					.slice(0, 4)
					.map((node) => node.target.join(' '))
					.join(' | ')}`
		)
	).toEqual([]);

	await menu.getByRole('menuitem', { name: 'SyncPlay' }).click();
	await expect(page.getByTestId('syncplay-panel')).toBeVisible();
	await expect(menu).toHaveCount(0);

	await page.keyboard.press('Escape');
	await expect(page.getByTestId('syncplay-panel')).toHaveCount(0);
	await expect(trigger).toBeFocused();
});

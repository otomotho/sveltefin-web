import { expect, test } from '@playwright/test';

import { signInWithFixture } from './session';

// Cible basse (ADR-0014) : le bundle doit démarrer sur un navigateur qui a la
// syntaxe ES2019 mais pas les fonctions ES2020+ que nous utilisons. Les natives
// sont supprimées avant le premier script de page, comme sur ce navigateur :
// seuls les polyfills de `src/lib/polyfills.ts`, chargés par `hooks.client.ts`,
// peuvent les rétablir.
test.use({ serviceWorkers: 'block' });

test('le bundle démarre sans les fonctions natives ES2020+', async ({ page }) => {
	const pageErrors: string[] = [];
	page.on('pageerror', (error) => pageErrors.push(error.message));

	await signInWithFixture(page);

	await page.addInitScript(() => {
		// `delete` direct sur des globals non configurés échouerait : les
		// fonctions visées sont toutes configurables et propres à leur prototype.
		const drop = (owner: object, key: string): void => {
			delete (owner as Record<string, unknown>)[key];
		};
		drop(Array.prototype, 'at');
		drop(Object, 'hasOwn');
		drop(String.prototype, 'replaceAll');
		drop(String.prototype, 'matchAll');
		drop(Promise, 'allSettled');
	});

	await page.goto('/web/');
	await expect(page.getByRole('main')).toBeVisible();

	const installed = await page.evaluate(() => ({
		at: typeof Array.prototype.at,
		hasOwn: typeof Object.hasOwn,
		replaceAll: typeof String.prototype.replaceAll,
		matchAll: typeof String.prototype.matchAll,
		allSettled: typeof Promise.allSettled
	}));
	expect(installed).toEqual({
		at: 'function',
		hasOwn: 'function',
		replaceAll: 'function',
		matchAll: 'function',
		allSettled: 'function'
	});

	// Parcours qui traverse réellement les polyfills : normalisation de locale
	// (`replaceAll`), garde de route (`Object.hasOwn`), avatar (`at`), accueil.
	await page.goto('/web/#/home');
	await expect(page.getByTestId('home-page')).toBeVisible();

	expect(pageErrors).toEqual([]);
});

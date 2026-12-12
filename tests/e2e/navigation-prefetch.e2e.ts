import { expect, test } from '@playwright/test';

import { signInWithFixture } from './session';

/**
 * Préchargement au survol / focus (routage par hash).
 *
 * `data-sveltekit-preload-data` est inopérant : la navigation est un changement
 * de hash, SvelteKit ne la voit jamais. `MediaCard` appelle donc
 * `prefetchHref`, qui charge le chunk de l'écran via `SCREEN_REGISTRY`. Ce test
 * vérifie que le survol déclenche bien le chunk et que le clic le réutilise
 * (aucune seconde requête pour le même fichier).
 */
test.use({ serviceWorkers: 'block' });

test.beforeEach(async ({ page }) => {
	await signInWithFixture(page);
});

test('survol d’une carte — le chunk de l’écran est chargé avant le clic', async ({ page }) => {
	const jsRequests: string[] = [];
	page.on('request', (request) => {
		const url = new URL(request.url());
		if (url.pathname.endsWith('.js')) jsRequests.push(url.pathname);
	});

	await page.goto('/web/#/home');
	await page.getByTestId('home-page').waitFor({ state: 'visible' });
	// Laisse partir les imports dynamiques du premier écran.
	await page.waitForTimeout(500);

	const beforeHover = new Set(jsRequests);
	const card = page.getByTestId('home-card').first();
	await card.hover();

	await expect
		.poll(() => jsRequests.filter((path) => !beforeHover.has(path)), {
			message: 'le survol doit charger au moins un chunk d’écran'
		})
		.not.toHaveLength(0);

	const prefetched = new Set(jsRequests.filter((path) => !beforeHover.has(path)));

	await card.click();
	await page.waitForTimeout(500);

	const counts = new Map<string, number>();
	for (const path of jsRequests) counts.set(path, (counts.get(path) ?? 0) + 1);

	// Le clic ne retélécharge pas ce que le survol a déjà chargé.
	for (const path of prefetched) {
		expect(counts.get(path), `chunk préchargé redemandé : ${path}`).toBe(1);
	}
});

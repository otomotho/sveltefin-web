import { expect, test } from '@playwright/test';

import { MATRIX_ID, mockDetailsRoutes } from '../e2e/details';
import { signInWithFixture } from '../e2e/session';
import { DIRECT_ITEM_ID, mockVideoRoutes } from '../e2e/video';
import { loadBudgets } from './lib';

/**
 * CLS de la page de lecture (#194).
 *
 * Un `<video>` sans métadonnées n'a pas de taille intrinsèque : il occupe les
 * 150 px par défaut puis saute à son ratio réel, ce qui décalait la page de
 * ~200 px (CLS Lighthouse 0,211 avant correctif). La classe `ratio-pending`
 * réserve le 16:9 pendant le chargement ; ce test empêche la régression.
 */
test.use({
	serviceWorkers: 'block',
	launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] }
});

test.beforeEach(async ({ page }) => {
	await mockDetailsRoutes(page);
	await signInWithFixture(page);
	await mockVideoRoutes(page);
	await page.addInitScript(() => {
		(window as unknown as { __cls: number }).__cls = 0;
		try {
			new PerformanceObserver((list) => {
				for (const entry of list.getEntries() as unknown as {
					value: number;
					hadRecentInput: boolean;
				}[]) {
					if (!entry.hadRecentInput) {
						(window as unknown as { __cls: number }).__cls += entry.value;
					}
				}
			}).observe({ type: 'layout-shift', buffered: true });
		} catch {
			// Navigateur sans layout-shift (Firefox) : le test est ignoré plus bas.
		}
	});
});

test('lecture — pas de décalage de mise en page au chargement du lecteur', async ({ page }) => {
	const budgets = loadBudgets();
	const budget = budgets.cls?.videoPage?.budget ?? 0.05;

	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto(`/web/#/video?id=${DIRECT_ITEM_ID}`);

	const video = page.getByTestId('direct-media');
	await expect(video).toBeVisible();
	// Les métadonnées sont arrivées, donc le saut éventuel a eu lieu.
	await expect
		.poll(() => video.evaluate((element) => (element as HTMLVideoElement).videoWidth))
		.toBeGreaterThan(0);

	const cls = await page.evaluate(
		() => (window as unknown as { __cls?: number }).__cls ?? -1
	);

	if (cls < 0) test.skip(true, 'layout-shift non supporté par ce moteur');

	console.log(`[perf] CLS page lecture: ${cls.toFixed(4)} (budget ${budget})`);
	expect(cls, 'CLS de la page de lecture').toBeLessThanOrEqual(budget);
});

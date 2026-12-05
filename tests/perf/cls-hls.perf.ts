import { expect, test } from '@playwright/test';

import { mockDetailsRoutes } from '../e2e/details';
import { signInWithFixture } from '../e2e/session';
import { TRANSCODE_ITEM_ID, mockVideoRoutes } from '../e2e/video';
import { loadBudgets } from './lib';

/**
 * CLS du chemin HLS de la page de lecture (#214).
 *
 * Le correctif de #194 (`ratio-pending`) couvre la lecture directe seulement :
 * sur le transcode, le `<video>` attaché par hls.js n'a pas non plus de taille
 * intrinsèque avant les métadonnées. Ce test mesure le CLS du chemin HLS et le
 * garde sous budget. Même protocole que `cls.perf.ts` : somme des
 * `layout-shift` sans interaction récente, observation posée avant navigation.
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

test('transcode HLS — pas de décalage de mise en page au chargement du lecteur', async ({
	page
}) => {
	const budgets = loadBudgets();
	const budget = budgets.cls.hlsPage.budget;

	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto(`/web/#/video?id=${TRANSCODE_ITEM_ID}`);

	const video = page.getByTestId('hls-media');
	await expect(video).toBeVisible();
	// Les métadonnées sont arrivées, donc le saut éventuel a eu lieu.
	await expect
		.poll(() => video.evaluate((element) => (element as HTMLVideoElement).videoWidth), {
			timeout: 20_000
		})
		.toBeGreaterThan(0);

	const cls = await page.evaluate(
		() => (window as unknown as { __cls?: number }).__cls ?? -1
	);

	if (cls < 0) test.skip(true, 'layout-shift non supporté par ce moteur');

	console.log(`[perf] CLS page lecture HLS: ${cls.toFixed(4)} (budget ${budget})`);
	expect(cls, 'CLS de la page de lecture HLS').toBeLessThanOrEqual(budget);
});

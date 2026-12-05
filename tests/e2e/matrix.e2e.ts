import { test } from '@playwright/test';

import {
	DEV_ORIGIN,
	type MatrixLayout,
	runAudioJourney,
	runDetailsJourney,
	runDirectVideoJourney,
	runGridJourney,
	runHlsJourney,
	runHomeJourney,
	runLoginJourney,
	runLyricsJourney,
	runOsdJourney,
	runQueueJourney,
	runSettingsJourney
} from './matrix';

/**
 * Matrice d'appareils et navigateurs (#79).
 *
 * Ce fichier est joué par `playwright.matrix.config.ts` sur trois moteurs
 * (Chromium, Firefox, WebKit) × trois layouts. Il n'entre pas dans la suite
 * e2e bloquante : `ci.yml` garde Chromium seul.
 *
 * Chaque couple exécute les mêmes parcours critiques, avec les fixtures du
 * harnais. Les écarts propres à un moteur (autoplay, codecs, HLS natif) sont
 * soit neutralisés par une option de projet documentée, soit annotés comme
 * `limitation` par le helper — jamais ignorés.
 */

interface LayoutCase {
	readonly id: MatrixLayout;
	readonly viewport: { readonly width: number; readonly height: number };
}

const LAYOUTS: readonly LayoutCase[] = [
	{ id: 'desktop', viewport: { width: 1440, height: 900 } },
	{ id: 'mobile', viewport: { width: 390, height: 844 } },
	{ id: 'tv', viewport: { width: 1920, height: 1080 } }
];

for (const layout of LAYOUTS) {
	test.describe(`${layout.id} (${layout.viewport.width}×${layout.viewport.height})`, () => {
		test.use({
			viewport: layout.viewport,
			// Les fixtures passent par `page.route` : le service worker du build
			// intercepterait les requêtes (même choix que les suites existantes).
			serviceWorkers: 'block'
		});

		test('login', async ({ page }) => {
			await runLoginJourney(page, layout.id);
		});

		test('accueil peuplé', async ({ page }) => {
			await runHomeJourney(page, layout.id);
		});

		test('grille', async ({ page }) => {
			await runGridJourney(page, layout.id);
		});

		test('détail', async ({ page }) => {
			await runDetailsJourney(page, layout.id);
		});

		test('lecture vidéo (direct)', async ({ page }) => {
			await runDirectVideoJourney(page, layout.id);
		});

		test('lecture vidéo (HLS)', async ({ page }) => {
			await runHlsJourney(page, layout.id);
		});

		// Le déclencheur de démonstration audio n'existe qu'en DEV ; le moteur
		// audio, lui, est le code de production. Le layout reste forcé par l'URL.
		test.describe('audio', () => {
			test.use({ baseURL: DEV_ORIGIN });

			test('lecture audio', async ({ page }) => {
				await runAudioJourney(page, layout.id);
			});
		});

		test('OSD', async ({ page }) => {
			await runOsdJourney(page, layout.id);
		});

		test('file de lecture', async ({ page }) => {
			await runQueueJourney(page, layout.id);
		});

		test('paroles', async ({ page }) => {
			await runLyricsJourney(page, layout.id);
		});

		test('réglages', async ({ page }) => {
			await runSettingsJourney(page, layout.id);
		});
	});
}

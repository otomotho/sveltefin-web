import { devices, defineConfig } from '@playwright/test';

import baseConfig from './playwright.config';

/**
 * Matrice d'appareils et de navigateurs (#79).
 *
 * Volontairement séparée de `playwright.config.ts` : la suite e2e bloquante
 * reste Chromium seul (`bun run test:e2e`), la matrice Firefox/WebKit tourne en
 * nocturne et à la demande (`bun run test:matrix`). Aucune porte de PR n'exige
 * ce fichier.
 *
 * Les trois moteurs utilisent la même image Playwright épinglée que le reste du
 * dépôt (`mcr.microsoft.com/playwright:v1.65.2-noble`) : Chromium, Firefox et
 * WebKit y sont installés avec leurs dépendances système.
 *
 * Autoplay — options propres au moteur, documentées dans `docs/device-matrix.md` :
 * - Chromium : `--autoplay-policy=no-user-gesture-required` (le clic « Lire »
 *   reste simulé, mais le média est monté après la navigation SPA, hors du
 *   geste utilisateur) ;
 * - Firefox : `media.autoplay.default=0` + `media.autoplay.blocking_policy=0`
 *   (équivalent Gecko des drapeaux Chromium) ;
 * - WebKit : aucune préférence ne désactive la politique d'autoplay, donc le
 *   parcours clique réellement sur le bouton lecture de l'OSD et le test tolère
 *   un premier `play()` refusé.
 *
 * Pour un lancement manuel :
 *   bun run test:matrix                    # tous les moteurs
 *   bun run test:matrix --project=webkit   # un moteur
 *   bun run test:matrix --project=firefox --grep="layout tv"
 */
export default defineConfig({
	...baseConfig,
	testMatch: '**/matrix.e2e.ts',
	forbidOnly: Boolean(process.env.CI),
	retries: process.env.CI ? 2 : 0,
	reporter: [
		['list'],
		['json', { outputFile: 'matrix-report/results.json' }],
		['html', { open: 'never', outputFolder: 'matrix-report/html' }]
	],
	projects: [
		{
			name: 'chromium',
			use: {
				...devices['Desktop Chrome'],
				launchOptions: {
					args: ['--autoplay-policy=no-user-gesture-required']
				}
			}
		},
		{
			name: 'firefox',
			use: {
				...devices['Desktop Firefox'],
				launchOptions: {
					firefoxUserPrefs: {
						'media.autoplay.default': 0,
						'media.autoplay.blocking_policy': 0,
						'media.autoplay.block-webaudio': false
					}
				}
			}
		},
		{
			name: 'webkit',
			use: {
				...devices['Desktop Safari']
			}
		}
	]
});

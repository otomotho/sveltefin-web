import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { defineConfig, devices } from '@playwright/test';

// Ports surchargeables : plusieurs worktrees peuvent tourner en parallèle sur la
// même machine sans se voler les serveurs de test.
const PORT = Number(process.env.PLAYWRIGHT_PORT ?? 4173);
// Serveur de dev : la démonstration `#/_states` n'existe qu'en DEV.
const DEV_PORT = Number(process.env.PLAYWRIGHT_DEV_PORT ?? 4174);

// Les ports sont partagés par tous les worktrees : la readiness porte l'identité
// du worktree (même calcul dans `tests/serve-static.ts`) pour ne jamais
// réutiliser le serveur d'un autre checkout.
const WORKTREE_ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)));
const WORKTREE_IDENTITY = createHash('sha256').update(WORKTREE_ROOT).digest('hex').slice(0, 16);

export default defineConfig({
	testDir: './tests/e2e',
	testMatch: '**/*.e2e.ts',
	fullyParallel: true,
	// 5 s est trop court quand cinq workers se partagent une machine chargée :
	// un module compilé à froid peut dépasser la fenêtre sans qu'aucune
	// assertion ne soit en cause. Aucune vérification n'est retirée.
	expect: { timeout: 10_000 },
	forbidOnly: Boolean(process.env.CI),
	retries: process.env.CI ? 2 : 0,
	// Aucun plafond de workers ajouté : le défaut Playwright (50 % des cœurs)
	// suffit à saturer l'ancien serveur ; le serveur statique le sert sans refus.
	// Au-delà, seuls le CPU local et les timeouts de rendu saturent.
	reporter: [['list'], ['html', { open: 'never' }]],
	use: {
		baseURL: `http://127.0.0.1:${PORT}`,
		colorScheme: 'dark',
		// Le shell est désormais traduit : la suite existante décrit l'interface française.
		// Les tests RTL/multilingues surchargent `locale` localement.
		locale: 'fr-FR',
		trace: 'on-first-retry'
	},
	webServer: [
		{
			// Build statique servi par `tests/serve-static.ts` (Node asynchrone :
			// `python3 -m http.server` mono-requête saturait sous parallélisme, #139).
			// Le pré-contrôle échoue avant le build si le port appartient à un autre worktree.
			command: `node tests/serve-static.ts --check --port ${PORT} && node ./node_modules/vite/bin/vite.js build && node scripts/relativize-fallback.mjs && node scripts/generate-sw.mjs && rm -rf .e2e-site && mkdir -p .e2e-site/web && cp -R build/. .e2e-site/web/ && node tests/serve-static.ts --root .e2e-site --port ${PORT}`,
			url: `http://127.0.0.1:${PORT}/__e2e/ready?worktree=${WORKTREE_IDENTITY}`,
			// Réutilisation locale tolérée, mais uniquement le serveur de CE worktree
			// (l'URL de readiness est propre au worktree). Jamais en CI.
			reuseExistingServer: !process.env.CI,
			// SIGTERM au groupe puis SIGKILL : sans ça Playwright SIGKILLe le shell
			// seul et laisse les enfants `node` tenir les ports entre deux runs.
			gracefulShutdown: { signal: 'SIGTERM', timeout: 1_000 },
			timeout: 120_000
		},
		{
			// Serveur de dev pour les états internes (`#/_states`), disponibles en DEV
			// seulement. La readiness porte aussi l'identité du worktree (plugin de
			// `vite.config.ts`) : jamais le vite d'un autre checkout. `--strictPort`
			// rend le conflit de port explicite au lieu d'en choisir un autre.
			command: `node ./node_modules/vite/bin/vite.js dev --host 127.0.0.1 --port ${DEV_PORT} --strictPort`,
			url: `http://127.0.0.1:${DEV_PORT}/__e2e/dev-ready?worktree=${WORKTREE_IDENTITY}`,
			reuseExistingServer: !process.env.CI,
			gracefulShutdown: { signal: 'SIGTERM', timeout: 1_000 },
			timeout: 120_000
		}
	],
	projects: [
		{
			name: 'chromium',
			use: {
				...devices['Desktop Chrome'],
				// Les suites média naviguent directement vers un lecteur : un navigateur
				// réel refuserait la lecture automatique sans geste utilisateur. Le drapeau
				// modélise « l'utilisateur a déjà cliqué » et aligne les runs locaux sur la CI.
				// Sans lui, 33 tests média échouent en local (currentTime figé à 0).
				//
				// Portée : projet, jamais `use` racine. Les drapeaux Chromium sont passés
				// tels quels à tous les moteurs par Playwright, et WebKit refuse celui-ci
				// (`Cannot parse arguments: Unknown option --autoplay-policy`) : posé au
				// niveau racine, il faisait échouer les 33 cas de la matrice WebKit.
				launchOptions: {
					args: ['--autoplay-policy=no-user-gesture-required']
				}
			}
		}
	]
});

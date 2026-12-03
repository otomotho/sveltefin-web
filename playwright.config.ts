import { defineConfig, devices } from '@playwright/test';

// Ports surchargeables : plusieurs worktrees peuvent tourner en parallèle sur la
// même machine sans se voler les serveurs de test.
const PORT = Number(process.env.PLAYWRIGHT_PORT ?? 4173);
// Serveur de dev : la démonstration `#/_states` n'existe qu'en DEV.
const DEV_PORT = Number(process.env.PLAYWRIGHT_DEV_PORT ?? 4174);

export default defineConfig({
	testDir: './tests/e2e',
	testMatch: '**/*.e2e.ts',
	fullyParallel: true,
	forbidOnly: Boolean(process.env.CI),
	retries: process.env.CI ? 2 : 0,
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
			// Build statique servi par un simple serveur de fichiers : parcours production.
			command: `node ./node_modules/vite/bin/vite.js build && node scripts/relativize-fallback.mjs && node scripts/generate-sw.mjs && rm -rf .e2e-site && mkdir -p .e2e-site/web && cp -R build/. .e2e-site/web/ && python3 -m http.server ${PORT} --directory .e2e-site`,
			url: `http://127.0.0.1:${PORT}/web/`,
			reuseExistingServer: !process.env.CI,
			timeout: 120_000
		},
		{
			// Serveur de dev pour les états internes (`#/_states`), disponibles en DEV seulement.
			command: `node ./node_modules/vite/bin/vite.js dev --host 127.0.0.1 --port ${DEV_PORT} --strictPort`,
			url: `http://127.0.0.1:${DEV_PORT}/web/`,
			reuseExistingServer: !process.env.CI,
			timeout: 120_000
		}
	],
	projects: [
		{
			name: 'chromium',
			use: { ...devices['Desktop Chrome'] }
		}
	]
});

import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;

export default defineConfig({
	testDir: './tests/e2e',
	fullyParallel: true,
	forbidOnly: Boolean(process.env.CI),
	retries: process.env.CI ? 2 : 0,
	reporter: [['list'], ['html', { open: 'never' }]],
	use: {
		baseURL: `http://127.0.0.1:${PORT}/web/`,
		trace: 'on-first-retry'
	},
	webServer: {
		// Le build est monté dans /web, comme dans le conteneur Jellyfin, et servi par un
		// serveur de fichiers statiques : aucun serveur de dev, aucune route SvelteKit.
		command: `npm run build && rm -rf .e2e-site && mkdir -p .e2e-site/web && cp -R build/. .e2e-site/web/ && python3 -m http.server ${PORT} --directory .e2e-site`,
		url: `http://127.0.0.1:${PORT}/web/`,
		reuseExistingServer: !process.env.CI,
		timeout: 120_000
	},
	projects: [
		{
			name: 'chromium',
			use: { ...devices['Desktop Chrome'] }
		}
	]
});

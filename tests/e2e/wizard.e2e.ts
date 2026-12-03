import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

/**
 * Parcours réel de l'assistant sur un serveur Jellyfin **non provisionné**.
 *
 * Le test ne tourne que sur demande : il consomme le serveur (le wizard ne se
 * rejoue pas après `/Startup/Complete`), donc il faut un conteneur jetable neuf.
 *
 * ```sh
 * # sur l'hôte Docker (projet et port distincts)
 * ssh thomo@10.50.20.12 'cd ~/sveltefin-qa-53 && QA_MEDIA_DIR=$HOME/sveltefin-qa-53/media \
 *   QA_PORT=8099 QA_BIND=127.0.0.1 docker compose -p qa-53 -f docker-compose.qa.yml up -d jellyfin'
 * ssh -f -N -L 18099:127.0.0.1:8099 thomo@10.50.20.12
 *
 * WIZARD_E2E_URL=http://127.0.0.1:18099 npx playwright test tests/e2e/wizard.e2e.ts
 * ```
 */
const BASE = process.env.WIZARD_E2E_URL ?? '';
const SCREENSHOTS = 'tests/e2e/visual/wizard';
const SERVER_ID = 'wizard-e2e-server';
const ADMIN = { name: 'admin53', password: 'sveltefin-qa-53' };
const LIBRARY = 'Films QA';

test.skip(!BASE, 'WIZARD_E2E_URL absent : E2E serveur vierge lancé manuellement');

async function seedServer(page: Page): Promise<void> {
	await page.addInitScript(
		([id, base]) => {
			localStorage.setItem(
				'jellyfin_credentials',
				JSON.stringify({
					Servers: [
						{
							Id: id,
							Name: 'Serveur QA',
							ManualAddress: base,
							LastConnectionMode: 2,
							DateLastAccessed: 1
						}
					]
				})
			);
		},
		[SERVER_ID, BASE] as const
	);
}

async function assertNoHorizontalOverflow(page: Page): Promise<void> {
	const overflow = await page.evaluate(
		() => document.documentElement.scrollWidth > document.documentElement.clientWidth
	);
	expect(overflow, 'débordement horizontal').toBe(false);
}

async function snap(page: Page, slug: string): Promise<void> {
	mkdirSync(SCREENSHOTS, { recursive: true });
	await assertNoHorizontalOverflow(page);
	await page.screenshot({ path: `${SCREENSHOTS}/${slug}-1440x900.png` });
	await page.setViewportSize({ width: 390, height: 844 });
	await assertNoHorizontalOverflow(page);
	await page.screenshot({ path: `${SCREENSHOTS}/${slug}-390x844.png` });
	await page.setViewportSize({ width: 1440, height: 900 });
}

test('un serveur vierge est configuré de bout en bout et la bibliothèque apparaît', async ({
	page,
	request
}) => {
	test.setTimeout(180_000);
	const pageErrors: string[] = [];
	const consoleErrors: string[] = [];
	page.on('pageerror', (error) => pageErrors.push(error.message));
	page.on('console', (message) => {
		if (message.type() === 'error') consoleErrors.push(message.text());
	});

	await page.setViewportSize({ width: 1440, height: 900 });
	await seedServer(page);
	await page.goto('/web/#/wizard/start');

	// --- 1. Démarrage : la validation par étape est visible et bloque.
	await expect(page.getByRole('heading', { name: /bienvenue dans jellyfin/i })).toBeVisible();
	await page.getByRole('button', { name: /suivant/i }).click();
	await expect(page.getByRole('alert')).toContainText(/saisissez un nom de serveur/i);
	await snap(page, 'start-erreur');

	await page.getByLabel(/nom du serveur/i).fill('Sveltefin QA 53');
	await page.getByLabel(/langue d.affichage préférée/i).selectOption('fr');
	await snap(page, '01-start');
	await page.getByRole('button', { name: /suivant/i }).click();

	// --- 2. Compte administrateur.
	await expect(page.getByRole('heading', { name: /parlez-nous de vous/i })).toBeVisible();
	await page.getByLabel(/^nom d.utilisateur$/i).fill(ADMIN.name);
	await page.getByLabel(/^mot de passe$/i).fill(ADMIN.password);
	await page.getByLabel(/mot de passe \(confirmation\)/i).fill(ADMIN.password);
	await snap(page, '02-user');
	await page.getByRole('button', { name: /suivant/i }).click();

	// --- 3. Médiathèque : ajout réel, puis la liste la montre.
	await expect(page.getByRole('heading', { name: /configurer vos médiathèques/i })).toBeVisible();
	await page.getByLabel(/nom de la bibliothèque/i).fill(LIBRARY);
	await page.getByLabel(/^chemin$/i).fill('/media/Movies');
	await page.getByLabel(/^type$/i).selectOption('movies');
	await page.getByLabel(/langue des métadonnées/i).selectOption('fr');
	await page.getByRole('button', { name: /ajouter une médiathèque/i }).click();
	await expect(page.getByText(LIBRARY).first()).toBeVisible();
	await snap(page, '03-library');
	await page.getByRole('button', { name: /suivant/i }).click();

	// --- 4. Langue et pays des métadonnées.
	await expect(
		page.getByRole('heading', { name: /langue de métadonnées préférée/i })
	).toBeVisible();
	await page.getByLabel(/^langue$/i).selectOption('fr');
	await page.getByLabel(/pays\/région/i).selectOption('BE');
	await snap(page, '04-settings');
	await page.getByRole('button', { name: /suivant/i }).click();

	// --- 5. Accès distant.
	await expect(page.getByRole('heading', { name: /configurer l.accès à distance/i })).toBeVisible();
	await snap(page, '05-remoteaccess');
	await page.getByRole('button', { name: /suivant/i }).click();

	// --- 6. Fin : POST /Startup/Complete puis écran de connexion.
	await expect(page.getByRole('heading', { name: /vous avez terminé/i })).toBeVisible();
	await snap(page, '06-finish');
	await page.getByRole('button', { name: /^terminer$/i }).click();
	await expect(page.getByRole('heading', { name: /merci de vous identifier/i })).toBeVisible();

	const info = await request.get(`${BASE}/System/Info/Public`);
	expect(info.ok()).toBe(true);
	expect((await info.json()).StartupWizardCompleted).toBe(true);

	// --- La bibliothèque créée est visible après connexion.
	await page.getByLabel(/^utilisateur$/i).fill(ADMIN.name);
	await page.getByLabel(/^mot de passe$/i).fill(ADMIN.password);
	await page.getByRole('button', { name: /se connecter/i }).click();
	await expect(page.getByText(LIBRARY).first()).toBeVisible({ timeout: 30_000 });

	expect(pageErrors, 'erreurs JS de page').toEqual([]);
	expect(consoleErrors, 'erreurs console').toEqual([]);
});

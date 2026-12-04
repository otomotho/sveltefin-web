import { expect, test, type Page } from '@playwright/test';

import { MATRIX_ID, mockDetailsRoutes } from './details';
import { LIST_SAGA_ID, mockListRoutes } from './list';
import { signInWithFixture } from './session';

/**
 * Compatibilité des URLs legacy (issue #70) : les cas qui touchent le rendu.
 *
 * La résolution pure (134 entrées, variantes `.html`/`#!/`, absence de boucle) est
 * couverte par `tests/unit/legacy-routes.test.ts` ; ici on vérifie qu'aucune URL
 * historique ne produit d'écran blanc ou de fallback dans un vrai navigateur.
 */

test.beforeEach(async ({ page }) => {
	await signInWithFixture(page);
});

async function mockPlugins(page: Page): Promise<void> {
	await page.route(/\/Plugins$/, (route) =>
		route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
	);
	await page.route(/\/Packages$/, (route) =>
		route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
	);
	await page.route(/\/Repositories$/, (route) =>
		route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
	);
}

test.describe('URLs legacy — redirections rendues', () => {
	test('redirige l’ancien catalogue de plugins vers la liste', async ({ page }) => {
		await mockPlugins(page);
		await page.goto('/web/#/dashboard/plugins/catalog');

		await expect(page).toHaveURL(/#\/dashboard\/plugins$/);
		await expect(page.getByTestId('route-fallback')).toHaveCount(0);
		await expect(page.getByRole('heading', { level: 1, name: 'Extensions' })).toBeVisible();
	});

	test('redirige un ancien chemin wizard sans .html', async ({ page }) => {
		await page.goto('/web/#/wizardstart');

		await expect(page).toHaveURL(/#\/wizard\/start$/);
		await expect(page.getByTestId('route-fallback')).toHaveCount(0);
		await expect(page.getByTestId('wizard-step')).toHaveAttribute('data-step', 'wizard-start');
	});

	test('rend une fiche legacy .html avec sa query', async ({ page }) => {
		await mockDetailsRoutes(page);
		await page.goto(`/web/#/details.html?id=${MATRIX_ID}`);

		await expect(page).toHaveURL(new RegExp(`#/details\\?id=${MATRIX_ID}$`));
		await expect(page.getByTestId('route-fallback')).toHaveCount(0);
		await expect(page.getByTestId('details-page')).toBeVisible();
	});

	test('rend la file de lecture en .html', async ({ page }) => {
		await page.goto('/web/#/queue.html');

		await expect(page).toHaveURL(/#\/queue$/);
		await expect(page.getByTestId('route-fallback')).toHaveCount(0);
		await expect(page.getByTestId('queue-page')).toBeVisible();
	});

	test('rend une liste legacy .html avec parentId', async ({ page }) => {
		await mockListRoutes(page);
		await page.goto(`/web/#/list.html?parentId=${LIST_SAGA_ID}`);

		await expect(page).toHaveURL(new RegExp(`#/list\\?parentId=${LIST_SAGA_ID}`));
		await expect(page.getByTestId('route-fallback')).toHaveCount(0);
		await expect(page.getByTestId('media-list-page')).toBeVisible();
		await expect(page.getByTestId('media-list-item').first()).toBeVisible();
	});

	test('combine bang redirect, .html et query sur une bibliothèque', async ({ page }) => {
		await page.goto('/web/#!/movies.html?topParentId=demo');

		await expect(page).toHaveURL(/#\/movies\?topParentId=demo$/);
		await expect(page.getByTestId('route-fallback')).toHaveCount(0);
		await expect(page.getByTestId('media-grid-page')).toHaveAttribute('data-route-id', 'movies');
	});

	test('ne rend jamais le fallback pour une URL legacy de la table', async ({ page }) => {
		// Échantillon des quatre familles (session, utilisateur, bibliothèque,
		// dashboard) : la résolution complète est unitaire, ce test vérifie le rendu.
		const samples = [
			'#/login?serverid=demo&url=%23%2Fhome',
			'#/lyrics.html?id=demo',
			'#/movies.html',
			'#/dashboard/logs/server.log'
		] as const;

		for (const sample of samples) {
			await page.goto(`/web/${sample}`);
			await expect(page.getByTestId('route-fallback'), sample).toHaveCount(0);
		}
	});
});

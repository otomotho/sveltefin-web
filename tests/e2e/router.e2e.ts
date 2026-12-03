import { expect, test } from '@playwright/test';

import { signInWithFixture } from './session';

test.beforeEach(async ({ page }) => {
	// Les routes utilisateur (dont #/home) passent par la garde de session (#12).
	await signInWithFixture(page);
});

test.describe('routeur hash', () => {
	test('canonicalise la racine en #/home sans écran blanc', async ({ page }) => {
		await page.goto('/web/');

		await expect(page).toHaveURL(/\/web\/#\/home$/);
		await expect(page.getByTestId('home-page')).toBeVisible();
	});

	test('normalise les bang redirects #!/', async ({ page }) => {
		await page.goto('/web/#!/movies');

		await expect(page).toHaveURL(/#\/movies$/);
		await expect(
			page.getByTestId('media-grid-page').getByRole('heading', { level: 1, name: 'Films' })
		).toBeVisible();
	});

	test('accepte les anciennes URLs .html', async ({ page }) => {
		await page.goto('/web/#/movies.html');

		await expect(page).toHaveURL(/#\/movies$/);
		await expect(page.getByTestId('media-grid-page')).toHaveAttribute('data-route-id', 'movies');
	});

	test('résout une route avec query typée', async ({ page }) => {
		// `#/search` (#27), `#/list` (#30) et `#/video` (#33) sont désormais des
		// écrans réels : la query typée est vérifiée sur une route encore en attente.
		await page.goto('/web/#/lyrics?id=abc');

		const placeholder = page.getByTestId('route-placeholder');
		await expect(placeholder).toHaveAttribute('data-route-id', 'lyrics');
		await expect(placeholder.getByRole('heading', { level: 1 })).toHaveText('Paroles');
		await expect(placeholder.getByText('id=abc')).toBeVisible();
	});

	test('résout une route dashboard imbriquée', async ({ page }) => {
		await page.goto('/web/#/dashboard/users');

		await expect(page.getByTestId('users-page')).toHaveAttribute(
			'data-route-id',
			'dashboard-users'
		);
	});

	test('résout un paramètre de route et le transmet à l’écran', async ({ page }) => {
		// `#/dashboard/logs/:file` est un vrai écran (#62) : on vérifie la résolution
		// réelle et la transmission du paramètre, sans dépendre d'un placeholder.
		await page.route('**/System/Logs/Log**', (route) =>
			route.fulfill({
				status: 200,
				contentType: 'text/plain; charset=utf-8',
				body: '[2026-12-03 04:00:00.000] [INF] prêt\n'
			})
		);

		await page.goto('/web/#/dashboard/logs/server.log');

		await expect(page.getByTestId('log-file-page')).toBeVisible();
		await expect(page.getByRole('heading', { level: 2, name: 'server.log' })).toBeVisible();
	});

	test('résout l’index du dashboard', async ({ page }) => {
		await page.goto('/web/#/dashboard');

		await expect(page.getByTestId('dashboard-page')).toHaveAttribute(
			'data-route-id',
			'dashboard'
		);
		await expect(page.getByRole('heading', { level: 1, name: 'Tableau de bord' })).toBeVisible();
	});

	test('redirige #/wizard vers la première étape', async ({ page }) => {
		await page.goto('/web/#/wizard');

		await expect(page).toHaveURL(/#\/wizard\/start$/);
		await expect(page.getByTestId('wizard-step')).toHaveAttribute('data-step', 'wizard-start');
		await expect(
			page.getByRole('heading', { level: 1, name: /bienvenue dans jellyfin/i })
		).toBeVisible();
	});

	test('affiche un fallback explicite pour une route inconnue', async ({ page }) => {
		await page.goto('/web/#/inconnue');

		await expect(page.getByTestId('route-fallback')).toBeVisible();
		await expect(page.getByRole('heading', { level: 1, name: 'Route introuvable' })).toBeVisible();
		await expect(page.getByTestId('route-fallback').getByText('#/inconnue').first()).toBeVisible();
	});

	test('navigue en arrière et en avant avec le bouton du navigateur', async ({ page }) => {
		await page.goto('/web/#/home');
		await expect(page.getByTestId('home-page')).toBeVisible();

		await page.evaluate(() => {
			window.location.hash = '#/movies';
		});
		await expect(page.getByTestId('media-grid-page')).toHaveAttribute('data-route-id', 'movies');

		await page.evaluate(() => window.history.back());
		await expect(page.getByTestId('home-page')).toBeVisible();

		await page.evaluate(() => window.history.forward());
		await expect(page.getByTestId('media-grid-page')).toHaveAttribute('data-route-id', 'movies');
	});

	test('ne recharge pas le document sur une navigation interne', async ({ page }) => {
		await page.goto('/web/#/movies');
		await expect(page.getByTestId('media-grid-page')).toBeVisible();

		await page.evaluate(() => {
			(window as unknown as { __sveltefinMarker?: string }).__sveltefinMarker = 'kept';
		});

		const documentRequests: string[] = [];
		page.on('request', (request) => {
			if (request.resourceType() === 'document') documentRequests.push(request.url());
		});

		await page
			.getByRole('link', { name: /accueil/i })
			.first()
			.click();

		await expect(page).toHaveURL(/#\/home$/);
		await expect(page.getByTestId('home-page')).toBeVisible();
		expect(
			await page.evaluate(
				() => (window as unknown as { __sveltefinMarker?: string }).__sveltefinMarker
			)
		).toBe('kept');
		expect(documentRequests).toEqual([]);
	});

	test('recharge une URL hashée sans perdre la route', async ({ page }) => {
		await page.goto('/web/#/dashboard/users');
		await expect(page.getByTestId('users-page')).toHaveAttribute(
			'data-route-id',
			'dashboard-users'
		);

		await page.reload();

		await expect(page.getByTestId('users-page')).toHaveAttribute(
			'data-route-id',
			'dashboard-users'
		);
	});

	test('restaure la position de scroll au retour', async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 400 });
		await page.goto('/web/#/home');
		await expect(page.getByTestId('home-page')).toBeVisible();

		await page.evaluate(() => window.scrollTo(0, 300));
		await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);

		await page.evaluate(() => {
			window.location.hash = '#/movies';
		});
		await expect(page.getByTestId('media-grid-page')).toHaveAttribute('data-route-id', 'movies');

		await page.evaluate(() => window.history.back());
		await expect(page.getByTestId('home-page')).toBeVisible();
		await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThanOrEqual(250);
	});
});

import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { mockLyricsRoutes } from './lyrics';
import { mockSearchRoutes } from './search';
import { signInWithFixture } from './session';

test.beforeEach(async ({ page }) => {
	// Les routes utilisateur (dont #/home) passent par la garde de session (#12).
	await signInWithFixture(page);
});

// Le manifeste est la source de vérité des routes : le test en dérive les routes
// paramétrées au lieu de coder un chemin à la main (fragilité corrigée en #162 :
// le test dépendait auparavant d'un placeholder et a cassé à chaque écran livré).
interface ManifestRoute {
	readonly id: string;
	readonly path: string;
}

interface Manifest {
	readonly screens: ManifestRoute[];
	readonly auxiliary: ManifestRoute[];
}

const MANIFEST = JSON.parse(
	readFileSync(join('src', 'lib', 'router', 'routes.manifest.json'), 'utf8')
) as Manifest;
const MANIFEST_ROUTES: readonly ManifestRoute[] = [...MANIFEST.screens, ...MANIFEST.auxiliary];
const PARAMETERIZED_ROUTES = MANIFEST_ROUTES.filter((route) =>
	route.path.split('/').some((segment) => segment.startsWith(':'))
);

/** Construit le chemin concret d'une route du manifeste à partir de ses paramètres. */
function pathFor(id: string, values: Readonly<Record<string, string>>): string {
	const route = PARAMETERIZED_ROUTES.find((candidate) => candidate.id === id);
	if (!route) throw new Error(`route paramétrée absente du manifeste : ${id}`);
	return route.path
		.split('/')
		.map((segment) => (segment.startsWith(':') ? (values[segment.slice(1)] ?? segment) : segment))
		.join('/');
}

interface ParamCover {
	/** Chemin concret dérivé du manifeste (jamais un chemin écrit à la main). */
	readonly path: string;
	/** Réponses serveur nécessaires pour que l'écran affiche son paramètre. */
	readonly mock?: (page: Page) => Promise<void>;
	/** Preuve que le paramètre est arrivé dans l'écran. */
	readonly assert: (page: Page) => Promise<void>;
}

const LOG_FILE = 'routeur.log';
const PLUGIN_ID = 'routeur-plugin-id';
const TASK_ID = 'routeur-task-id';
const TASK_NAME = 'Analyse du routeur';
const USER_ID = 'routeur-user-id';
const USER_NAME = 'Routeur';

const COVERS: Readonly<Record<string, ParamCover>> = {
	'dashboard-logs-file': {
		path: pathFor('dashboard-logs-file', { file: LOG_FILE }),
		mock: async (page) => {
			await page.route('**/System/Logs/Log**', (route) =>
				route.fulfill({
					status: 200,
					contentType: 'text/plain; charset=utf-8',
					body: '[2026-12-03 04:00:00.000] [INF] prêt\n'
				})
			);
		},
		assert: async (page) => {
			await expect(page.getByTestId('log-file-page')).toBeVisible();
			await expect(page.getByRole('heading', { level: 2, name: LOG_FILE })).toBeVisible();
		}
	},
	'dashboard-plugins-plugin': {
		path: pathFor('dashboard-plugins-plugin', { pluginId: PLUGIN_ID }),
		mock: async (page) => {
			// Aucun plugin installé : l'écran affiche l'identifiant reçu en titre,
			// ce qui prouve que le segment `:pluginId` lui a été transmis.
			await page.route(
				(url) => url.pathname === '/Plugins',
				(route) =>
					route.fulfill({
						status: 200,
						contentType: 'application/json',
						body: JSON.stringify([])
					})
			);
		},
		assert: async (page) => {
			await expect(page.locator('#plugin-missing-title')).toHaveText(PLUGIN_ID);
		}
	},
	'dashboard-tasks-task': {
		path: pathFor('dashboard-tasks-task', { id: TASK_ID }),
		mock: async (page) => {
			await page.route(
				(url) => url.pathname === `/ScheduledTasks/${TASK_ID}`,
				(route) =>
					route.fulfill({
						status: 200,
						contentType: 'application/json',
						body: JSON.stringify({
							Name: TASK_NAME,
							Key: 'RouteurTask',
							Id: TASK_ID,
							State: 'Idle',
							Triggers: [],
							LastExecutionResult: null
						})
					})
			);
		},
		assert: async (page) => {
			await expect(page.getByTestId('task-detail')).toBeVisible();
			await expect(page.getByRole('heading', { level: 2, name: TASK_NAME })).toBeVisible();
		}
	},
	'dashboard-users-tab': {
		path: pathFor('dashboard-users-tab', { userId: USER_ID, tab: 'access' }),
		mock: async (page) => {
			const user = {
				Id: USER_ID,
				Name: USER_NAME,
				Policy: { IsAdministrator: true, IsDisabled: false }
			};
			await page.route(
				(url) => url.pathname === `/Users/${USER_ID}`,
				(route) =>
					route.fulfill({
						status: 200,
						contentType: 'application/json',
						body: JSON.stringify(user)
					})
			);
			await page.route(
				(url) => url.pathname === '/Users',
				(route) =>
					route.fulfill({
						status: 200,
						contentType: 'application/json',
						body: JSON.stringify([user])
					})
			);
		},
		assert: async (page) => {
			await expect(page.getByTestId('user-edit-page')).toBeVisible();
			// L'onglet actif prouve que `:userId` *et* `:tab` sont arrivés.
			await expect(page.locator('.tabs a[aria-current="page"]')).toHaveAttribute(
				'href',
				`#/dashboard/users/${USER_ID}/access`
			);
		}
	}
};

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

	test('résout une route avec query typée sur un écran réel', async ({ page }) => {
		// Aucun placeholder : la query typée du manifeste (`?query=`) est vérifiée
		// sur l'écran de recherche livré, qui la transmet à sa requête serveur.
		await mockSearchRoutes(page);
		await page.goto('/web/#/search?query=matrix');

		await expect(page.getByRole('searchbox')).toHaveValue('matrix');
		await expect(page.getByRole('heading', { level: 2, name: 'Films' })).toBeVisible();
	});

	test('résout une route dashboard imbriquée', async ({ page }) => {
		await page.goto('/web/#/dashboard/users');

		await expect(page.getByTestId('users-page')).toHaveAttribute(
			'data-route-id',
			'dashboard-users'
		);
	});

	test('résout chaque route paramétrée du manifeste et lui transmet ses paramètres', async ({
		page
	}) => {
		const uncovered = PARAMETERIZED_ROUTES.filter((route) => !COVERS[route.id]).map(
			(route) => `${route.id} (${route.path})`
		);
		expect(
			uncovered,
			`route(s) paramétrée(s) sans couverture : ${uncovered.join(', ')} — ajouter une entrée à COVERS`
		).toEqual([]);

		for (const route of PARAMETERIZED_ROUTES) {
			const cover = COVERS[route.id];
			if (!cover) continue;
			await cover.mock?.(page);
			await page.goto(`/web/#/${cover.path}`);

			// Une route non résolue rend un placeholder ou le fallback explicite :
			// les deux font échouer ce test, écran par écran.
			await expect(
				page.getByTestId('route-placeholder'),
				`${route.id} : route non résolue (placeholder)`
			).toHaveCount(0);
			await expect(
				page.getByTestId('route-fallback'),
				`${route.id} : route non résolue (fallback)`
			).toHaveCount(0);
			await cover.assert(page);
		}
	});

	test("résout l'index du dashboard", async ({ page }) => {
		await page.goto('/web/#/dashboard');

		await expect(page).toHaveURL(/#\/dashboard$/);
		await expect(page.getByRole('heading', { level: 1, name: 'Tableau de bord' })).toBeVisible();
		// L'index rend le vrai accueil à widgets (#155), plus la page conteneur.
		await expect(page.getByTestId('server-info-widget')).toBeVisible();
		await expect(page.getByTestId('item-counts-widget')).toBeVisible();
	});

	test('résout la route profil utilisateur', async ({ page }) => {
		// `#/userprofile` est une route utilisateur sans paramètre de chemin : elle
		// n'entre pas dans COVERS. Sa résolution est vérifiée ici pour que le
		// manifeste ne la déclare pas livrée sans son écran (#45).
		await page.route(/\/Users\/Me(\?.*)?$/, (route) =>
			route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({
					Id: 'routeur-profile-id',
					Name: 'Routeur Profil',
					Policy: {
						IsAdministrator: false,
						EnableUserPreferenceAccess: true,
						AuthenticationProviderId: 'Default',
						PasswordResetProviderId: 'Default'
					}
				})
			})
		);
		await page.goto('/web/#/userprofile');

		await expect(page.getByTestId('route-placeholder')).toHaveCount(0);
		await expect(page.getByTestId('route-fallback')).toHaveCount(0);
		await expect(page.getByTestId('user-profile-page')).toBeVisible();
		await expect(page.getByRole('heading', { level: 2, name: 'Routeur Profil' })).toBeVisible();
	});

	test('résout la route paroles avec son identifiant', async ({ page }) => {
		// `#/lyrics?id=` n'a pas de paramètre de chemin : elle n'entre pas dans
		// COVERS. Aucune file n'est semée : l'identifiant de la query doit suffire
		// à charger les paroles, sinon le test échoue sur l'état « aucune lecture ».
		const itemId = 'routeur-lyrics-id';
		await mockLyricsRoutes(
			page,
			{
				Metadata: { IsSynced: true },
				Lyrics: [{ Text: 'Ligne du routeur', Start: 0 }]
			},
			{ itemId }
		);

		await page.goto(`/web/#/lyrics?id=${itemId}`);

		await expect(page.getByTestId('route-placeholder')).toHaveCount(0);
		await expect(page.getByTestId('route-fallback')).toHaveCount(0);
		await expect(page.getByTestId('lyrics-page')).toHaveAttribute('data-synced', 'true');
		await expect(
			page.getByRole('button', { name: 'Ligne du routeur' })
		).toHaveAttribute('aria-current', 'true');
	});

	test('résout la route file de lecture', async ({ page }) => {
		// `#/queue` est une route utilisateur sans paramètre : elle est vérifiée
		// ici pour que le manifeste ne la déclare pas livrée sans son écran (#47).
		await page.goto('/web/#/queue');

		await expect(page.getByTestId('route-placeholder')).toHaveCount(0);
		await expect(page.getByTestId('route-fallback')).toHaveCount(0);
		await expect(page.getByTestId('queue-page')).toBeVisible();
		await expect(page.getByRole('heading', { level: 1, name: 'File de lecture' })).toBeVisible();
	});

	test('résout la route auxiliaire d’édition des métadonnées', async ({ page }) => {
		const itemId = 'routeur-metadata-id';
		const item = {
			Id: itemId,
			Name: 'Métadonnées du routeur',
			Type: 'Movie',
			MediaType: 'Video'
		};

		await page.route(
			(url) => url.pathname === `/Items/${itemId}`,
			(route) =>
				route.fulfill({
					status: 200,
					contentType: 'application/json',
					body: JSON.stringify(item)
				})
		);
		await page.route(
			(url) => url.pathname === `/Items/${itemId}/MetadataEditor`,
			(route) =>
				route.fulfill({
					status: 200,
					contentType: 'application/json',
					body: JSON.stringify({ Cultures: [], Countries: [], ParentalRatingOptions: [] })
				})
		);
		await page.route(
			(url) => url.pathname === `/Items/${itemId}/Images`,
			(route) =>
				route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) })
		);
		await page.route(
			(url) => url.pathname === `/Items/${itemId}/RemoteImages/Providers`,
			(route) =>
				route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) })
		);

		await page.goto(`/web/#/metadata?id=${itemId}`);

		// La route auxiliaire est un vrai écran : plus de placeholder.
		await expect(page.getByTestId('route-placeholder')).toHaveCount(0);
		await expect(page.getByTestId('metadata-page')).toBeVisible();
		await expect(
			page.getByRole('heading', { level: 1, name: 'Métadonnées du routeur' })
		).toBeVisible();
	});

	test('redirige #/wizard vers la première étape', async ({ page }) => {
		await page.goto('/web/#/wizard');

		await expect(page).toHaveURL(/#\/wizard\/start$/);
		await expect(page.getByTestId('wizard-step')).toHaveAttribute('data-step', 'wizard-start');
		await expect(
			page.getByRole('heading', { level: 1, name: /bienvenue dans jellyfin/i })
		).toBeVisible();
	});

	test('affiche une 404 utilisateur pour une route inconnue, sans dump d’URL', async ({ page }) => {
		await page.goto('/web/#/inconnue');

		const fallback = page.getByTestId('route-fallback');
		await expect(fallback).toBeVisible();
		await expect(page.getByRole('heading', { level: 1, name: 'Page introuvable' })).toBeVisible();
		await expect(fallback.getByRole('link', { name: /retour à l.accueil/i })).toHaveAttribute(
			'href',
			'#/home'
		);
		// Plus de page de debug : ni hash ni chemin normalisé dans le contenu.
		await expect(fallback).not.toContainText('#/inconnue');
		await expect(fallback).not.toContainText(/hash demandé|chemin normalisé/i);

		// Un seul landmark `main`, et aucune violation axe critique ou sérieuse.
		await expect(page.getByRole('main')).toHaveCount(1);
		const report = await new AxeBuilder({ page })
			.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
			.analyze();
		const blocking = report.violations.filter(
			(violation) => violation.impact === 'critical' || violation.impact === 'serious'
		);
		expect(
			blocking.map((violation) => `${violation.id} ${violation.help}`),
			'violations axe critiques ou sérieuses'
		).toEqual([]);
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

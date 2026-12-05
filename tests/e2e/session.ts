import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
	DEMO_SERVER_ID,
	DEMO_USER_ID,
	librariesResponse,
	latestForView,
	nextUpResponse,
	resumeAudioResponse,
	resumeBookResponse,
	resumeResponse,
	userResponse
} from '../fixtures/api';

const ORIGIN = process.env.E2E_ORIGIN ?? 'http://127.0.0.1:4173';

// Administrateur : les routes dashboard du routeur sont gardées `admin`.
const ADMIN_USER = {
	...userResponse,
	Policy: { ...userResponse.Policy, IsAdministrator: true }
};

const ARTWORK_DIR = join(
	dirname(fileURLToPath(import.meta.url)),
	'..',
	'..',
	'qa',
	'fixtures',
	'artwork',
	'e2e'
);

/**
 * Affiches réelles des fixtures (PNG générés par `qa/fixtures/make-artwork.py`).
 * Elles sont produites par le même générateur que les affiches attachées au
 * serveur QA par `qa/provision.mjs` : la porte visuelle montre de vraies images,
 * jamais un rectangle neutre. Les vues de bibliothèque n'ont pas d'image (icône).
 */
const ARTWORK_BY_ITEM: ReadonlyMap<string, string> = new Map([
	['3f2b1a4c5d6e7f8091a2b3c4d5e6f708', 'dune-part-two.png'],
	['7a6b5c4d3e2f10908172a3b4c5d6e7f8', 'the-matrix.png'],
	['5e4d3c2b1a09182736455463728190a1', 'severance.png'],
	['d1c2b3a495867768594a3b2c1d0e9f8a', 'random-access-memories.png']
]);

/**
 * Réponses de l'accueil de fixtures (mêmes données que les tests unitaires).
 * Les images servies sont les affiches committées, avec un 404 explicite pour
 * un identifiant inconnu (ce qui exerce le repli des cartes).
 */
/**
 * Routes minimales pour qu'un écran après connexion (accueil) se stabilise :
 * préférences d'affichage, utilisateur courant et vues. `HomePage` hydrate
 * `GET /Users/{id}` + `GET /DisplayPreferences/usersettings` avant de résoudre
 * les sections (comme la référence) ; sans ces réponses, l'accueil logge des
 * 404 et les parcours clavier attendent un état qui n'arrive jamais.
 *
 * La route utilisateur cible l'id exact des fixtures : un motif large
 * intercepterait `POST /Users/AuthenticateByName` (route enregistrée avant)
 * et transformerait un mauvais mot de passe en connexion réussie.
 */
export async function mockShellBootstrap(page: Page, origin: string = ORIGIN): Promise<void> {
	await page.route(new RegExp(`/Users/${userResponse.Id}$`), (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(userResponse)
		})
	);
	await page.route(`${origin}/DisplayPreferences/**`, (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({ Id: 'usersettings', CustomPrefs: {}, SortBy: [] })
		})
	);
	await page.route(`${origin}/UserViews**`, (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(librariesResponse)
		})
	);
	await page.route(/\/Users\/[^/]+\/Views$/, (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(librariesResponse)
		})
	);
}

export async function mockHomeRoutes(page: Page, origin: string = ORIGIN): Promise<void> {
	await mockShellBootstrap(page, origin);

	await page.route(`${origin}/UserItems/Resume**`, (route) => {
		const mediaTypes = new URL(route.request().url()).searchParams.getAll('mediaTypes').join(',');

		const body = mediaTypes.includes('Audio')
			? resumeAudioResponse
			: mediaTypes.includes('Book')
				? resumeBookResponse
				: resumeResponse;

		return route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(body)
		});
	});
	await page.route(`${origin}/Shows/NextUp**`, (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(nextUpResponse)
		})
	);
	await page.route(`${origin}/Items/Latest**`, (route) => {
		const parentId = new URL(route.request().url()).searchParams.get('parentId');
		return route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(latestForView(parentId))
		});
	});
	await page.route('**/Images/**', (route) => {
		const itemId = /\/Items\/([^/]+)\/Images\//.exec(new URL(route.request().url()).pathname)?.[1];
		const file = itemId ? ARTWORK_BY_ITEM.get(itemId) : undefined;

		if (!file) return route.fulfill({ status: 404, body: '' });

		return route.fulfill({
			status: 200,
			contentType: 'image/png',
			body: readFileSync(join(ARTWORK_DIR, file))
		});
	});
}

/**
 * Session de fixture pour les écrans authentifiés.
 *
 * Depuis la garde de session (#12), `#/home` et le shell exigent un utilisateur
 * connecté. Le build statique n'a pas de serveur : on sème les credentials de la
 * référence, on répond à `GET /Users/Me` pour que `restore()` aboutisse et on
 * sert les sections de l'accueil depuis les fixtures.
 */
export async function signInWithFixture(page: Page, origin: string = ORIGIN): Promise<void> {
	await signInAs(page, ADMIN_USER, origin);
}

/** Session standard (non admin) : utilisée par la garde du dashboard. */
export async function signInAsStandardUser(page: Page, origin: string = ORIGIN): Promise<void> {
	await signInAs(page, userResponse, origin);
}

async function signInAs(page: Page, user: unknown, origin: string = ORIGIN): Promise<void> {
	await page.route(`${origin}/Users/Me**`, (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(user)
		})
	);
	await mockHomeRoutes(page, origin);

	await page.addInitScript(
		({ serverId, userId, origin }) => {
			localStorage.setItem(
				'jellyfin_credentials',
				JSON.stringify({
					Servers: [
						{
							Id: serverId,
							Name: 'guinness',
							ManualAddress: origin,
							LastConnectionMode: 2,
							DateLastAccessed: 1,
							AccessToken: 'e2e-session-token',
							UserId: userId
						}
					]
				})
			);
		},
		{ serverId: DEMO_SERVER_ID, userId: DEMO_USER_ID, origin }
	);
}

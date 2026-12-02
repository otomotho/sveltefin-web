import type { Page } from '@playwright/test';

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

const ORIGIN = 'http://127.0.0.1:4173';

// Administrateur : les routes dashboard du routeur sont gardées `admin`.
const ADMIN_USER = {
	...userResponse,
	Policy: { ...userResponse.Policy, IsAdministrator: true }
};

const IMAGE_SVG =
	'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 450">' +
	'<rect width="800" height="450" fill="#202020"/>' +
	'<rect x="24" y="24" width="752" height="402" fill="#2b2b2b"/>' +
	'</svg>';

/**
 * Réponses de l'accueil de fixtures (mêmes données que les tests unitaires).
 * Une route d'image rend un SVG neutre : le rendu et la géométrie sont réels,
 * sans dépendre d'un serveur Jellyfin.
 */
export async function mockHomeRoutes(page: Page): Promise<void> {
	await page.route(`${ORIGIN}/UserViews**`, (route) =>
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
	await page.route(`${ORIGIN}/UserItems/Resume**`, (route) => {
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
	await page.route(`${ORIGIN}/Shows/NextUp**`, (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(nextUpResponse)
		})
	);
	await page.route(`${ORIGIN}/Items/Latest**`, (route) => {
		const parentId = new URL(route.request().url()).searchParams.get('parentId');
		return route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(latestForView(parentId))
		});
	});
	await page.route(/\/Items\/[^/]+\/Images\//, (route) =>
		route.fulfill({ status: 200, contentType: 'image/svg+xml', body: IMAGE_SVG })
	);
}

/**
 * Session de fixture pour les écrans authentifiés.
 *
 * Depuis la garde de session (#12), `#/home` et le shell exigent un utilisateur
 * connecté. Le build statique n'a pas de serveur : on sème les credentials de la
 * référence, on répond à `GET /Users/Me` pour que `restore()` aboutisse et on
 * sert les sections de l'accueil depuis les fixtures.
 */
export async function signInWithFixture(page: Page): Promise<void> {
	await page.route(`${ORIGIN}/Users/Me**`, (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(ADMIN_USER)
		})
	);
	await mockHomeRoutes(page);

	await page.addInitScript(
		({ serverId, userId }) => {
			localStorage.setItem(
				'jellyfin_credentials',
				JSON.stringify({
					Servers: [
						{
							Id: serverId,
							Name: 'guinness',
							ManualAddress: 'http://127.0.0.1:4173',
							LastConnectionMode: 2,
							DateLastAccessed: 1,
							AccessToken: 'e2e-session-token',
							UserId: userId
						}
					]
				})
			);
		},
		{ serverId: DEMO_SERVER_ID, userId: DEMO_USER_ID }
	);
}

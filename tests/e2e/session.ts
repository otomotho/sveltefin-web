import type { Page } from '@playwright/test';

import { DEMO_SERVER_ID, DEMO_USER_ID, userResponse } from '../fixtures/api';

const ORIGIN = 'http://127.0.0.1:4173';

// Administrateur : les routes dashboard du routeur sont gardées `admin`.
const ADMIN_USER = {
	...userResponse,
	Policy: { ...userResponse.Policy, IsAdministrator: true }
};

/**
 * Session de fixture pour les écrans authentifiés.
 *
 * Depuis la garde de session (#12), `#/home` et le shell exigent un utilisateur
 * connecté. Le build statique n'a pas de serveur : on sème les credentials de la
 * référence et on répond à `GET /Users/Me` pour que `restore()` aboutisse.
 */
export async function signInWithFixture(page: Page): Promise<void> {
	await page.route(`${ORIGIN}/Users/Me`, (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(ADMIN_USER)
		})
	);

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

import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

import { createHtmlValidator, messagesOf } from '../helpers/html';
import { signInWithFixture } from './session';

const SCREENSHOTS = join('qa', 'visual', 'users');

test.use({ serviceWorkers: 'block' });

const ADMIN_ID = 'admin-1';
const VIEWER_ID = 'viewer-1';
const DISABLED_ID = 'disabled-1';

interface MockUser {
	Id: string;
	Name: string;
	PrimaryImageTag?: string;
	LastActivityDate?: string | null;
	Policy: Record<string, boolean | string>;
}

const USERS: MockUser[] = [
	{
		Id: ADMIN_ID,
		Name: 'Camille',
		PrimaryImageTag: 'tag-admin',
		LastActivityDate: '2026-12-03T10:00:00.0000000Z',
		Policy: { IsAdministrator: true, IsDisabled: false }
	},
	{
		Id: VIEWER_ID,
		Name: 'Léa',
		LastActivityDate: '2026-12-01T08:00:00.0000000Z',
		Policy: { IsAdministrator: false, IsDisabled: false }
	},
	{
		Id: DISABLED_ID,
		Name: 'Marc',
		Policy: { IsAdministrator: false, IsDisabled: true }
	}
];

const MEDIA_FOLDERS = {
	Items: [
		{ Id: 'folder-films', Name: 'Films' },
		{ Id: 'folder-series', Name: 'Séries' }
	],
	TotalRecordCount: 2
};

const CHANNELS = {
	Items: [{ Id: 'channel-news', Name: 'Info' }],
	TotalRecordCount: 1
};

const DEVICES = {
	Items: [{ Id: 'device-tv', Name: 'Salon', AppName: 'Jellyfin TV' }],
	TotalRecordCount: 1
};

const PARENTAL_RATINGS = [
	{ Name: 'Tout public', RatingScore: { score: 0, subScore: 0 } },
	{ Name: '12', RatingScore: { score: 12, subScore: 0 } },
	{ Name: '16', RatingScore: { score: 16, subScore: 0 } }
];

interface UsersMock {
	readonly userBodies: unknown[];
	readonly policyBodies: unknown[];
	readonly passwordBodies: unknown[];
	readonly createdBodies: unknown[];
	readonly deleted: string[];
}

async function mockUsers(page: import('@playwright/test').Page): Promise<UsersMock> {
	const userBodies: unknown[] = [];
	const policyBodies: unknown[] = [];
	const passwordBodies: unknown[] = [];
	const createdBodies: unknown[] = [];
	const deleted: string[] = [];
	const users: MockUser[] = USERS.map((user) => ({ ...user, Policy: { ...user.Policy } }));

	await page.route('**/Users**', async (route) => {
		const request = route.request();
		const path = new URL(request.url()).pathname;
		const method = request.method();

		if (path === '/Users/Me') return route.fallback();

		if (method === 'GET' && path === '/Users') {
			return route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify(users)
			});
		}

		if (method === 'POST' && path === '/Users') {
			userBodies.push(await request.postDataJSON());
			return route.fulfill({ status: 204, body: '' });
		}

		if (method === 'POST' && path === '/Users/New') {
			const body = (await request.postDataJSON()) as { Name: string };
			createdBodies.push(body);
			const created: MockUser = {
				Id: 'created-1',
				Name: body.Name,
				LastActivityDate: null,
				Policy: {
					IsAdministrator: false,
					IsDisabled: false,
					AuthenticationProviderId: 'Default',
					PasswordResetProviderId: 'Default'
				}
			};
			users.push(created);
			return route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify(created)
			});
		}

		if (method === 'POST' && /^\/Users\/[^/]+\/Password$/.test(path)) {
			passwordBodies.push(await request.postDataJSON());
			return route.fulfill({ status: 204, body: '' });
		}

		const policyMatch = /^\/Users\/([^/]+)\/Policy$/.exec(path);
		if (method === 'POST' && policyMatch) {
			policyBodies.push(await request.postDataJSON());
			return route.fulfill({ status: 204, body: '' });
		}

		const userMatch = /^\/Users\/([^/]+)$/.exec(path);
		if (userMatch) {
			const user = users.find((entry) => entry.Id === userMatch[1]);
			if (!user) return route.fulfill({ status: 404, body: '' });

			if (method === 'GET') {
				return route.fulfill({
					status: 200,
					contentType: 'application/json',
					body: JSON.stringify(user)
				});
			}
			if (method === 'DELETE') {
				deleted.push(userMatch[1]!);
				const index = users.indexOf(user);
				if (index >= 0) users.splice(index, 1);
				return route.fulfill({ status: 204, body: '' });
			}
		}

		return route.fallback();
	});

	// Image d'utilisateur : l'admin répond 404 (repli initiales), les autres un SVG.
	await page.route('**/Users/*/Images/Primary**', (route) => {
		const path = new URL(route.request().url()).pathname;

		if (path.startsWith(`/Users/${ADMIN_ID}/`)) {
			return route.fulfill({ status: 404, body: '' });
		}

		return route.fulfill({
			status: 200,
			contentType: 'image/svg+xml',
			body: '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><rect width="96" height="96" fill="#334155"/></svg>'
		});
	});

	await page.route('**/Library/MediaFolders**', (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(MEDIA_FOLDERS)
		})
	);
	await page.route('**/Channels**', (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(CHANNELS)
		})
	);
	await page.route('**/Devices**', (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(DEVICES)
		})
	);
	await page.route('**/Auth/Providers', (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify([{ Id: 'Default', Name: 'Default' }])
		})
	);
	await page.route('**/Auth/PasswordResetProviders', (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify([{ Id: 'Default', Name: 'Default' }])
		})
	);
	await page.route('**/System/Configuration/network', (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({ EnableRemoteAccess: true })
		})
	);
	await page.route('**/Localization/ParentalRatings**', (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(PARENTAL_RATINGS)
		})
	);

	return { userBodies, policyBodies, passwordBodies, createdBodies, deleted };
}

function watchConsole(page: import('@playwright/test').Page) {
	const consoleErrors: string[] = [];
	const pageErrors: string[] = [];

	page.on('console', (message) => {
		if (message.type() !== 'error') return;

		// Avatar 404 volontaire du scénario (repli initiales) : Chromium journalise
		// l'échec réseau de l'image, ce n'est pas une erreur applicative.
		if (/\/Users\/[^/]+\/Images\/Primary/.test(message.location().url)) return;

		consoleErrors.push(message.text());
	});
	page.on('pageerror', (error) => pageErrors.push(error.message));

	return { consoleErrors, pageErrors };
}

async function expectValidHtml(page: import('@playwright/test').Page): Promise<void> {
	const report = await createHtmlValidator({ frameworkShell: true }).validateString(
		await page.content()
	);
	expect(messagesOf(report)).toEqual([]);
	expect(report.valid).toBe(true);
}

test.beforeEach(async ({ page }) => {
	await signInWithFixture(page);
	mkdirSync(SCREENSHOTS, { recursive: true });
});

test.describe('utilisateurs — serveur simulé', () => {
	test('liste, recherche, supprime un compte et protège le dernier administrateur', async ({
		page
	}) => {
		const mock = await mockUsers(page);
		const { consoleErrors, pageErrors } = watchConsole(page);

		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/dashboard/users');

		await expect(page.getByRole('heading', { level: 1, name: 'Utilisateurs' })).toBeVisible();
		await expect(page.getByTestId('user-card')).toHaveCount(3);
		await expect(page.getByText('Administrateur', { exact: true })).toBeVisible();

		// Image 404 : les initiales de l'admin restent visibles.
		const adminInitials = page
			.getByTestId('user-card')
			.filter({ hasText: 'Camille' })
			.getByTestId('user-avatar-initials');
		await expect(adminInitials).toHaveText('C');
		await expect(page.locator('img[src*="admin-1"]')).toHaveCount(0);

		// Les cartes d'une même rangée partagent exactement la même hauteur.
		const cardHeights = await page
			.getByTestId('user-card')
			.evaluateAll((cards) =>
				cards.map((card) => Math.round((card as HTMLElement).getBoundingClientRect().height))
			);
		expect(new Set(cardHeights).size).toBe(1);

		await page.locator('#users-search').fill('léa');
		await expect(page.getByTestId('user-card')).toHaveCount(1);
		await expect(page.getByRole('link', { name: 'Léa' })).toBeVisible();

		await page.locator('#users-search').fill('');
		await expect(page.getByTestId('user-card')).toHaveCount(3);

		// Dernier administrateur : la suppression est désactivée.
		const adminCard = page.getByTestId('user-card').filter({ hasText: 'Camille' });
		await adminCard.getByLabel('Actions pour Camille').click();
		await expect(adminCard.getByRole('button', { name: 'Supprimer' })).toBeDisabled();
		await expect(adminCard.getByText(/dernier administrateur/i)).toBeVisible();

		// Suppression d'un compte standard, après confirmation.
		const viewerCard = page.getByTestId('user-card').filter({ hasText: 'Léa' });
		await viewerCard.getByLabel('Actions pour Léa').click();
		await viewerCard.getByRole('button', { name: 'Supprimer' }).click();

		const dialog = page.getByRole('dialog');
		await expect(dialog).toContainText('Voulez-vous vraiment supprimer cet utilisateur');
		await dialog.getByRole('button', { name: 'Supprimer' }).click();

		await expect.poll(() => mock.deleted).toEqual([VIEWER_ID]);
		await expect(page.getByTestId('user-card')).toHaveCount(2);

		await expectValidHtml(page);
		expect(consoleErrors).toEqual([]);
		expect(pageErrors).toEqual([]);
	});

	test('le badge administrateur ne chevauche pas le menu, aux deux largeurs', async ({ page }) => {
		await mockUsers(page);

		function intersects(
			a: { x: number; y: number; width: number; height: number },
			b: { x: number; y: number; width: number; height: number }
		): boolean {
			return (
				a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
			);
		}

		for (const viewport of [
			{ width: 390, height: 844 },
			{ width: 1440, height: 900 }
		]) {
			await page.setViewportSize(viewport);
			// Une query différente force un rendu neuf entre les deux largeurs.
			await page.goto(`/web/?overlap=${viewport.width}#/dashboard/users`);
			await expect(page.getByTestId('user-card')).toHaveCount(3);

			const card = page.getByTestId('user-card').filter({ hasText: 'Camille' });
			const badgeBox = await card.getByTestId('user-admin-badge').boundingBox();
			const menuBox = await card.getByTestId('user-menu').boundingBox();
			const nameBox = await card.getByRole('link', { name: 'Camille' }).boundingBox();
			const cardBox = await card.boundingBox();

			expect(badgeBox, `badge absent à ${viewport.width}px`).not.toBeNull();
			expect(menuBox, `menu absent à ${viewport.width}px`).not.toBeNull();
			expect(nameBox, `nom absent à ${viewport.width}px`).not.toBeNull();
			expect(cardBox).not.toBeNull();

			expect(
				intersects(badgeBox!, menuBox!),
				`badge et menu se chevauchent à ${viewport.width}px`
			).toBe(false);
			// Le nom reste dans la carte, et le badge tient sur une ligne.
			expect(nameBox!.x + nameBox!.width).toBeLessThanOrEqual(cardBox!.x + cardBox!.width + 1);
			expect(badgeBox!.height).toBeLessThan(30);
		}
	});

	test('crée un utilisateur avec ses accès puis ouvre son profil', async ({ page }) => {
		const mock = await mockUsers(page);

		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/dashboard/users/add');

		await expect(
			page.getByRole('heading', { level: 1, name: 'Ajouter un utilisateur' })
		).toBeVisible();
		await page.locator('#user-name').fill('Nouveau');
		await page.locator('#user-password').fill('secret');

		await page.getByRole('checkbox', { name: 'Films', exact: true }).check();
		await page.getByRole('button', { name: 'Sauvegarder' }).click();

		await expect.poll(() => mock.createdBodies).toEqual([{ Name: 'Nouveau', Password: 'secret' }]);
		await expect.poll(() => mock.policyBodies).toHaveLength(1);
		expect(mock.policyBodies[0]).toMatchObject({
			EnableAllFolders: false,
			EnabledFolders: ['folder-films'],
			EnableAllChannels: false,
			EnabledChannels: []
		});

		await expect(page).toHaveURL(/#\/dashboard\/users\/created-1\/profile$/);
		await expect(page.getByRole('heading', { level: 1, name: 'Nouveau' })).toBeVisible();
	});

	test('le profil enregistre le nom puis la politique complète', async ({ page }) => {
		const mock = await mockUsers(page);

		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto(`/web/#/dashboard/users/${VIEWER_ID}/profile`);

		await expect(page.getByRole('heading', { level: 1, name: 'Léa' })).toBeVisible();
		await page.locator('#profile-name').fill('Léa modifiée');
		await page
			.getByRole('checkbox', { name: 'Autoriser la gestion du serveur à cet utilisateur' })
			.check();
		await page.getByRole('checkbox', { name: 'Autoriser les téléchargements de médias' }).check();
		await page.getByRole('button', { name: 'Sauvegarder' }).click();

		await expect.poll(() => mock.userBodies).toHaveLength(1);
		expect(mock.userBodies[0]).toMatchObject({ Id: VIEWER_ID, Name: 'Léa modifiée' });

		await expect.poll(() => mock.policyBodies).toHaveLength(1);
		expect(mock.policyBodies[0]).toMatchObject({
			IsAdministrator: true,
			EnableContentDownloading: true,
			EnableMediaPlayback: false,
			EnableRemoteAccess: true
		});

		// La référence revient à la liste avec le toast « Paramètres enregistrés ».
		await expect(page).toHaveURL(/#\/dashboard\/users$/);
		await expect(page.getByRole('status')).toContainText('Paramètres enregistrés');
	});

	test('l’onglet accès enregistre dossiers, chaînes et appareils', async ({ page }) => {
		const mock = await mockUsers(page);

		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto(`/web/#/dashboard/users/${VIEWER_ID}/access`);

		await page.getByRole('checkbox', { name: "Activer l'accès à toutes les librairies" }).uncheck();
		await page.getByRole('checkbox', { name: 'Films', exact: true }).check();
		await page.getByRole('checkbox', { name: "Activer l'accès à toutes les chaînes" }).uncheck();
		await page.getByRole('checkbox', { name: 'Info', exact: true }).check();
		await page
			.getByRole('checkbox', { name: "Autoriser l'accès depuis tous les appareils" })
			.uncheck();
		await page.getByRole('checkbox', { name: 'Salon - Jellyfin TV' }).check();
		await page.getByRole('button', { name: 'Sauvegarder' }).click();

		await expect.poll(() => mock.policyBodies).toHaveLength(1);
		expect(mock.policyBodies[0]).toMatchObject({
			EnableAllFolders: false,
			EnabledFolders: ['folder-films'],
			EnableAllChannels: false,
			EnabledChannels: ['channel-news'],
			EnableAllDevices: false,
			EnabledDevices: ['device-tv'],
			BlockedChannels: null,
			BlockedMediaFolders: null
		});
	});

	test('l’onglet parental enregistre note, non classés, tags et horaires', async ({ page }) => {
		const mock = await mockUsers(page);

		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto(`/web/#/dashboard/users/${VIEWER_ID}/parentalcontrol`);

		await page.locator('#max-rating').selectOption('1');
		await page.getByRole('checkbox', { name: 'Films', exact: true }).check();

		const allowed = page.getByRole('region', {
			name: 'Autoriser les objets comportants des étiquettes'
		});
		await allowed.locator('#allowed-tag').fill('famille');
		await allowed.getByRole('button', { name: 'Ajouter' }).click();

		const blocked = page.getByRole('region', { name: 'Bloquer les éléments avec les étiquettes' });
		await blocked.locator('#blocked-tag').fill('horreur');
		await blocked.getByRole('button', { name: 'Ajouter' }).click();

		const schedules = page.getByRole('region', { name: "Programme d'accès" });
		await schedules.locator('#schedule-day').selectOption('Weekday');
		await schedules.locator('#schedule-start').fill('8');
		await schedules.locator('#schedule-end').fill('22');
		await schedules.getByRole('button', { name: 'Ajouter' }).click();

		await page.getByRole('button', { name: 'Sauvegarder' }).click();

		await expect.poll(() => mock.policyBodies).toHaveLength(1);
		expect(mock.policyBodies[0]).toMatchObject({
			MaxParentalRating: 12,
			MaxParentalSubRating: 0,
			BlockUnratedItems: ['Movie'],
			AllowedTags: ['famille'],
			BlockedTags: ['horreur'],
			AccessSchedules: [{ DayOfWeek: 'Weekday', StartHour: 8, EndHour: 22 }]
		});
	});

	test('l’onglet mot de passe valide, sauvegarde et réinitialise', async ({ page }) => {
		const mock = await mockUsers(page);

		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto(`/web/#/dashboard/users/${VIEWER_ID}/password`);

		await page.locator('#new-password').fill('abc');
		await page.locator('#confirm-password').fill('abd');
		await page.getByRole('button', { name: 'Sauvegarder le mot de passe' }).click();
		await expect(page.getByRole('alert')).toContainText('doivent correspondre');
		expect(mock.passwordBodies).toHaveLength(0);

		await page.locator('#current-password').fill('ancien');
		await page.locator('#new-password').fill('nouveau');
		await page.locator('#confirm-password').fill('nouveau');
		await page.getByRole('button', { name: 'Sauvegarder le mot de passe' }).click();

		await expect.poll(() => mock.passwordBodies).toHaveLength(1);
		expect(mock.passwordBodies[0]).toEqual({ CurrentPw: 'ancien', NewPw: 'nouveau' });
		await expect(page.getByRole('status')).toContainText('Mot de passe sauvegardé');

		await page.getByRole('button', { name: 'Réinitialiser le mot de passe' }).click();
		const dialog = page.getByRole('dialog');
		await dialog.getByRole('button', { name: 'Réinitialiser le mot de passe' }).click();

		await expect.poll(() => mock.passwordBodies).toHaveLength(2);
		expect(mock.passwordBodies[1]).toEqual({ ResetPassword: true });
		await expect(page.getByRole('status')).toContainText('a été réinitialisé');
	});

	test('captures de la porte visuelle', async ({ page }) => {
		for (const viewport of [
			{ name: '390x844', width: 390, height: 844 },
			{ name: '1440x900', width: 1440, height: 900 }
		]) {
			await mockUsers(page);
			await page.setViewportSize({ width: viewport.width, height: viewport.height });

			await page.goto(`/web/?capture=${viewport.name}#/dashboard/users`);
			await expect(page.getByTestId('user-card')).toHaveCount(3);
			await page.screenshot({
				path: join(SCREENSHOTS, `liste-${viewport.name}.png`),
				fullPage: true
			});

			await page.goto(`/web/#/dashboard/users/${VIEWER_ID}/profile`);
			await expect(page.locator('#profile-name')).toHaveValue('Léa');
			await page.screenshot({
				path: join(SCREENSHOTS, `profil-${viewport.name}.png`),
				fullPage: true
			});

			await page.goto(`/web/#/dashboard/users/${VIEWER_ID}/parentalcontrol`);
			await expect(page.locator('#max-rating')).toBeVisible();
			await page.screenshot({
				path: join(SCREENSHOTS, `parental-${viewport.name}.png`),
				fullPage: true
			});

			await page.goto('/web/#/dashboard/users/add');
			await expect(page.locator('#user-name')).toBeVisible();
			await page.screenshot({
				path: join(SCREENSHOTS, `ajout-${viewport.name}.png`),
				fullPage: true
			});
		}
	});
});

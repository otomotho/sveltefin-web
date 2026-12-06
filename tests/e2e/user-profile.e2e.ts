import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

import { createHtmlValidator, messagesOf } from '../helpers/html';
import { signInWithFixture } from './session';

const SCREENSHOTS = join('qa', 'visual', 'user-profile');

test.use({ serviceWorkers: 'block' });

const PROFILE_ID = 'profile-e2e-user';

const AVATAR_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400">
	<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
		<stop offset="0" stop-color="#7b5cff"/><stop offset="1" stop-color="#2fd6c3"/>
	</linearGradient></defs>
	<rect width="400" height="400" fill="url(#g)"/>
	<text x="200" y="255" font-family="sans-serif" font-size="200" font-weight="700"
		text-anchor="middle" fill="#ffffff">T</text>
</svg>`;

interface MockUser {
	Id: string;
	Name: string;
	PrimaryImageTag?: string;
	Policy: Record<string, unknown>;
}

interface ProfileMock {
	readonly uploads: number;
	readonly deletes: number;
	readonly passwords: unknown[];
	readonly user: () => MockUser;
}

interface MockOptions {
	readonly image?: boolean;
	readonly preferenceAccess?: boolean;
	readonly passwordStatus?: number;
}

function profileUser(options: MockOptions = {}): MockUser {
	return {
		Id: PROFILE_ID,
		Name: 'Thomas',
		PrimaryImageTag: options.image === false ? undefined : 'tag-avatar-e2e',
		Policy: {
			IsAdministrator: false,
			IsDisabled: false,
			EnableUserPreferenceAccess: options.preferenceAccess !== false,
			AuthenticationProviderId: 'Default',
			PasswordResetProviderId: 'Default'
		}
	};
}

/**
 * Serveur simulé du profil : compte courant, avatar (upload/suppression avec
 * nouveau tag) et mot de passe. Le tag change après chaque écriture d'image :
 * c'est lui qui prouve le cache-busting côté écran.
 */
async function mockProfile(page: Page, options: MockOptions = {}): Promise<ProfileMock> {
	let user = profileUser(options);
	const state = {
		uploads: 0,
		deletes: 0,
		passwords: [] as unknown[]
	};

	await page.route(/\/Users\/Me(\?.*)?$/, (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(user)
		})
	);
	await page.route(new RegExp(`/Users/${PROFILE_ID}(\\?.*)?$`), (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(user)
		})
	);
	await page.route(/\/Users\/[^/]+\/Images\/Primary(\?.*)?$/, async (route) => {
		const method = route.request().method();
		if (method === 'GET') {
			await route.fulfill({ status: 200, contentType: 'image/svg+xml', body: AVATAR_SVG });
			return;
		}
		if (method === 'POST') {
			state.uploads += 1;
			user = { ...user, PrimaryImageTag: 'tag-avatar-uploaded' };
			await route.fulfill({ status: 204 });
			return;
		}

		state.deletes += 1;
		user = { ...user, PrimaryImageTag: undefined };
		await route.fulfill({ status: 204 });
	});
	await page.route(/\/Users\/[^/]+\/Password(\?.*)?$/, async (route) => {
		state.passwords.push(route.request().postDataJSON());
		await route.fulfill({ status: options.passwordStatus ?? 204 });
	});

	return {
		get uploads() {
			return state.uploads;
		},
		get deletes() {
			return state.deletes;
		},
		get passwords() {
			return state.passwords;
		},
		user: () => user
	};
}

async function expectValidHtml(page: Page): Promise<void> {
	const report = await createHtmlValidator({ frameworkShell: true }).validateString(
		await page.content()
	);
	expect(messagesOf(report)).toEqual([]);
	expect(report.valid).toBe(true);
}

/**
 * Capture reproductible : haut de page et aucun focus résiduel (le lien
 * d'évitement ne doit pas apparaître sur l'image).
 */
async function capture(page: Page, path: string): Promise<void> {
	await page.evaluate(() => {
		window.scrollTo(0, 0);
		(document.activeElement as HTMLElement | null)?.blur();
	});
	await page.screenshot({ path, fullPage: true });
}

test.beforeEach(async ({ page }) => {
	await signInWithFixture(page);
	mkdirSync(SCREENSHOTS, { recursive: true });
});

test.describe('profil — serveur simulé', () => {
	test('affiche le nom, l’avatar et le formulaire de mot de passe', async ({ page }) => {
		const consoleErrors: string[] = [];
		const pageErrors: string[] = [];
		page.on('console', (message) => {
			if (message.type() === 'error') consoleErrors.push(message.text());
		});
		page.on('pageerror', (error) => pageErrors.push(error.message));

		await mockProfile(page);
		await page.goto('/web/#/userprofile');

		await expect(page.getByTestId('user-profile-page')).toBeVisible();
		await expect(page.getByRole('heading', { level: 2, name: 'Thomas' })).toBeVisible();
		await expect(page.getByTestId('user-avatar').locator('img')).toHaveAttribute(
			'src',
			/tag=tag-avatar-e2e/
		);
		await expect(page.getByRole('button', { name: "Supprimer l'image" })).toBeVisible();
		await expect(page.getByTestId('user-password-panel')).toBeVisible();
		await expect(page.getByRole('button', { name: 'Sauvegarder le mot de passe' })).toBeVisible();

		expect(consoleErrors).toEqual([]);
		expect(pageErrors).toEqual([]);
		await expectValidHtml(page);
	});

	test('téléverse un avatar et recharge l’image avec le nouveau tag', async ({ page }) => {
		const mock = await mockProfile(page);
		await page.goto('/web/#/userprofile');

		await page.setInputFiles('[data-testid="profile-avatar-input"]', {
			name: 'avatar.png',
			mimeType: 'image/png',
			buffer: Buffer.from(
				'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==',
				'base64'
			)
		});

		await expect.poll(() => mock.uploads).toBe(1);
		await expect(page.getByRole('status')).toHaveText('Image du profil mise à jour.');
		await expect(page.getByTestId('user-avatar').locator('img')).toHaveAttribute(
			'src',
			/tag=tag-avatar-uploaded/
		);
	});

	test('supprime l’avatar après confirmation, repli sur les initiales', async ({ page }) => {
		const mock = await mockProfile(page);
		await page.goto('/web/#/userprofile');

		await page.getByRole('button', { name: "Supprimer l'image" }).click();
		const dialog = page.getByRole('dialog');
		await expect(dialog).toBeVisible();
		await dialog.getByRole('button', { name: "Supprimer l'image" }).click();

		await expect.poll(() => mock.deletes).toBe(1);
		await expect(page.getByTestId('user-avatar').locator('img')).toHaveCount(0);
		await expect(page.getByRole('status')).toHaveText('Image du profil supprimée.');
	});

	test('change le mot de passe, refuse une confirmation différente et affiche l’erreur serveur', async ({
		page
	}) => {
		const mock = await mockProfile(page, { passwordStatus: 401 });
		await page.goto('/web/#/userprofile');

		await page.locator('#current-password').fill('ancien');
		await page.locator('#new-password').fill('abc');
		await page.locator('#confirm-password').fill('abd');
		await page.getByRole('button', { name: 'Sauvegarder le mot de passe' }).click();

		await expect(page.getByRole('alert')).toContainText('doivent correspondre');
		expect(mock.passwords).toHaveLength(0);

		await page.locator('#confirm-password').fill('abc');
		await page.getByRole('button', { name: 'Sauvegarder le mot de passe' }).click();

		await expect.poll(() => mock.passwords).toHaveLength(1);
		expect(mock.passwords[0]).toEqual({ CurrentPw: 'ancien', NewPw: 'abc' });
		await expect(page.getByRole('alert')).toContainText('mot de passe incorrect');
	});

	test('un non-administrateur sans accès aux préférences ne voit ni avatar ni mot de passe', async ({
		page
	}) => {
		await mockProfile(page, { image: false, preferenceAccess: false });
		await page.goto('/web/#/userprofile');

		await expect(page.getByRole('heading', { level: 2, name: 'Thomas' })).toBeVisible();
		await expect(page.getByRole('button', { name: 'Ajouter une image' })).toHaveCount(0);
		await expect(page.getByRole('button', { name: "Supprimer l'image" })).toHaveCount(0);
		await expect(page.getByTestId('user-password-panel')).toContainText('mot de passe');
		await expect(page.getByRole('button', { name: 'Sauvegarder le mot de passe' })).toHaveCount(0);
	});

	test('captures de la porte visuelle', async ({ page }) => {
		for (const viewport of [
			{ name: '390x844', width: 390, height: 844 },
			{ name: '1440x900', width: 1440, height: 900 }
		]) {
			await mockProfile(page);
			await page.setViewportSize({ width: viewport.width, height: viewport.height });

			await page.goto(`/web/?capture=${viewport.name}#/userprofile`);
			await expect(page.getByRole('heading', { level: 2, name: 'Thomas' })).toBeVisible();
			await capture(page, join(SCREENSHOTS, `profil-${viewport.name}.png`));

			await page.setInputFiles('[data-testid="profile-avatar-input"]', {
				name: 'avatar.png',
				mimeType: 'image/png',
				buffer: Buffer.from(
					'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==',
					'base64'
				)
			});
			await expect(page.getByTestId('user-avatar').locator('img')).toHaveAttribute(
				'src',
				/tag=tag-avatar-uploaded/
			);
			await capture(page, join(SCREENSHOTS, `avatar-${viewport.name}.png`));

			// Nouvelle visite : le bandeau « image mise à jour » ne pollue pas l'état d'erreur.
			await page.goto(`/web/?capture=${viewport.name}-erreur#/userprofile`);
			await expect(page.getByRole('heading', { level: 2, name: 'Thomas' })).toBeVisible();
			await page.locator('#new-password').fill('abc');
			await page.locator('#confirm-password').fill('abd');
			await page.getByRole('button', { name: 'Sauvegarder le mot de passe' }).click();
			await expect(page.getByRole('alert')).toContainText('doivent correspondre');
			await capture(page, join(SCREENSHOTS, `mot-de-passe-erreur-${viewport.name}.png`));
		}
	});
});

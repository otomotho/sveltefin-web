import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { createHtmlValidator, messagesOf } from '../helpers/html';
import { signInWithFixture } from './session';

const SCREENSHOTS = join('qa', 'visual', 'branding');
const IMAGE = join('qa', 'fixtures', 'artwork', 'e2e', 'dune-part-two.png');

interface BrandingMock {
	readonly posts: Record<string, unknown>[];
	readonly uploads: { body: string; contentType: string | null }[];
	readonly deletes: number;
}

async function mockBranding(
	page: Page,
	overrides: Record<string, unknown> = {}
): Promise<BrandingMock> {
	let options: Record<string, unknown> = {
		LoginDisclaimer: '',
		CustomCss: '',
		SplashscreenEnabled: true,
		...overrides
	};
	let uploaded = true;
	const posts: Record<string, unknown>[] = [];
	const uploads: { body: string; contentType: string | null }[] = [];
	const deletes = { value: 0 };

	await page.route('**/Branding/Configuration', (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(options)
		})
	);

	await page.route('**/System/Configuration/branding', async (route) => {
		const body = (await route.request().postDataJSON()) as Record<string, unknown>;
		posts.push(body);
		options = body;
		return route.fulfill({ status: 204, body: '' });
	});

	await page.route('**/Branding/Splashscreen**', async (route) => {
		const request = route.request();

		if (request.method() === 'POST') {
			uploads.push({
				body: request.postData() ?? '',
				contentType: request.headers()['content-type'] ?? null
			});
			uploaded = true;
			return route.fulfill({ status: 204, body: '' });
		}

		if (request.method() === 'DELETE') {
			deletes.value += 1;
			uploaded = false;
			return route.fulfill({ status: 204, body: '' });
		}

		if (!uploaded) return route.fulfill({ status: 404, body: '' });

		return route.fulfill({
			status: 200,
			contentType: 'image/png',
			body: readFileSync(IMAGE)
		});
	});

	return {
		posts,
		uploads,
		get deletes() {
			return deletes.value;
		}
	};
}

test.use({ serviceWorkers: 'block' });

test.beforeEach(async ({ page }) => {
	await signInWithFixture(page);
	mkdirSync(SCREENSHOTS, { recursive: true });
});

test.describe('écran image de marque', () => {
	test('affiche la configuration serveur et l’aperçu du splashscreen', async ({ page }) => {
		await mockBranding(page, {
			LoginDisclaimer: 'Bienvenue sur guinness',
			CustomCss: '.login-page { --brand: red; }'
		});

		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/dashboard/branding');

		await expect(page.getByRole('heading', { level: 1, name: 'Slogan' })).toBeVisible();
		await expect(page.getByLabel("Activer l'image de l'écran de démarrage")).toBeChecked();
		await expect(page.getByLabel("Avertissement sur la page d'accueil")).toHaveValue(
			'Bienvenue sur guinness'
		);
		await expect(page.getByLabel('Code CSS personnalisé')).toHaveValue(
			'.login-page { --brand: red; }'
		);
		await expect(page.getByTestId('branding-splashscreen')).toHaveAttribute(
			'src',
			/Branding\/Splashscreen\?t=\d+/
		);
	});

	test('téléverse une image en base64 et rafraîchit l’aperçu', async ({ page }) => {
		const mock = await mockBranding(page);

		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/dashboard/branding');

		await page.getByTestId('branding-file').setInputFiles(IMAGE);

		await expect.poll(() => mock.uploads.length).toBe(1);
		expect(mock.uploads[0]?.contentType).toBe('image/png');
		expect(mock.uploads[0]?.body.length).toBeGreaterThan(0);
		expect(mock.uploads[0]?.body.startsWith('iVBOR')).toBe(true);
		await expect(page.getByTestId('branding-splashscreen')).toBeVisible();
	});

	test('demande confirmation avant de supprimer l’image', async ({ page }) => {
		const mock = await mockBranding(page);

		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/dashboard/branding');

		await page.getByRole('button', { name: "Supprimer l'image personnalisée" }).click();
		await expect(
			page.getByRole('dialog', { name: 'Supprimer l’image de connexion ?' })
		).toBeVisible();

		await page.getByRole('button', { name: 'Annuler' }).click();
		expect(mock.deletes).toBe(0);

		await page.getByRole('button', { name: "Supprimer l'image personnalisée" }).click();
		await page.getByRole('button', { name: 'Supprimer l’image' }).click();

		await expect.poll(() => mock.deletes).toBe(1);
		await expect(page.getByText('Aucune image personnalisée pour le moment.')).toBeVisible();
	});

	test('enregistre l’avis et le CSS sans toucher au splashscreen', async ({ page }) => {
		const mock = await mockBranding(page, { SplashscreenEnabled: false });

		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/dashboard/branding');

		await page.getByLabel("Avertissement sur la page d'accueil").fill('Serveur privé');
		await page.getByLabel('Code CSS personnalisé').fill('.login-page { color: red; }');
		await page.getByRole('button', { name: 'Sauvegarder' }).click();

		await expect(page.getByText('Paramètres enregistrés.')).toBeVisible();
		await expect.poll(() => mock.posts.length).toBe(1);
		expect(mock.posts[0]).toEqual({
			LoginDisclaimer: 'Serveur privé',
			CustomCss: '.login-page { color: red; }',
			SplashscreenEnabled: false
		});
	});

	test('le DOM rendu passe html-validate, sans erreur console ni débordement', async ({ page }) => {
		await mockBranding(page);
		const consoleErrors: string[] = [];
		page.on('console', (message) => {
			if (message.type() === 'error') consoleErrors.push(message.text());
		});

		for (const width of [390, 1440]) {
			await page.setViewportSize({ width, height: 844 });
			await page.goto(`/web/?validation=${width}#/dashboard/branding`);
			await expect(page.getByTestId('branding-splashscreen')).toBeVisible();

			const overflow = await page.evaluate(
				() => document.documentElement.scrollWidth - document.documentElement.clientWidth
			);
			expect(overflow, `débordement à ${width}px`).toBe(0);

			const report = await createHtmlValidator({ frameworkShell: true }).validateString(
				await page.content()
			);
			expect(messagesOf(report)).toEqual([]);
		}

		expect(consoleErrors).toEqual([]);
	});

	test('captures de la porte visuelle', async ({ page }) => {
		for (const viewport of [
			{ name: '390x844', width: 390, height: 844 },
			{ name: '1440x900', width: 1440, height: 900 }
		]) {
			await mockBranding(page, {
				LoginDisclaimer: 'Bienvenue sur guinness',
				CustomCss: '.login-page { --brand: red; }'
			});
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.goto(`/web/?capture=initial-${viewport.name}#/dashboard/branding`);
			await expect(page.getByTestId('branding-splashscreen')).toBeVisible();
			await page.evaluate(() => window.scrollTo(0, 0));
			await page.screenshot({
				path: join(SCREENSHOTS, `initial-${viewport.name}.png`),
				fullPage: true
			});

			await page.getByTestId('branding-file').setInputFiles(IMAGE);
			await expect(page.getByTestId('branding-splashscreen')).toBeVisible();
			await page.evaluate(() => window.scrollTo(0, 0));
			await page.screenshot({
				path: join(SCREENSHOTS, `upload-${viewport.name}.png`),
				fullPage: true
			});

			await page.getByRole('button', { name: "Supprimer l'image personnalisée" }).click();
			await expect(
				page.getByRole('dialog', { name: 'Supprimer l’image de connexion ?' })
			).toBeVisible();
			await page.screenshot({
				path: join(SCREENSHOTS, `suppression-${viewport.name}.png`),
				fullPage: true
			});
		}
	});
});

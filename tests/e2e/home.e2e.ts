import { expect, test } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { messagesOf, createHtmlValidator } from '../helpers/html';
import { signInWithFixture } from './session';

const BUILD_INDEX = 'build/index.html';
const SCREENSHOTS = 'qa/visual/home';

// Depuis la garde de session (#12), l'accueil exige un utilisateur connecté.
test.beforeEach(async ({ page }) => {
	await signInWithFixture(page);
});

test('le build statique se charge sans serveur de dev ni requête externe', async ({ page }) => {
	const consoleErrors: string[] = [];
	const pageErrors: string[] = [];
	const externalRequests: string[] = [];

	page.on('console', (message) => {
		if (message.type() === 'error') consoleErrors.push(message.text());
	});
	page.on('pageerror', (error) => pageErrors.push(error.message));
	page.on('request', (request) => {
		const url = request.url();
		if (!url.startsWith('http://127.0.0.1:4173/')) externalRequests.push(url);
	});

	await page.goto('/web/');

	await expect(page).toHaveTitle(/Sveltefin — Squelette/);
	await expect(
		page.getByRole('heading', { level: 1, name: /squelette prêt pour la parité/i })
	).toBeVisible();

	expect(consoleErrors).toEqual([]);
	expect(pageErrors).toEqual([]);
	expect(externalRequests).toEqual([]);
});

test('le DOM rendu passe html-validate sans erreur', async ({ page }) => {
	await page.goto('/web/');
	await expect(page).toHaveTitle(/Sveltefin — Squelette/);

	const report = await createHtmlValidator({ frameworkShell: true }).validateString(
		await page.content()
	);

	expect(messagesOf(report)).toEqual([]);
	expect(report.valid).toBe(true);
});

test('les assets du fallback sont relatifs', () => {
	const index = readFileSync(BUILD_INDEX, 'utf8');

	expect(index).not.toMatch(/(?:src|href)="\/(?!\/)/);
	expect(index).not.toMatch(/import\("\/_app\//);
	expect(index).toMatch(/href="_app\//);
	expect(index).toMatch(/import\("\.\/_app\//);
});

test('le build se charge sous /web avec zéro asset en 404', async ({ page }) => {
	const failures: string[] = [];
	page.on('response', (response) => {
		if (response.status() >= 400) failures.push(`${response.status()} ${response.url()}`);
	});

	await page.goto('/web/');
	await expect(page).toHaveTitle(/Sveltefin — Squelette/);
	await expect(
		page.getByRole('heading', { level: 1, name: /squelette prêt pour la parité/i })
	).toBeVisible();
	await page.waitForLoadState('networkidle');

	expect(failures).toEqual([]);
});

test('le thème se bascule au clavier et reste focus visible', async ({ page }) => {
	await page.goto('/web/');

	const toggle = page.getByRole('button', { name: /thème/i });
	await expect(toggle).toBeVisible();
	await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

	// Le bandeau précède le bouton dans l'ordre de tabulation : on l'atteint au clavier,
	// pas par programme, pour vérifier le focus visible réel.
	for (let index = 0; index < 12; index += 1) {
		await page.keyboard.press('Tab');
		if (await toggle.evaluate((element) => element === document.activeElement)) break;
	}
	await expect(toggle).toBeFocused();

	await page.keyboard.press('Enter');
	await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
	await expect(toggle).toHaveAccessibleName(/thème sombre/i);
});

test('aucun débordement horizontal aux trois largeurs', async ({ page }) => {
	for (const width of [390, 1440, 1920]) {
		await page.setViewportSize({ width, height: 900 });
		await page.goto('/web/');
		await expect(
			page.getByRole('heading', { level: 1, name: /squelette prêt pour la parité/i })
		).toBeVisible();

		const overflow = await page.evaluate(
			() => document.documentElement.scrollWidth - document.documentElement.clientWidth
		);
		expect(overflow, `débordement à ${width}px`).toBe(0);
	}
});

test.describe('captures de la porte visuelle', () => {
	const viewports = [
		{ name: 'mobile-390x844', width: 390, height: 844 },
		{ name: 'desktop-1440x900', width: 1440, height: 900 },
		{ name: 'tv-1920x1080', width: 1920, height: 1080 }
	];

	mkdirSync(SCREENSHOTS, { recursive: true });

	for (const viewport of viewports) {
		test(`${viewport.name}`, async ({ page }) => {
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.goto('/web/');
			await expect(
				page.getByRole('heading', { level: 1, name: /squelette prêt pour la parité/i })
			).toBeVisible();

			await page.screenshot({ path: `${SCREENSHOTS}/${viewport.name}.png` });
		});
	}

	test('focus-clavier-1440x900', async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/');
		const toggle = page.getByRole('button', { name: /thème/i });
		await expect(toggle).toBeVisible();

		for (let index = 0; index < 12; index += 1) {
			await page.keyboard.press('Tab');
			if (await toggle.evaluate((element) => element === document.activeElement)) break;
		}
		await expect(toggle).toBeFocused();

		await page.screenshot({ path: `${SCREENSHOTS}/focus-clavier-1440x900.png` });
	});
});

import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';

import { createHtmlValidator, messagesOf } from '../helpers/html';
import { mockDetailsRoutes } from './details';
import { signInWithFixture } from './session';

const MATRIX_ID = '7a6b5c4d3e2f10908172a3b4c5d6e7f8';
const SERIES_ID = '5e4d3c2b1a09182736455463728190a1';
const ALBUM_ID = 'd1c2b3a495867768594a3b2c1d0e9f8a';
const SCREENSHOTS = 'qa/visual/details';

function watchConsole(page: import('@playwright/test').Page): {
	consoleErrors: string[];
	pageErrors: string[];
	externalRequests: string[];
} {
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

	return { consoleErrors, pageErrors, externalRequests };
}

// Les images de détails sont servies par le service worker (destination `image`).
test.use({ serviceWorkers: 'block' });

test.beforeEach(async ({ page }) => {
	// Détails d'abord : les routes de l'accueil enregistrées ensuite gagnent pour
	// `/Items/Latest` et les images.
	await mockDetailsRoutes(page);
	await signInWithFixture(page);
});

test('navigation accueil → détails, retour, zéro erreur console', async ({ page }) => {
	const { consoleErrors, pageErrors, externalRequests } = watchConsole(page);

	await page.goto('/web/#/home');
	const matrix = page
		.locator('[data-section-id="resume"]')
		.getByRole('link', { name: /the matrix/i });
	await expect(matrix).toBeVisible();
	await matrix.click();

	await expect(page).toHaveURL(new RegExp(`#/details\\?id=${MATRIX_ID}$`));
	await expect(page.getByTestId('details-page')).toBeVisible();
	await expect(page.getByRole('heading', { level: 1, name: 'The Matrix' })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Reprendre' })).toHaveAttribute(
		'href',
		`#/video?id=${MATRIX_ID}&startPositionTicks=33619200000`
	);
	await expect(page.getByRole('heading', { level: 2, name: 'Bande-annonce' })).toBeVisible();
	await expect(page.getByRole('heading', { name: 'Audio' })).toBeVisible();
	await expect(page.getByRole('heading', { name: 'Chapitres' })).toBeVisible();
	await expect(page.getByRole('heading', { level: 2, name: 'Plus de ce genre' })).toBeVisible();

	await page.getByRole('link', { name: 'Retour' }).click();
	await expect(page).toHaveURL(/#\/home$/);
	await expect(page.getByTestId('home-page')).toBeVisible();

	expect(consoleErrors).toEqual([]);
	expect(pageErrors).toEqual([]);
	expect(externalRequests).toEqual([]);
});

test('le DOM rendu de la page détails passe html-validate', async ({ page }) => {
	await page.goto(`/web/#/details?id=${MATRIX_ID}`);
	await expect(page.getByRole('heading', { level: 1, name: 'The Matrix' })).toBeVisible();
	await expect(page.getByRole('heading', { level: 2, name: 'Plus de ce genre' })).toBeVisible();

	const report = await createHtmlValidator({ frameworkShell: true }).validateString(
		await page.content()
	);

	expect(messagesOf(report)).toEqual([]);
	expect(report.valid).toBe(true);
});

test('le focus clavier atteint les actions et reste visible', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto(`/web/#/details?id=${MATRIX_ID}`);
	await expect(page.getByRole('heading', { level: 1, name: 'The Matrix' })).toBeVisible();

	let focusedText = '';
	for (let index = 0; index < 80; index += 1) {
		await page.keyboard.press('Tab');
		focusedText = await page.evaluate(() => document.activeElement?.textContent?.trim() ?? '');
		if (/favoris/i.test(focusedText)) break;
	}

	expect(focusedText).toMatch(/favoris/i);
	const outline = await page.evaluate(() => {
		const element = document.activeElement;
		if (!element) return { style: 'none', width: '0px' };
		const style = getComputedStyle(element);
		return { style: style.outlineStyle, width: style.outlineWidth };
	});
	expect(outline.style).not.toBe('none');
	expect(outline.width).not.toBe('0px');
});

test('aucun débordement horizontal à 390, 1440 et 1920', async ({ page }) => {
	for (const width of [390, 1440, 1920]) {
		await page.setViewportSize({ width, height: 900 });
		await page.goto(`/web/#/details?id=${MATRIX_ID}`);
		await expect(page.getByRole('heading', { level: 1, name: 'The Matrix' })).toBeVisible();
		await page.waitForLoadState('networkidle');

		const overflow = await page.evaluate(
			() => document.documentElement.scrollWidth - document.documentElement.clientWidth
		);
		expect(overflow, `débordement à ${width}px`).toBe(0);
	}
});

test('deux colonnes ≥ 1024 px : affiche 2:3 à gauche, absente sur mobile', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto(`/web/#/details?id=${MATRIX_ID}`);
	await expect(page.getByRole('heading', { level: 1, name: 'The Matrix' })).toBeVisible();

	const poster = page.getByTestId('details-poster');
	await expect(poster).toBeVisible();
	const geometry = await page.evaluate(() => {
		const element = document.querySelector('[data-testid="details-poster"]');
		const title = document.querySelector('h1');
		if (!(element instanceof HTMLElement) || !(title instanceof HTMLElement)) return null;
		const box = element.getBoundingClientRect();
		return {
			width: Math.round(box.width),
			height: Math.round(box.height),
			posterLeft: Math.round(box.left),
			titleLeft: Math.round(title.getBoundingClientRect().left)
		};
	});
	expect(geometry).not.toBeNull();
	expect(geometry!.width).toBeGreaterThanOrEqual(220);
	expect(geometry!.height / geometry!.width).toBeCloseTo(1.5, 1);
	// L'affiche ouvre la colonne de gauche ; la meta commence à sa droite.
	expect(geometry!.posterLeft).toBeLessThan(geometry!.titleLeft);

	await page.setViewportSize({ width: 390, height: 844 });
	await expect(poster).toHaveCount(0);
});

test('le menu « Plus… » s’ouvre au clavier, se ferme sur Échap et au clic extérieur', async ({
	page
}) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto(`/web/#/details?id=${MATRIX_ID}`);
	await expect(page.getByRole('heading', { level: 1, name: 'The Matrix' })).toBeVisible();

	const more = page.getByTestId('details-more');
	const panel = page.getByTestId('details-more-panel');
	await expect(more).toBeVisible();
	await expect(panel).toBeHidden();

	// Ouverture : Entrée sur le résumé (divulgation native, focus au résumé).
	await more.focus();
	await page.keyboard.press('Enter');
	await expect(panel).toBeVisible();
	const watched = panel.getByRole('button', { name: 'Marquer comme vu' });
	await expect(watched).toBeVisible();

	// Échap referme et rend le focus au résumé, jamais au document.
	await watched.focus();
	await page.keyboard.press('Escape');
	await expect(panel).toBeHidden();
	expect(
		await page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? null)
	).toBe('details-more');

	// Clic extérieur : refermé aussi, sans laisser le panneau flottant.
	await more.click();
	await expect(panel).toBeVisible();
	// Le panneau s'ouvre au-dessus de la barre : cliquer le synopsis, plus bas,
	// garantit un clic réellement hors du panneau.
	await page.getByRole('heading', { level: 2, name: 'Synopsis' }).click();
	await expect(panel).toBeHidden();
});

test('la barre d’actions tient sur une rangée, sans défilement à 390 px', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto(`/web/#/details?id=${MATRIX_ID}`);
	await expect(page.getByRole('heading', { level: 1, name: 'The Matrix' })).toBeVisible();
	await page.waitForLoadState('networkidle');

	const bar = await page.evaluate(() => {
		const element = document.querySelector('[data-testid="details-hero"] .actions');
		if (!(element instanceof HTMLElement)) return null;
		const style = getComputedStyle(element);
		const buttons = [...element.children].map((child) =>
			Math.round(child.getBoundingClientRect().height)
		);
		return {
			scrollWidth: element.scrollWidth,
			clientWidth: element.clientWidth,
			flexWrap: style.flexWrap,
			heights: buttons
		};
	});

	expect(bar).not.toBeNull();
	expect(bar!.scrollWidth).toBe(bar!.clientWidth);
	expect(bar!.flexWrap).toBe('nowrap');
	// Cibles tactiles : 44 px minimum sur chaque contrôle de la rangée.
	for (const height of bar!.heights) expect(height).toBeGreaterThanOrEqual(44);
});

test.describe('porte visuelle', () => {
	mkdirSync(SCREENSHOTS, { recursive: true });

	const captures = [
		{ name: 'film-1440x900', width: 1440, height: 900, id: MATRIX_ID, heading: 'The Matrix' },
		{ name: 'film-390x844', width: 390, height: 844, id: MATRIX_ID, heading: 'The Matrix' },
		{ name: 'serie-1440x900', width: 1440, height: 900, id: SERIES_ID, heading: 'Severance' },
		{ name: 'serie-390x844', width: 390, height: 844, id: SERIES_ID, heading: 'Severance' },
		{
			name: 'album-1440x900',
			width: 1440,
			height: 900,
			id: ALBUM_ID,
			heading: 'Random Access Memories'
		},
		{
			name: 'album-390x844',
			width: 390,
			height: 844,
			id: ALBUM_ID,
			heading: 'Random Access Memories'
		}
	];

	for (const capture of captures) {
		test(`capture ${capture.name}`, async ({ page }) => {
			await page.setViewportSize({ width: capture.width, height: capture.height });
			await page.goto(`/web/#/details?id=${capture.id}`);
			await expect(page.getByRole('heading', { level: 1, name: capture.heading })).toBeVisible();
			await page.waitForLoadState('networkidle');
			await page.waitForTimeout(200);

			await page.screenshot({ path: `${SCREENSHOTS}/${capture.name}.png` });
		});
	}

	test('capture film thème clair 1440x900', async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.addInitScript(() => localStorage.setItem('appTheme', 'light'));
		await page.goto(`/web/#/details?id=${MATRIX_ID}`);
		await expect(page.getByRole('heading', { level: 1, name: 'The Matrix' })).toBeVisible();
		await page.waitForLoadState('networkidle');
		await page.waitForTimeout(200);

		await page.screenshot({ path: `${SCREENSHOTS}/film-clair-1440x900.png` });
	});

	test('capture erreur 1440x900', async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/details?id=missing');
		await expect(page.getByRole('alert')).toBeVisible();

		await page.screenshot({ path: `${SCREENSHOTS}/erreur-1440x900.png` });
	});

	test('capture focus clavier 1440x900', async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto(`/web/#/details?id=${MATRIX_ID}`);
		await expect(page.getByRole('heading', { level: 1, name: 'The Matrix' })).toBeVisible();

		for (let index = 0; index < 80; index += 1) {
			await page.keyboard.press('Tab');
			const focused = await page.evaluate(() => document.activeElement?.textContent?.trim() ?? '');
			if (/favoris/i.test(focused)) break;
		}

		await page.screenshot({ path: `${SCREENSHOTS}/focus-clavier-1440x900.png` });
	});
});

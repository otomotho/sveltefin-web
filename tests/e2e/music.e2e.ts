import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';

import { createHtmlValidator, messagesOf } from '../helpers/html';
import { mockDetailsRoutes } from './details';
import {
	MUSIC_ALBUM_ID,
	MUSIC_ARTIST_ID,
	MUSIC_TRACK_ID,
	mockMusicRoutes
} from './music';
import { signInWithFixture } from './session';

const SCREENSHOTS = 'test-results/visual/music';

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

// Les pochettes passent par le service worker en production : on le bloque pour
// laisser `page.route` servir les fixtures (même choix que films et détails).
test.use({ serviceWorkers: 'block' });

test.beforeEach(async ({ page }) => {
	await mockDetailsRoutes(page);
	await signInWithFixture(page);
	await mockMusicRoutes(page);
});

test('Albums → album → piste, zéro erreur console', async ({ page }) => {
	const { consoleErrors, pageErrors, externalRequests } = watchConsole(page);

	await page.goto('/web/#/music');
	await expect(page.getByRole('heading', { level: 1, name: 'Musiques' })).toBeVisible();
	await expect(page.getByRole('tab', { name: 'Albums', exact: true })).toHaveAttribute(
		'aria-selected',
		'true'
	);

	const albumCard = page.getByTestId('media-grid-item').first().getByRole('link');
	await expect(albumCard).toHaveAttribute('href', `#/details?id=${MUSIC_ALBUM_ID}`);
	await albumCard.click();

	await expect(page).toHaveURL(new RegExp(`#/details\\?id=${MUSIC_ALBUM_ID}$`));
	await expect(
		page.getByRole('heading', { level: 1, name: 'Random Access Memories' })
	).toBeVisible();
	await expect(page.getByRole('heading', { level: 2, name: 'Pistes' })).toBeVisible();
	await expect(page.getByRole('link', { name: /Give Life Back to Music/ })).toHaveAttribute(
		'href',
		`#/video?id=${MUSIC_TRACK_ID}`
	);

	expect(consoleErrors).toEqual([]);
	expect(pageErrors).toEqual([]);
	expect(externalRequests).toEqual([]);
});

test('Artistes → artiste → album → piste', async ({ page }) => {
	const { consoleErrors, pageErrors, externalRequests } = watchConsole(page);

	await page.goto('/web/#/music');
	await expect(page.getByTestId('media-grid-item').first()).toBeVisible();
	await page.getByRole('tab', { name: "Artistes d'albums", exact: true }).click();

	const artistCard = page.getByTestId('media-grid-item').first().getByRole('link');
	await expect(artistCard).toHaveAttribute('href', `#/details?id=${MUSIC_ARTIST_ID}`);
	await artistCard.click();

	await expect(
		page.getByRole('heading', { level: 1, name: 'Daft Punk' })
	).toBeVisible();
	const albumLink = page.getByRole('link', { name: /Random Access Memories/ });
	await expect(albumLink).toHaveAttribute('href', `#/details?id=${MUSIC_ALBUM_ID}`);
	await albumLink.click();

	await expect(page.getByRole('heading', { level: 2, name: 'Pistes' })).toBeVisible();
	await expect(page.getByRole('link', { name: /Give Life Back to Music/ })).toHaveAttribute(
		'href',
		`#/video?id=${MUSIC_TRACK_ID}`
	);

	expect(consoleErrors).toEqual([]);
	expect(pageErrors).toEqual([]);
	expect(externalRequests).toEqual([]);
});

test('les quatre onglets rendent leurs données et passent html-validate', async ({ page }) => {
	const tabs = [
		{ name: 'Albums', marker: 'media-grid-item' },
		{ name: "Artistes d'albums", marker: 'media-grid-item' },
		{ name: 'Chansons', marker: 'music-song' },
		{ name: 'Genres', marker: 'music-genre' }
	];

	for (const tab of tabs) {
		await page.goto('/web/#/music');
		await page.getByRole('tab', { name: tab.name, exact: true }).click();
		await expect(page.getByTestId(tab.marker).first()).toBeVisible();

		const report = await createHtmlValidator({ frameworkShell: true }).validateString(
			await page.content()
		);
		expect(messagesOf(report), tab.name).toEqual([]);
		expect(report.valid, tab.name).toBe(true);
	}
});

test('les actions de file préparent les IDs sans erreur console', async ({ page }) => {
	await page.goto('/web/#/music');
	await expect(page.getByTestId('media-grid-item').first()).toBeVisible();

	await page.getByRole('button', { name: 'Tout lire' }).click();
	await expect(page.getByText(/File de lecture prête/)).toBeVisible();

	await page.getByRole('tab', { name: 'Chansons', exact: true }).click();
	await expect(page.getByTestId('music-song').first()).toBeVisible();
	await page.getByRole('button', { name: 'Lecture aléatoire' }).click();
	await expect(page.getByText(/File de lecture prête/)).toBeVisible();
});

test('le focus clavier atteint les onglets et reste visible', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/web/#/music');
	await expect(page.getByRole('heading', { level: 1, name: 'Musiques' })).toBeVisible();

	let focused: { role: string | null; outline: string; width: string } | null = null;
	for (let index = 0; index < 60; index += 1) {
		await page.keyboard.press('Tab');
		focused = await page.evaluate(() => {
			const element = document.activeElement as HTMLElement | null;
			if (!element) return { role: null, outline: 'none', width: '0px' };
			const style = getComputedStyle(element);
			return {
				role: element.getAttribute('role'),
				outline: style.outlineStyle,
				width: style.outlineWidth
			};
		});
		if (focused.role === 'tab') break;
	}

	expect(focused?.role).toBe('tab');
	expect(focused?.outline).not.toBe('none');
	expect(focused?.width).not.toBe('0px');
});

test('aucun débordement horizontal à 390, 1440 et 1920', async ({ page }) => {
	const tabs = ['Albums', "Artistes d'albums", 'Chansons', 'Genres'];

	for (const width of [390, 1440, 1920]) {
		await page.setViewportSize({ width, height: 900 });
		for (const tab of tabs) {
			await page.goto('/web/#/music');
			await page.getByRole('tab', { name: tab, exact: true }).click();
			await expect(page.getByRole('tab', { name: tab, exact: true })).toHaveAttribute(
				'aria-selected',
				'true'
			);
			await page.waitForLoadState('networkidle');

			const overflow = await page.evaluate(
				() => document.documentElement.scrollWidth - document.documentElement.clientWidth
			);
			expect(overflow, `${tab} à ${width}px`).toBe(0);
		}
	}
});

test.describe('porte visuelle', () => {
	mkdirSync(SCREENSHOTS, { recursive: true });

	const viewports = [
		{ name: '390x844', width: 390, height: 844 },
		{ name: '1440x900', width: 1440, height: 900 }
	];
	const tabs = [
		{ name: 'albums', label: 'Albums', marker: 'media-grid-item' },
		{ name: 'artistes', label: "Artistes d'albums", marker: 'media-grid-item' },
		{ name: 'morceaux', label: 'Chansons', marker: 'music-song' },
		{ name: 'genres', label: 'Genres', marker: 'music-genre' }
	];

	for (const tab of tabs) {
		for (const viewport of viewports) {
			test(`chargé ${tab.name} ${viewport.name}`, async ({ page }) => {
				await page.setViewportSize({ width: viewport.width, height: viewport.height });
				await page.goto('/web/#/music');
				await page.getByRole('tab', { name: tab.label, exact: true }).click();
				await expect(page.getByTestId(tab.marker).first()).toBeVisible();
				await page.waitForLoadState('networkidle');
				await page.waitForTimeout(200);

				await page.screenshot({
					path: `${SCREENSHOTS}/${tab.name}-${viewport.name}.png`
				});
			});
		}
	}

	test('chargé albums 1920x1080', async ({ page }) => {
		await page.setViewportSize({ width: 1920, height: 1080 });
		await page.goto('/web/#/music');
		await expect(page.getByTestId('media-grid-item').first()).toBeVisible();
		await page.waitForLoadState('networkidle');
		await page.waitForTimeout(200);

		await page.screenshot({ path: `${SCREENSHOTS}/albums-1920x1080.png` });
	});

	test('focus clavier 1440x900', async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/music');
		await expect(page.getByTestId('media-grid-item').first()).toBeVisible();

		for (let index = 0; index < 60; index += 1) {
			await page.keyboard.press('Tab');
			const role = await page.evaluate(() =>
				(document.activeElement as HTMLElement | null)?.getAttribute('role')
			);
			if (role === 'tab') break;
		}

		await page.screenshot({ path: `${SCREENSHOTS}/focus-clavier-1440x900.png` });
	});

	test('vide albums 390x844', async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 844 });
		await page.route((url) => url.pathname === '/Items', (route) =>
			route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({ Items: [], TotalRecordCount: 0, StartIndex: 0 })
			})
		);

		await page.goto('/web/#/music');
		await expect(
			page.getByRole('heading', {
				level: 2,
				name: "Aucun article n'est actuellement disponible."
			})
		).toBeVisible();
		await page.screenshot({ path: `${SCREENSHOTS}/albums-vide-390x844.png` });
	});
});

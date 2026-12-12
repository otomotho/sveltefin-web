import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';

import { createHtmlValidator, messagesOf } from '../helpers/html';
import { mockDetailsRoutes } from './details';
import { MIXED_PLAYLIST_ID, mockEmptyPlaylists, mockPlaylistsRoutes } from './playlists';
import { signInWithFixture } from './session';

const SCREENSHOTS = 'qa/visual/playlists';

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

test.use({ serviceWorkers: 'block' });

test.beforeEach(async ({ page }) => {
	await mockDetailsRoutes(page);
	await signInWithFixture(page);
	await mockPlaylistsRoutes(page);
});

test('liste → détail → retour, ordre exact et lecture indexée', async ({ page }) => {
	const { consoleErrors, pageErrors, externalRequests } = watchConsole(page);
	const listRequests: URL[] = [];
	page.on('request', (request) => {
		const url = new URL(request.url());
		if (url.pathname === '/Items') listRequests.push(url);
	});

	await page.goto('/web/#/playlists');
	await expect(page.getByRole('heading', { level: 1, name: 'Listes de lecture' })).toBeVisible();

	const cards = page.getByTestId('media-grid-item');
	await expect(cards).toHaveCount(3);
	await expect(cards.first().getByRole('link')).toHaveAttribute(
		'href',
		`#/details?id=${MIXED_PLAYLIST_ID}`
	);

	const listRequest = listRequests.find((url) =>
		url.searchParams.getAll('includeItemTypes').includes('Playlist')
	);
	expect(listRequest?.searchParams.get('recursive')).toBe('true');
	expect(listRequest?.searchParams.getAll('includeItemTypes')).toEqual(['Playlist']);

	await cards.first().getByRole('link').click();
	await expect(page).toHaveURL(new RegExp(`#/details\\?id=${MIXED_PLAYLIST_ID}$`));
	await expect(page.getByRole('heading', { level: 1, name: 'Soirée mixte' })).toBeVisible();
	await expect(page.getByRole('heading', { level: 2, name: 'Éléments' })).toBeVisible();

	// Actions par type (itemHelper.canMarkPlayed) : favori oui (dans le menu
	// « Plus… » pour une playlist), « vu » non, et pas de bloc synopsis.
	await page.getByTestId('details-more').click();
	await expect(page.getByRole('button', { name: 'Ajouter aux favoris' })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Marquer comme vu' })).toHaveCount(0);
	await expect(page.getByRole('heading', { name: 'Synopsis' })).toHaveCount(0);

	const rows = page.getByTestId('playlist-item');
	await expect(rows).toHaveCount(3);
	await expect(rows.locator('.playlist-title')).toHaveText(['Zulu', 'Alpha', 'Mike']);

	// Lecture depuis le troisième élément : la file démarre à l'index 2.
	await rows.nth(2).getByRole('button', { name: "Tout lire à partir d'ici" }).click();
	await expect(page.getByTestId('playlist-queue-message')).toHaveAttribute('data-start-index', '2');
	await expect(page.getByTestId('playlist-queue-message')).toContainText('3 éléments');

	await page.goBack();
	await expect(page).toHaveURL(/#\/playlists$/);
	await expect(page.getByTestId('media-grid')).toBeVisible();

	expect(consoleErrors).toEqual([]);
	expect(pageErrors).toEqual([]);
	expect(externalRequests).toEqual([]);
});

test('le DOM rendu passe html-validate sur la liste et le détail', async ({ page }) => {
	await page.goto('/web/#/playlists');
	await expect(page.getByTestId('media-grid-item').first()).toBeVisible();

	let report = await createHtmlValidator({ frameworkShell: true }).validateString(
		await page.content()
	);
	expect(messagesOf(report), '#/playlists').toEqual([]);
	expect(report.valid, '#/playlists').toBe(true);

	await page.getByTestId('media-grid-item').first().getByRole('link').click();
	await expect(page.getByTestId('playlist-item').first()).toBeVisible();

	report = await createHtmlValidator({ frameworkShell: true }).validateString(await page.content());
	expect(messagesOf(report), '#/details?id=playlist').toEqual([]);
	expect(report.valid, '#/details?id=playlist').toBe(true);
});

test('aucun débordement horizontal à 390, 1440 et 1920', async ({ page }) => {
	for (const width of [390, 1440, 1920]) {
		await page.setViewportSize({ width, height: 900 });
		await page.goto('/web/#/playlists');
		await expect(page.getByTestId('media-grid-item').first()).toBeVisible();

		const listOverflow = await page.evaluate(
			() => document.documentElement.scrollWidth - document.documentElement.clientWidth
		);
		expect(listOverflow, `liste à ${width}px`).toBe(0);

		await page.getByTestId('media-grid-item').first().getByRole('link').click();
		await expect(page.getByTestId('playlist-item').first()).toBeVisible();

		const detailOverflow = await page.evaluate(
			() => document.documentElement.scrollWidth - document.documentElement.clientWidth
		);
		expect(detailOverflow, `détail à ${width}px`).toBe(0);
	}
});

test('le focus clavier atteint une carte puis la lecture, focus visible', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/web/#/playlists');
	await expect(page.getByTestId('media-grid-item').first()).toBeVisible();

	let focused = { href: '', outline: '', width: '0px' };
	for (let index = 0; index < 140; index += 1) {
		await page.keyboard.press('Tab');
		focused = await page.evaluate(() => {
			const element = document.activeElement as HTMLElement | null;
			if (!element) return { href: '', outline: 'none', width: '0px' };
			const style = getComputedStyle(element);
			return {
				href: element.getAttribute('href') ?? '',
				outline: style.outlineStyle,
				width: style.outlineWidth
			};
		});
		if (focused.href.includes('#/details?id=')) break;
	}

	expect(focused.href).toContain('#/details?id=');
	expect(focused.outline).not.toBe('none');
	expect(focused.width).not.toBe('0px');
});

test.describe('porte visuelle', () => {
	mkdirSync(SCREENSHOTS, { recursive: true });

	const viewports = [
		{ name: '390x844', width: 390, height: 844 },
		{ name: '1440x900', width: 1440, height: 900 }
	];

	for (const viewport of viewports) {
		test(`liste ${viewport.name}`, async ({ page }) => {
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.goto('/web/#/playlists');
			await expect(page.getByTestId('media-grid-item').first()).toBeVisible();
			await page.screenshot({ path: `${SCREENSHOTS}/liste-${viewport.name}.png` });
		});

		test(`détail ${viewport.name}`, async ({ page }) => {
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.goto(`/web/#/details?id=${MIXED_PLAYLIST_ID}`);
			await expect(page.getByTestId('playlist-item').first()).toBeVisible();
			await page.screenshot({ path: `${SCREENSHOTS}/detail-${viewport.name}.png` });
		});

		test(`liste vide ${viewport.name}`, async ({ page }) => {
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await mockEmptyPlaylists(page);
			await page.goto('/web/#/playlists');
			await expect(page.getByText("Aucun article n'est actuellement disponible.")).toBeVisible();
			await page.screenshot({ path: `${SCREENSHOTS}/vide-${viewport.name}.png` });
		});
	}

	test('focus clavier 1440x900', async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto(`/web/#/details?id=${MIXED_PLAYLIST_ID}`);
		await expect(page.getByTestId('playlist-item').first()).toBeVisible();

		const button = page
			.getByTestId('playlist-item')
			.first()
			.getByRole('button', { name: "Tout lire à partir d'ici" });
		await button.focus();
		await expect(button).toBeFocused();
		await page.screenshot({ path: `${SCREENSHOTS}/focus-clavier-1440x900.png` });
	});
});

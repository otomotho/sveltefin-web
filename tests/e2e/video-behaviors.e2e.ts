import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

import { DEMO_USER_ID, userResponse } from '../fixtures/api';
import { mockDetailsRoutes } from './details';
import { signInWithFixture } from './session';
import {
	ACCESS_ITEM_ID,
	DIRECT_ITEM_ID,
	STILL_WATCHING_ITEM_ID,
	mockVideoRoutes
} from './video';

const SCREENSHOTS = 'qa/visual/behaviors';

const VIEWPORTS = [
	{ name: '390x844', width: 390, height: 844 },
	{ name: '1440x900', width: 1440, height: 900 }
] as const;

test.use({
	serviceWorkers: 'block',
	launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] }
});

// Permet de lancer ce fichier sur une instance dédiée quand un autre worktree
// occupe 4173 (le défaut reste celui de `signInWithFixture`).
const E2E_ORIGIN = process.env.PW_ORIGIN;

test.beforeEach(async ({ page }) => {
	await mockDetailsRoutes(page);
	await signInWithFixture(page, E2E_ORIGIN);
	await mockVideoRoutes(page);
});

async function setScreensaverTime(page: Page, seconds: number): Promise<void> {
	await page.addInitScript(
		({ userId, seconds }) => {
			localStorage.setItem(`${userId}-screensaverTime`, String(seconds));
		},
		{ userId: DEMO_USER_ID, seconds }
	);
}

/** Items de fond servis au diaporama : les affiches existantes des fixtures. */
async function mockScreensaverBackdrops(page: Page): Promise<void> {
	await page.route(
		(url) =>
			url.pathname === '/Items' &&
			new URLSearchParams(url.search).getAll('imageTypes').includes('Backdrop'),
		(route) =>
			route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({
					Items: [
						{
							Id: DIRECT_ITEM_ID,
							Name: 'The Matrix',
							Type: 'Movie',
							MediaType: 'Video',
							BackdropImageTags: ['backdrop-matrix']
						},
						{
							Id: '3f2b1a4c5d6e7f8091a2b3c4d5e6f708',
							Name: 'Dune: Part Two',
							Type: 'Movie',
							MediaType: 'Video',
							BackdropImageTags: ['backdrop-dune']
						}
					],
					TotalRecordCount: 2,
					StartIndex: 0
				})
			})
	);
}

async function waitForBackdropImage(page: Page): Promise<void> {
	const image = page.getByTestId('screensaver-image');
	await expect(image).toBeVisible();
	await expect
		.poll(() =>
			image.evaluate((element) => (element as HTMLImageElement).naturalWidth)
		)
		.toBeGreaterThan(0);
}

for (const viewport of VIEWPORTS) {
	test(`écran de veille backdrop ${viewport.name}, réveil souris et clavier`, async ({ page }) => {
		await page.setViewportSize({ width: viewport.width, height: viewport.height });
		await setScreensaverTime(page, 1);
		await mockScreensaverBackdrops(page);

		await page.goto('/web/#/home');
		await expect(page.getByTestId('screensaver')).toBeVisible({ timeout: 8000 });
		await waitForBackdropImage(page);
		await expect(page.getByTestId('screensaver-title')).not.toBeEmpty();

		await page.waitForTimeout(250);
		mkdirSync(SCREENSHOTS, { recursive: true });
		await page.screenshot({ path: `${SCREENSHOTS}/screensaver-${viewport.name}.png` });

		// Toute entrée réveille, y compris un simple mouvement de souris
		// (screensavermanager.js:64-76 : `mousemove` capture).
		await page.mouse.move(24, 24);
		await page.mouse.move(48, 48);
		await expect(page.getByTestId('screensaver')).toHaveCount(0);

		// Le clavier réveille aussi.
		await page.waitForTimeout(6000);
		await expect(page.getByTestId('screensaver')).toBeVisible({ timeout: 8000 });
		await page.keyboard.press('a');
		await expect(page.getByTestId('screensaver')).toHaveCount(0);
	});
}

test('écran de veille logo quand aucun utilisateur n’est connecté', async ({ page }) => {
	await page.addInitScript(() => {
		localStorage.clear();
		localStorage.setItem('screensaverTime', '1');
		localStorage.setItem('screensaver', 'logoscreensaver');
	});

	await page.goto('/web/#/home');
	await expect(page.getByTestId('screensaver-logo')).toBeVisible({ timeout: 8000 });
	await expect(page.getByTestId('screensaver')).toHaveAttribute('data-variant', 'logo');
});

test('aucun écran de veille pendant une lecture vidéo active', async ({ page }) => {
	await setScreensaverTime(page, 1);
	await mockScreensaverBackdrops(page);

	await page.goto(`/web/#/video?id=${DIRECT_ITEM_ID}`);
	const media = page.getByTestId('direct-media');
	await expect(media).toBeVisible();
	await expect
		.poll(() => media.evaluate((element) => (element as HTMLMediaElement).currentTime))
		.toBeGreaterThan(0.2);

	// Boucle pour rester « en lecture » pendant toute la fenêtre du test.
	await media.evaluate((element) => {
		const video = element as HTMLVideoElement;
		video.loop = true;
		void video.play();
	});

	await page.waitForTimeout(6500);
	await expect(page.getByTestId('screensaver')).toHaveCount(0);
});

async function triggerStillWatching(page: Page): Promise<void> {
	await page.addInitScript(
		({ userId }) => {
			localStorage.setItem(`${userId}-stillWatchingPrompt`, 'short');
			localStorage.setItem(`${userId}-EnableNextEpisodeAutoPlay`, 'true');
		},
		{ userId: DEMO_USER_ID }
	);

	await page.clock.install({ time: new Date('2026-12-03T12:00:00Z') });
	// Une entrée d'historique réelle : « Arrêter » revient à l'accueil, jamais
	// à l'`about:blank` initial du navigateur de test.
	await page.goto('/web/#/home');
	await page.goto(`/web/#/video?id=${STILL_WATCHING_ITEM_ID}`);

	const media = page.getByTestId('direct-media');
	await expect(media).toBeVisible();
	await expect
		.poll(() => media.evaluate((element) => (element as HTMLMediaElement).currentTime))
		.toBeGreaterThan(0.2);

	// Le profil `short` exige 1 h de session et 1 h d’inactivité (ou 2 items).
	await page.clock.fastForward(60 * 60 * 1000 + 1000);
	await media.evaluate((element) => element.dispatchEvent(new Event('ended')));
	await expect(page.getByTestId('still-watching')).toBeVisible({ timeout: 5000 });
}

for (const viewport of VIEWPORTS) {
	test(`still-watching : dialogue ${viewport.name}, « Continuer » relance`, async ({ page }) => {
		await page.setViewportSize({ width: viewport.width, height: viewport.height });
		await triggerStillWatching(page);

		await expect(page.getByTestId('still-watching')).toContainText('Vous regardez toujours ?');
		await page.waitForTimeout(150);
		mkdirSync(SCREENSHOTS, { recursive: true });
		await page.screenshot({ path: `${SCREENSHOTS}/still-watching-${viewport.name}.png` });

		await page.getByTestId('still-watching-continue').click();
		await expect(page.getByTestId('still-watching')).toHaveCount(0);
		await expect(page.getByTestId('direct-media')).toBeVisible();
	});
}

test('still-watching : « Arrêter » ne relance aucun épisode', async ({ page }) => {
	await triggerStillWatching(page);

	await page.getByTestId('still-watching-stop').click();
	await expect(page.getByTestId('still-watching')).toHaveCount(0);
	await expect(page.getByTestId('direct-media')).toHaveCount(0);
	await expect(page.getByTestId('hls-media')).toHaveCount(0);
});

for (const viewport of VIEWPORTS) {
	test(`contrôle parental : refus ${viewport.name}, aucun lecteur`, async ({ page }) => {
		await page.setViewportSize({ width: viewport.width, height: viewport.height });

		// Compte enfant de `qa/provision.mjs` : dossiers restreints + note max 13.
		await page.route('**/Users/Me**', (route) =>
			route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({
					...userResponse,
					Policy: {
						...userResponse.Policy,
						IsAdministrator: false,
						EnableAllFolders: false,
						EnabledFolders: ['lib-movies'],
						MaxParentalRating: 13
					}
				})
			})
		);
		await page.route((url) => /^\/Items\/[^/]+\/Ancestors$/.test(url.pathname), (route) =>
			route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify([{ Id: 'lib-movies', Name: 'Films', Type: 'CollectionFolder' }])
			})
		);
		await page.route((url) => url.pathname === '/Localization/ParentalRatings', (route) =>
			route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify([{ Name: 'R', RatingScore: { score: 17 } }])
			})
		);

		let playbackInfo = 0;
		page.on('request', (request) => {
			if (/\/PlaybackInfo$/.test(new URL(request.url()).pathname)) playbackInfo += 1;
		});

		await page.goto(`/web/#/video?id=${ACCESS_ITEM_ID}`);
		await expect(page.getByTestId('play-access-denied')).toBeVisible();
		await expect(page.getByTestId('play-access-denied')).toContainText(
			'La lecture de ce contenu est actuellement restreinte.'
		);
		await expect(page.getByTestId('direct-media')).toHaveCount(0);
		expect(playbackInfo).toBe(0);

		await page.waitForTimeout(150);
		mkdirSync(SCREENSHOTS, { recursive: true });
		await page.screenshot({ path: `${SCREENSHOTS}/access-denied-${viewport.name}.png` });
	});
}

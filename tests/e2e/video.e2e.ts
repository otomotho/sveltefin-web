import { expect, test } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { createHtmlValidator, messagesOf } from '../helpers/html';
import { MATRIX_ID } from './details';
import { mockDetailsRoutes } from './details';
import { signInWithFixture } from './session';
import { DIRECT_ITEM_ID, HLS_DIR, TRANSCODE_ITEM_ID, mockVideoRoutes } from './video';

const SCREENSHOTS = 'qa/visual/video';

/**
 * Vite nomme les chunks par un hash : le seul moyen fiable d'identifier
 * hls.js est de lire les chunks réellement demandés et d'y chercher sa bannière
 * de version (chaîne absente de notre code).
 */
async function hlsChunks(
	page: import('@playwright/test').Page,
	requests: readonly string[]
): Promise<string[]> {
	const chunks = [
		...new Set(requests.filter((url) => /\/_app\/immutable\/chunks\/[^/]+\.js$/.test(url)))
	];
	const found: string[] = [];

	for (const url of chunks) {
		const response = await page.request.get(url);
		const body = await response.text();
		if (body.includes('hls.js version 1.7.4')) found.push(url);
	}

	return found;
}

// Le lecteur est monté après plusieurs requêtes : garder l'autoplay déterministe
// pour mesurer `currentTime`, le clic sur « Lecture » restant le geste réel.
test.use({
	serviceWorkers: 'block',
	launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] }
});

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

test.beforeEach(async ({ page }) => {
	await mockDetailsRoutes(page);
	await signInWithFixture(page);
	await mockVideoRoutes(page);
	// Détection de débit désactivée : le test ne dépend pas de trois requêtes réseau.
	await page.addInitScript(() => {
		localStorage.setItem('enableautobitratebitrate-Video-true', 'false');
		localStorage.setItem('maxbitrate-Video-true', '140000000');
	});
});

test('détails → lecture directe MP4, currentTime avance, aucun transcode', async ({ page }) => {
	const { consoleErrors, pageErrors, externalRequests } = watchConsole(page);
	const requests: string[] = [];
	const playbackBodies: Array<Record<string, unknown>> = [];

	page.on('request', (request) => {
		requests.push(request.url());
		if (/\/Items\/[^/]+\/PlaybackInfo$/.test(new URL(request.url()).pathname)) {
			const body = request.postDataJSON() as Record<string, unknown>;
			playbackBodies.push(body);
		}
	});

	await page.goto('/web/#/home');
	const matrix = page.locator('[data-section-id="resume"]').getByRole('link', { name: /the matrix/i });
	await expect(matrix).toBeVisible();
	await matrix.click();

	await expect(page).toHaveURL(new RegExp(`#/details\\?id=${MATRIX_ID}$`));
	await expect(page.getByRole('heading', { level: 1, name: 'The Matrix' })).toBeVisible();

	const play = page.getByRole('link', { name: /^(Lecture|Lire|Reprendre)$/ });
	await expect(play).toHaveAttribute('href', `#/video?id=${DIRECT_ITEM_ID}`);
	await play.click();

	await expect(page).toHaveURL(new RegExp(`#/video\\?id=${DIRECT_ITEM_ID}$`));
	await expect(page.getByTestId('video-page')).toBeVisible();

	const video = page.getByTestId('direct-media');
	await expect(video).toBeVisible();
	await expect(video).toHaveAttribute('src', /\/Videos\/[^/]+\/stream\.mp4\?/);
	await expect(video).toHaveAttribute('src', /Static=true/);

	await expect
		.poll(() => video.evaluate((element) => (element as HTMLVideoElement).readyState))
		.toBeGreaterThanOrEqual(2);
	await expect
		.poll(() => video.evaluate((element) => (element as HTMLVideoElement).currentTime))
		.toBeGreaterThan(0.3);

	// Preuve côté client : aucune URL de transcode n'est demandée.
	expect(requests.some((url) => /master\.m3u8|\/hls\/|TranscodingUrl/i.test(url))).toBe(false);
	// Et hls.js n'est pas téléchargé pour une lecture directe.
	expect(await hlsChunks(page, requests)).toEqual([]);

	// La négociation demande explicitement le direct play et un profil d'appareil.
	expect(playbackBodies).toHaveLength(1);
	const body = playbackBodies[0]!;
	expect(body.IsPlayback).toBe(true);
	expect(body.DeviceProfile).toBeDefined();
	expect(typeof body.MaxStreamingBitrate).toBe('number');
	expect(body.EnableDirectPlay).not.toBe(false);

	expect(consoleErrors).toEqual([]);
	expect(pageErrors).toEqual([]);
	expect(externalRequests).toEqual([]);
});

test.describe('DeviceProfile envoyé à PlaybackInfo', () => {
	// Firefox 160 : le MKV n'est plus bloqué par version (dérive 6d967b1 → 4be956d).
	test.use({
		userAgent:
			'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:160.0) Gecko/20100101 Firefox/160.0'
	});

	test('Firefox 160 annonce le MKV en direct dans la requête', async ({ page }) => {
		// Playwright tourne sous Chromium : on déclare le MKV comme le ferait
		// Firefox 160 (jellyfin#15521 corrigé), sans quoi `canPlayType` le nie.
		await page.addInitScript(() => {
			const original = HTMLMediaElement.prototype.canPlayType;
			HTMLMediaElement.prototype.canPlayType = function (type: string) {
				if (type === 'video/x-matroska' || type === 'video/mkv') return 'probably';
				return original.call(this, type);
			};
		});

		const playbackBodies: Array<Record<string, unknown>> = [];
		page.on('request', (request) => {
			if (/\/Items\/[^/]+\/PlaybackInfo$/.test(new URL(request.url()).pathname)) {
				playbackBodies.push(request.postDataJSON() as Record<string, unknown>);
			}
		});

		await page.goto('/web/#/home');
		const matrix = page
			.locator('[data-section-id="resume"]')
			.getByRole('link', { name: /the matrix/i });
		await expect(matrix).toBeVisible();
		await matrix.click();

		await expect(page).toHaveURL(new RegExp(`#/details\\?id=${MATRIX_ID}$`));
		await page.getByRole('link', { name: /^(Lecture|Lire|Reprendre)$/ }).click();
		await expect(page.getByTestId('video-page')).toBeVisible();
		await expect(page.getByTestId('direct-media')).toBeVisible();

		// La négociation part après le montage du lecteur : attendre la requête
		// plutôt que de supposer qu'elle a déjà eu lieu (sous parallélisme, la
		// page affiche encore « Chargement… »).
		await expect.poll(() => playbackBodies.length).toBe(1);

		const profile = playbackBodies[0]!.DeviceProfile as {
			DirectPlayProfiles?: Array<{ Container: string; Type: string }>;
		};
		expect(
			profile.DirectPlayProfiles?.some(
				(entry) => entry.Type === 'Video' && entry.Container === 'mkv'
			)
		).toBe(true);
	});
});

test('4K HEVC transcodé : hls.js lit la playlist, currentTime avance', async ({ page }) => {
	const { consoleErrors, pageErrors, externalRequests } = watchConsole(page);
	const requests: string[] = [];
	page.on('request', (request) => requests.push(request.url()));

	await page.goto(`/web/#/video?id=${TRANSCODE_ITEM_ID}`);

	const video = page.getByTestId('hls-media');
	await expect(video).toBeVisible();
	// hls.js attache un MediaSource : le <video> n'a pas d'URL native.
	await expect(video).toHaveAttribute('src', /^blob:/);
	await expect
		.poll(() => video.evaluate((element) => (element as HTMLVideoElement).readyState))
		.toBeGreaterThanOrEqual(2);
	await expect
		.poll(() => video.evaluate((element) => (element as HTMLVideoElement).currentTime))
		.toBeGreaterThan(0.3);

	expect(requests.some((url) => /master\.m3u8/i.test(url))).toBe(true);
	expect(requests.some((url) => /segment\d+\.ts/i.test(url))).toBe(true);
	// Le chunk hls.js est chargé dynamiquement, pas dans le bundle initial.
	expect(await hlsChunks(page, requests)).toHaveLength(1);

	await expect(page.getByRole('alert')).toHaveCount(0);
	expect(consoleErrors).toEqual([]);
	expect(pageErrors).toEqual([]);
	expect(externalRequests).toEqual([]);
});

test('playlist HLS 404 : message explicite et reprise bornée', async ({ page }) => {
	let playlistRequests = 0;
	await page.route(
		(url) => /^\/videos\/[^/]+\/master\.m3u8$/i.test(url.pathname),
		(route) => {
			playlistRequests += 1;
			return route.fulfill({ status: 404, contentType: 'text/plain', body: 'missing' });
		}
	);

	await page.goto(`/web/#/video?id=${TRANSCODE_ITEM_ID}`);

	const alert = page.getByRole('alert');
	await expect(alert).toBeVisible({ timeout: 20_000 });
	await expect(alert).toContainText('flux');

	const attempts = playlistRequests;
	expect(attempts).toBeLessThanOrEqual(5);
	await page.waitForTimeout(2500);
	expect(playlistRequests).toBe(attempts);
	await expect(page.locator('video')).toHaveCount(0);
});

test('le DOM du lecteur direct passe html-validate', async ({ page }) => {
	await page.goto(`/web/#/video?id=${DIRECT_ITEM_ID}`);
	const video = page.getByTestId('direct-media');
	await expect(video).toBeVisible();
	await expect
		.poll(() => video.evaluate((element) => (element as HTMLVideoElement).readyState))
		.toBeGreaterThanOrEqual(2);

	const report = await createHtmlValidator({ frameworkShell: true }).validateString(
		await page.content()
	);

	expect(messagesOf(report)).toEqual([]);
	expect(report.valid).toBe(true);
});

test('le focus clavier atteint le lecteur et reste visible', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto(`/web/#/video?id=${DIRECT_ITEM_ID}`);
	await expect(page.getByTestId('direct-media')).toBeVisible();

	let focusedTag = '';
	for (let index = 0; index < 80; index += 1) {
		await page.keyboard.press('Tab');
		focusedTag = await page.evaluate(() => document.activeElement?.tagName ?? '');
		if (focusedTag === 'VIDEO') break;
	}

	expect(focusedTag).toBe('VIDEO');
	const outline = await page.evaluate(() => {
		const element = document.activeElement;
		if (!element) return { style: 'none', width: '0px' };
		const style = getComputedStyle(element);
		return { style: style.outlineStyle, width: style.outlineWidth };
	});
	expect(outline.style).not.toBe('none');
	expect(outline.width).not.toBe('0px');
});

test('aucun débordement horizontal à 390 et 1440', async ({ page }) => {
	for (const width of [390, 1440]) {
		await page.setViewportSize({ width, height: 900 });
		await page.goto(`/web/#/video?id=${DIRECT_ITEM_ID}`);
		await expect(page.getByTestId('direct-media')).toBeVisible();
		await page.waitForLoadState('networkidle');

		const overflow = await page.evaluate(
			() => document.documentElement.scrollWidth - document.documentElement.clientWidth
		);
		expect(overflow, `débordement à ${width}px`).toBe(0);
	}
});

test.describe('porte visuelle', () => {
	mkdirSync(SCREENSHOTS, { recursive: true });

	const sizes = [
		{ name: '1440x900', width: 1440, height: 900 },
		{ name: '390x844', width: 390, height: 844 }
	];

	for (const size of sizes) {
		test(`capture hls-lecture-${size.name}`, async ({ page }) => {
			await page.setViewportSize({ width: size.width, height: size.height });
			await page.goto(`/web/#/video?id=${TRANSCODE_ITEM_ID}`);

			const video = page.getByTestId('hls-media');
			await expect(video).toBeVisible();
			await expect
				.poll(() => video.evaluate((element) => (element as HTMLVideoElement).currentTime))
				.toBeGreaterThan(0.4);

			await page.waitForTimeout(200);
			await page.screenshot({ path: `${SCREENSHOTS}/hls-lecture-${size.name}.png` });
		});

		test(`capture hls-buffering-${size.name}`, async ({ page }) => {
			await page.route(
				(url) => /\/segment000\.ts$/i.test(url.pathname),
				async (route) => {
					await new Promise((resolve) => setTimeout(resolve, 8000));
					await route.fulfill({
						status: 200,
						contentType: 'video/mp2t',
						body: readFileSync(join(HLS_DIR, 'segment000.ts'))
					});
				}
			);

			await page.setViewportSize({ width: size.width, height: size.height });
			await page.goto(`/web/#/video?id=${TRANSCODE_ITEM_ID}`);

			await expect(page.getByTestId('hls-buffering')).toBeVisible();
			await page.screenshot({ path: `${SCREENSHOTS}/hls-buffering-${size.name}.png` });
		});

		test(`capture hls-erreur-${size.name}`, async ({ page }) => {
			await page.route(
				(url) => /^\/videos\/[^/]+\/master\.m3u8$/i.test(url.pathname),
				(route) => route.fulfill({ status: 404, body: 'missing' })
			);

			await page.setViewportSize({ width: size.width, height: size.height });
			await page.goto(`/web/#/video?id=${TRANSCODE_ITEM_ID}`);

			await expect(page.getByRole('alert')).toBeVisible({ timeout: 20_000 });
			await page.waitForTimeout(200);
			await page.screenshot({ path: `${SCREENSHOTS}/hls-erreur-${size.name}.png` });
		});
	}

	const captures = [
		{ name: 'direct-1440x900', width: 1440, height: 900, id: DIRECT_ITEM_ID },
		{ name: 'direct-390x844', width: 390, height: 844, id: DIRECT_ITEM_ID }
	];

	for (const capture of captures) {
		test(`capture ${capture.name}`, async ({ page }) => {
			await page.setViewportSize({ width: capture.width, height: capture.height });
			await page.goto(`/web/#/video?id=${capture.id}`);

			const video = page.getByTestId('direct-media');
			await expect(video).toBeVisible();
			await expect
				.poll(() => video.evaluate((element) => (element as HTMLVideoElement).currentTime))
				.toBeGreaterThan(0.4);

			await page.waitForLoadState('networkidle');
			await page.waitForTimeout(200);

			await page.screenshot({ path: `${SCREENSHOTS}/${capture.name}.png` });
		});
	}
});

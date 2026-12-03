import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';

import { createHtmlValidator, messagesOf } from '../helpers/html';
import { MATRIX_ID } from './details';
import { mockDetailsRoutes } from './details';
import { signInWithFixture } from './session';
import { DIRECT_ITEM_ID, TRANSCODE_ITEM_ID, mockVideoRoutes } from './video';

const SCREENSHOTS = 'qa/visual/video';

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

test('4K HEVC transcodé : message explicite, aucun lecteur vide', async ({ page }) => {
	await page.goto(`/web/#/video?id=${TRANSCODE_ITEM_ID}`);

	const alert = page.getByRole('alert');
	await expect(alert).toBeVisible();
	await expect(alert).toContainText('transcription');
	await expect(alert).toContainText('VideoCodecNotSupported');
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

	const captures = [
		{ name: 'direct-1440x900', width: 1440, height: 900, id: DIRECT_ITEM_ID },
		{ name: 'direct-390x844', width: 390, height: 844, id: DIRECT_ITEM_ID },
		{ name: 'transcode-1440x900', width: 1440, height: 900, id: TRANSCODE_ITEM_ID },
		{ name: 'transcode-390x844', width: 390, height: 844, id: TRANSCODE_ITEM_ID }
	];

	for (const capture of captures) {
		test(`capture ${capture.name}`, async ({ page }) => {
			await page.setViewportSize({ width: capture.width, height: capture.height });
			await page.goto(`/web/#/video?id=${capture.id}`);

			if (capture.id === DIRECT_ITEM_ID) {
				const video = page.getByTestId('direct-media');
				await expect(video).toBeVisible();
				await expect
					.poll(() => video.evaluate((element) => (element as HTMLVideoElement).currentTime))
					.toBeGreaterThan(0.4);
			} else {
				await expect(page.getByRole('alert')).toBeVisible();
			}

			await page.waitForLoadState('networkidle');
			await page.waitForTimeout(200);

			await page.screenshot({ path: `${SCREENSHOTS}/${capture.name}.png` });
		});
	}
});

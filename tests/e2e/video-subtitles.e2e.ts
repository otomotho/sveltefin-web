import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';

import { DEMO_USER_ID } from '../fixtures/api';
import { signInWithFixture } from './session';
import {
	SUBTITLE_ASS_INDEX,
	SUBTITLE_ITEM_ID,
	SUBTITLE_PGS_INDEX,
	mockVideoRoutes
} from './video';

const SCREENSHOTS = 'qa/visual/video';

test.use({
	serviceWorkers: 'block',
	launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] }
});

function watchConsole(page: import('@playwright/test').Page): {
	consoleErrors: string[];
	pageErrors: string[];
} {
	const consoleErrors: string[] = [];
	const pageErrors: string[] = [];
	page.on('console', (message) => {
		if (message.type() === 'error') consoleErrors.push(message.text());
	});
	page.on('pageerror', (error) => pageErrors.push(error.message));
	return { consoleErrors, pageErrors };
}

async function openSubtitles(page: import('@playwright/test').Page, atSeconds = 2) {
	await page.goto(`/web/#/video?id=${SUBTITLE_ITEM_ID}`);
	const video = page.getByTestId('direct-media');
	await expect(video).toBeVisible();
	await expect
		.poll(() => video.evaluate((element) => (element as HTMLVideoElement).readyState))
		.toBeGreaterThanOrEqual(2);

	await video.evaluate(async (element, seconds) => {
		const media = element as HTMLVideoElement;
		media.currentTime = 0;
		await media.play();
		await new Promise<void>((resolve) => {
			const timer = setInterval(() => {
				if (media.currentTime >= seconds) {
					clearInterval(timer);
					media.pause();
					resolve();
				}
			}, 50);
			setTimeout(() => {
				clearInterval(timer);
				media.pause();
				resolve();
			}, 5000);
		});
	}, atSeconds);
	await video.evaluate((element) => element.dispatchEvent(new Event('timeupdate')));

	return video;
}


/**
 * Ouvre le menu sous-titres de l'OSD (#37) : le bouton flottant de #34 a été
 * retiré, décalage et taille vivent dans ce menu.
 */
async function openSubtitleMenu(page: import('@playwright/test').Page): Promise<void> {
	const shell = page.getByTestId('player-shell');
	const box = await shell.boundingBox();
	if (box) {
		await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
		await page.mouse.move(box.x + box.width / 2 + 24, box.y + box.height / 2 + 24);
	}
	await expect(page.getByTestId('player-osd')).toHaveAttribute('data-visible', 'true');
	await page.getByTestId('osd-subtitles').click();
	await expect(page.getByTestId('osd-subtitles-menu')).toBeVisible();
}

test.beforeEach(async ({ page }) => {
	await signInWithFixture(page);
	await mockVideoRoutes(page);
	await page.addInitScript(() => {
		localStorage.setItem('enableautobitratebitrate-Video-true', 'false');
		localStorage.setItem('maxbitrate-Video-true', '140000000');
	});
});

test.describe('sous-titres — comportement', () => {
	test('affiche le SRT par défaut, sans erreur console', async ({ page }) => {
		const { consoleErrors, pageErrors } = watchConsole(page);
		await openSubtitles(page, 2);

		await expect(page.getByTestId('subtitle-text')).toContainText('Le port au petit matin.');
		await expect(page.getByTestId('subtitle-overlay')).toBeVisible();

		expect(consoleErrors).toEqual([]);
		expect(pageErrors).toEqual([]);
	});

	test('bascule sur ASS et dessine un canvas libass', async ({ page }) => {
		const { consoleErrors, pageErrors } = watchConsole(page);
		await openSubtitles(page, 2);

		await openSubtitleMenu(page);
		await page.getByTestId(`osd-subtitle-option-${SUBTITLE_ASS_INDEX}`).click();

		const canvas = page.locator('[data-testid="direct-player"] canvas');
		await expect(canvas).toBeVisible({ timeout: 20_000 });
		await page.getByTestId('direct-media').evaluate((element) => {
			element.dispatchEvent(new Event('timeupdate'));
			element.dispatchEvent(new Event('seeked'));
		});
		await expect
			.poll(() => canvas.evaluate((element) => (element as HTMLCanvasElement).width))
			.toBeGreaterThan(0);
		await expect
			.poll(() =>
				canvas.evaluate((element) => {
					const surface = element as HTMLCanvasElement;
					const context = surface.getContext('2d');
					if (!context) return 0;
					const data = context.getImageData(0, 0, surface.width, surface.height).data;
					let painted = 0;
					for (let index = 3; index < data.length; index += 4) {
						if ((data[index] ?? 0) > 0) painted += 1;
					}
					return painted;
				})
			)
			.toBeGreaterThan(100);
		// Le texte custom cède la place au rendu ASS.
		await expect(page.getByTestId('subtitle-text')).toHaveCount(0);

		expect(consoleErrors).toEqual([]);
		expect(pageErrors).toEqual([]);
	});

	test('désactive les sous-titres', async ({ page }) => {
		await openSubtitles(page, 2);
		await expect(page.getByTestId('subtitle-overlay')).toBeVisible();

		await openSubtitleMenu(page);
		await page.getByTestId('osd-subtitle-option-off').click();

		await expect(page.getByTestId('subtitle-overlay')).toHaveCount(0);
	});

	test('applique et persiste un décalage de 1,5 s', async ({ page }) => {
		// À 0,2 s aucun cue n'est actif (le premier commence à 1 s).
		await openSubtitles(page, 0.2);
		await expect(page.getByTestId('subtitle-overlay')).toHaveCount(0);

		await openSubtitleMenu(page);
		for (let click = 0; click < 3; click += 1) {
			await page.getByTestId('osd-subtitle-offset-increase').click();
		}

		await expect(page.getByTestId('osd-subtitle-offset-value')).toContainText('1.5');
		await expect(page.getByTestId('subtitle-text')).toContainText('Le port au petit matin.');

		const stored = await page.evaluate(
			(userId) => localStorage.getItem(`${userId}-subtitleoffset`),
			DEMO_USER_ID
		);
		expect(stored).toBe('1.5');

		await page.getByTestId('osd-menu-close').click();
	});

	test('ne rend jamais une piste PGS en JavaScript', async ({ page }) => {
		const subtitleRequests: string[] = [];
		page.on('request', (request) => {
			if (/\/Subtitles\/\d+\/Stream\./.test(new URL(request.url()).pathname)) {
				subtitleRequests.push(request.url());
			}
		});

		await openSubtitles(page, 2);
		await openSubtitleMenu(page);
		await page.getByTestId(`osd-subtitle-option-${SUBTITLE_PGS_INDEX}`).click();

		await expect(page.getByTestId('subtitle-notice')).toBeVisible();
		await expect(page.getByTestId('subtitle-overlay')).toHaveCount(0);
		expect(subtitleRequests.some((url) => /\/Subtitles\/4\//.test(url))).toBe(false);
	});

	test('garde la lecture quand le téléchargement du sous-titre échoue', async ({ page }) => {
		const { pageErrors } = watchConsole(page);
		await page.route(/\/Subtitles\/\d+\/Stream\.vtt/i, (route) =>
			route.fulfill({ status: 500, body: 'boom' })
		);

		const video = await openSubtitles(page, 2);
		await expect(page.getByTestId('subtitle-error')).toBeVisible();

		await video.evaluate((element) => (element as HTMLVideoElement).play());
		await expect
			.poll(() => video.evaluate((element) => (element as HTMLVideoElement).currentTime))
			.toBeGreaterThan(0.5);
		expect(pageErrors).toEqual([]);
	});
});

test.describe('sous-titres — captures', () => {
	test.beforeAll(() => {
		mkdirSync(SCREENSHOTS, { recursive: true });
	});

	const sizes = [
		{ name: '1440x900', width: 1440, height: 900 },
		{ name: '390x844', width: 390, height: 844 }
	];

	for (const size of sizes) {
		test(`capture SRT ${size.name}`, async ({ page }) => {
			await page.setViewportSize({ width: size.width, height: size.height });
			await openSubtitles(page, 2);
			await expect(page.getByTestId('subtitle-text')).toContainText('Le port au petit matin.');
			await page.screenshot({ path: `${SCREENSHOTS}/sous-titres-srt-${size.name}.png` });
		});

		test(`capture ASS ${size.name}`, async ({ page }) => {
			await page.setViewportSize({ width: size.width, height: size.height });
			await openSubtitles(page, 2);
			await openSubtitleMenu(page);
			await page.getByTestId(`osd-subtitle-option-${SUBTITLE_ASS_INDEX}`).click();
			await expect(page.locator('[data-testid="direct-player"] canvas')).toBeVisible({
				timeout: 20_000
			});
			await page.getByTestId('direct-media').evaluate((element) => {
				element.dispatchEvent(new Event('timeupdate'));
				element.dispatchEvent(new Event('seeked'));
			});
			// Laisse le worker peindre le cue à 2 s.
			await page.waitForTimeout(2000);
			await page.screenshot({ path: `${SCREENSHOTS}/sous-titres-ass-${size.name}.png` });
		});

		test(`capture sous-titres désactivés ${size.name}`, async ({ page }) => {
			await page.setViewportSize({ width: size.width, height: size.height });
			await openSubtitles(page, 2);
			await openSubtitleMenu(page);
			await page.getByTestId('osd-subtitle-option-off').click();
			await expect(page.getByTestId('subtitle-overlay')).toHaveCount(0);
			await page.screenshot({ path: `${SCREENSHOTS}/sous-titres-off-${size.name}.png` });
		});

		test(`capture décalage actif ${size.name}`, async ({ page }) => {
			await page.setViewportSize({ width: size.width, height: size.height });
			await openSubtitles(page, 0.2);
			await openSubtitleMenu(page);
			for (let click = 0; click < 3; click += 1) {
				await page.getByTestId('osd-subtitle-offset-increase').click();
			}
			await page.getByTestId('osd-menu-close').click();
			await expect(page.getByTestId('subtitle-text')).toContainText('Le port au petit matin.');
			await page.screenshot({ path: `${SCREENSHOTS}/sous-titres-decalage-${size.name}.png` });
		});
	}
});

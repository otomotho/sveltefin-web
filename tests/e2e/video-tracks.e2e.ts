import { expect, test } from '@playwright/test';

import { signInWithFixture } from './session';
import {
	AUDIO_DTS_INDEX,
	AUDIO_TRACK_ITEM_ID,
	mockVideoRoutes
} from './video';

// Les boutons de piste ne sont rendus qu'en DEV (l'OSD les remplace en #37) :
// ces scénarios tournent sur le serveur de dev, comme `#/_states`.
const DEV_ORIGIN = process.env.PW_DEV_ORIGIN ?? 'http://127.0.0.1:4174';

test.use({
	baseURL: DEV_ORIGIN,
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

test.beforeEach(async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await signInWithFixture(page, DEV_ORIGIN);
	await mockVideoRoutes(page);
	await page.addInitScript(() => {
		localStorage.setItem('enableautobitratebitrate-Video-true', 'false');
		localStorage.setItem('maxbitrate-Video-true', '140000000');
	});
});

test('change de piste audio : index PlaybackInfo, transcode audio seul, position ±1 s', async ({
	page
}) => {
	const { consoleErrors, pageErrors } = watchConsole(page);

	const playbackBodies: Array<Record<string, unknown>> = [];
	const requests: string[] = [];
	const sessions: string[] = [];

	page.on('request', (request) => {
		const url = new URL(request.url());
		requests.push(request.url());
		if (/\/Items\/[^/]+\/PlaybackInfo$/.test(url.pathname)) {
			playbackBodies.push(request.postDataJSON() as Record<string, unknown>);
		}
		if (
			url.pathname === '/Sessions/Playing' ||
			url.pathname === '/Sessions/Playing/Progress' ||
			url.pathname === '/Sessions/Playing/Stopped'
		) {
			sessions.push(url.pathname);
		}
	});

	await page.goto(`/web/#/video?id=${AUDIO_TRACK_ITEM_ID}&tracks=1`);

	const video = page.getByTestId('direct-media');
	await expect(video).toBeVisible();
	await expect
		.poll(() => video.evaluate((element) => (element as HTMLVideoElement).readyState))
		.toBeGreaterThanOrEqual(2);

	// Lit quelques secondes, puis met en pause : la position devient stable.
	const beforeSeconds = await video.evaluate(async (element) => {
		const media = element as HTMLVideoElement;
		media.currentTime = 0;
		await media.play();
		await new Promise<void>((resolve) => {
			const timer = setInterval(() => {
				if (media.currentTime >= 2) {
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
		media.dispatchEvent(new Event('timeupdate'));
		return media.currentTime;
	});

	expect(beforeSeconds).toBeGreaterThanOrEqual(1.8);
	expect(playbackBodies).toHaveLength(1);

	await page.getByTestId('track-audio-next').click();

	// Le serveur reçoit le nouvel index et la position courante.
	await expect.poll(() => playbackBodies.length).toBeGreaterThanOrEqual(2);
	const change = playbackBodies.at(-1)!;
	expect(change.AudioStreamIndex).toBe(AUDIO_DTS_INDEX);
	expect(change.AllowVideoStreamCopy).toBe(true);
	expect(Math.abs(Number(change.StartTimeTicks) / 1e7 - beforeSeconds)).toBeLessThanOrEqual(1);

	// La décision devient un HLS qui copie la vidéo.
	const hls = page.getByTestId('hls-media');
	await expect(hls).toBeVisible();
	await expect
		.poll(() => hls.evaluate((element) => (element as HTMLVideoElement).readyState))
		.toBeGreaterThanOrEqual(2);

	await expect
		.poll(() => hls.evaluate((element) => (element as HTMLVideoElement).currentTime), {
			timeout: 30_000
		})
		.toBeGreaterThan(0.1);

	const resumedAt = await hls.evaluate((element) => (element as HTMLVideoElement).currentTime);
	expect(Math.abs(resumedAt - beforeSeconds)).toBeLessThanOrEqual(1);

	expect(requests.some((url) => /master\.m3u8/.test(url) && /VideoCodec=copy/.test(url))).toBe(
		true
	);

	// Une seule session de lecture pour le serveur : pas de double Playing ni de
	// Stopped au moment du changement (le démontage final en enverra un).
	expect(sessions.filter((path) => path === '/Sessions/Playing')).toHaveLength(1);
	expect(sessions).not.toContain('/Sessions/Playing/Stopped');

	expect(consoleErrors).toEqual([]);
	expect(pageErrors).toEqual([]);
});

test('sous-titre externe : bascule sans redémarrer le flux vidéo', async ({ page }) => {
	const playbackBodies: Array<Record<string, unknown>> = [];
	page.on('request', (request) => {
		if (/\/Items\/[^/]+\/PlaybackInfo$/.test(new URL(request.url()).pathname)) {
			playbackBodies.push(request.postDataJSON() as Record<string, unknown>);
		}
	});

	await page.goto(`/web/#/video?id=${AUDIO_TRACK_ITEM_ID}&tracks=1`);
	const video = page.getByTestId('direct-media');
	await expect(video).toBeVisible();
	await expect
		.poll(() => video.evaluate((element) => (element as HTMLVideoElement).readyState))
		.toBeGreaterThanOrEqual(2);

	// La configuration utilisateur (`SubtitleMode=Smart`, préférence `fre`)
	// sélectionne déjà le SRT français au démarrage, comme la référence.
	await expect(page.getByTestId('track-subtitle-index')).toHaveText('3');
	await expect(page.getByTestId('subtitle-overlay')).toBeVisible();

	await page.getByTestId('track-subtitle-next').click();
	await expect(page.getByTestId('track-subtitle-index')).toHaveText('-1');
	await expect(page.getByTestId('subtitle-overlay')).toHaveCount(0);

	await page.getByTestId('track-subtitle-next').click();
	await expect(page.getByTestId('track-subtitle-index')).toHaveText('3');

	// Aucun nouveau flux : un seul PlaybackInfo, toujours le lecteur direct.
	expect(playbackBodies).toHaveLength(1);
	await expect(page.getByTestId('direct-media')).toBeVisible();
	await expect(page.getByTestId('subtitle-overlay')).toBeVisible();
});

// Le build de production ne doit exposer aucun contrôle de test : `?tracks=1`
// n'active le déclencheur qu'en DEV (l'OSD #37 arrive sur le build livré).
test.describe('production', () => {
	test.use({ baseURL: 'http://127.0.0.1:4173' });

	test('?tracks=1 ne rend aucun bouton de piste', async ({ page }) => {
		const origin = 'http://127.0.0.1:4173';
		await signInWithFixture(page, origin);

		await page.goto(`/web/#/video?id=${AUDIO_TRACK_ITEM_ID}&tracks=1`);
		await expect(page.getByTestId('direct-media')).toBeVisible();
		await expect(page.getByTestId('track-test-controls')).toHaveCount(0);
	});
});

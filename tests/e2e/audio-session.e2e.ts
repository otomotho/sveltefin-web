import { expect, test } from '@playwright/test';

import { AUDIO_ALBUM_ID, AUDIO_TRACK_IDS, mockAudioRoutes } from './audio';
import { mockDetailsRoutes } from './details';
import { mockMusicRoutes } from './music';
import { signInWithFixture } from './session';
import { DIRECT_ITEM_ID, mockVideoRoutes } from './video';

// L'arbitre de session (#38) est branché sur les déclencheurs DEV-only : la
// barre now-playing (#47) et la page file (#45) viendront ensuite.
const DEV_ORIGIN = 'http://127.0.0.1:4174';

test.use({
	baseURL: DEV_ORIGIN,
	serviceWorkers: 'block',
	launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] }
});

test.beforeEach(async ({ page }) => {
	await mockDetailsRoutes(page);
	await signInWithFixture(page, DEV_ORIGIN);
	await mockMusicRoutes(page);
	await mockAudioRoutes(page);
	await mockVideoRoutes(page);
	// Détection de débit désactivée : la vidéo négocie un direct play
	// déterministe, sans requêtes `/BitrateTestBytes` non simulées.
	await page.addInitScript(() => {
		localStorage.setItem('enableautobitratebitrate-Video-true', 'false');
		localStorage.setItem('maxbitrate-Video-true', '140000000');
	});
});

async function playAlbum(page: import('@playwright/test').Page): Promise<void> {
	await page.goto(`/web/#/details?id=${AUDIO_ALBUM_ID}&audio=1`);
	await page.getByTestId('audio-dev-play-album').click();

	const state = page.getByTestId('audio-engine-state');
	await expect(state).toHaveAttribute('data-status', 'playing');
	await expect(state).toHaveAttribute('data-index', '0');
}

async function audioElement(
	page: import('@playwright/test').Page
): Promise<{ paused: boolean; src: string }> {
	return page.evaluate(() => {
		const element = document.querySelector<HTMLAudioElement>('[data-testid="audio-element"]');
		return { paused: element?.paused ?? true, src: element?.src ?? '' };
	});
}

test('audio → vidéo : la musique se met en pause, pas en arrêt', async ({ page }) => {
	await playAlbum(page);

	await page.goto(`/web/#/video?id=${DIRECT_ITEM_ID}`);
	const video = page.getByTestId('direct-media');
	await expect(video).toBeVisible();
	await expect
		.poll(() => video.evaluate((element) => (element as HTMLVideoElement).readyState))
		.toBeGreaterThanOrEqual(2);

	const state = page.getByTestId('audio-engine-state');
	await expect(state).toHaveAttribute('data-status', 'paused');
	await expect(state).toHaveAttribute('data-session', 'video');
	await expect.poll(async () => (await audioElement(page)).paused).toBe(true);

	// Pause, pas stop : la piste et l'index restent en place pour la barre #47.
	await expect(state).toHaveAttribute('data-index', '0');
	await expect(state).toHaveAttribute('data-items', AUDIO_TRACK_IDS.join(','));
});

test('navigation entre écrans : la musique continue', async ({ page }) => {
	await playAlbum(page);

	await page.goto('/web/#/home');
	await expect(page.getByTestId('home-page')).toBeVisible();

	const state = page.getByTestId('audio-engine-state');
	await expect(state).toHaveAttribute('data-status', 'playing');
	await expect(state).toHaveAttribute('data-index', '0');
	await expect.poll(async () => (await audioElement(page)).paused).toBe(false);
});

test('vidéo → audio : la vidéo s’arrête, un seul Stopped, aucun Playing en double', async ({
	page
}) => {
	const starts: Array<Record<string, unknown>> = [];
	const stops: Array<Record<string, unknown>> = [];

	page.on('request', (request) => {
		const url = new URL(request.url());
		if (request.method() !== 'POST') return;

		if (url.pathname === '/Sessions/Playing') {
			starts.push(request.postDataJSON() as Record<string, unknown>);
		}
		if (url.pathname === '/Sessions/Playing/Stopped') {
			stops.push(request.postDataJSON() as Record<string, unknown>);
		}
	});

	await page.goto(`/web/#/video?id=${DIRECT_ITEM_ID}`);
	const video = page.getByTestId('direct-media');
	await expect(video).toBeVisible();
	await expect
		.poll(() => video.evaluate((element) => (element as HTMLVideoElement).readyState))
		.toBeGreaterThanOrEqual(2);

	// La vidéo a bien démarré et ouvert sa session de reporting.
	await expect.poll(() => starts.filter((info) => info.ItemId === DIRECT_ITEM_ID)).toHaveLength(1);

	// Démarre la musique sans navigation : l'arbitre doit arrêter la vidéo.
	await page.evaluate(
		(ids) => {
			const api = (window as unknown as { __sveltefinAudio?: { play(ids: string[]): void } })
				.__sveltefinAudio;
			api?.play(ids);
		},
		[...AUDIO_TRACK_IDS]
	);

	const state = page.getByTestId('audio-engine-state');
	await expect(state).toHaveAttribute('data-status', 'playing');
	await expect(state).toHaveAttribute('data-index', '0');
	await expect(page.getByTestId('video-page')).toHaveAttribute('data-status', 'stopped');
	await expect(page.getByTestId('direct-media')).toHaveCount(0);
	await expect(state).toHaveAttribute('data-session', 'audio');

	// Un seul Stopped pour la vidéo, et jamais deux Playing pour la même piste.
	await expect.poll(() => stops.filter((info) => info.ItemId === DIRECT_ITEM_ID)).toHaveLength(1);
	await expect
		.poll(() => starts.filter((info) => info.ItemId === AUDIO_TRACK_IDS[0]))
		.toHaveLength(1);
	expect(stops.filter((info) => info.ItemId === DIRECT_ITEM_ID)).toHaveLength(1);
	expect(starts.filter((info) => info.ItemId === DIRECT_ITEM_ID)).toHaveLength(1);
});

import { expect, test } from '@playwright/test';

import { mockDetailsRoutes } from './details';
import { mockMusicRoutes } from './music';
import { AUDIO_ALBUM_ID, AUDIO_TRACK_IDS, mockAudioRoutes } from './audio';
import { signInWithFixture } from './session';

// Le déclencheur du lecteur audio (lire l'album) n'est rendu qu'en DEV : la
// barre « en cours de lecture » arrive avec #47, la page file avec #45.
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
});

test('album : lecture, piste suivante automatique, file retrouvée après rechargement', async ({
	page
}) => {
	const audioRequests: string[] = [];
	page.on('request', (request) => {
		const url = new URL(request.url());
		if (/^\/Audio\/[^/]+\/universal$/.test(url.pathname)) audioRequests.push(request.url());
	});

	await page.goto(`/web/#/details?id=${AUDIO_ALBUM_ID}&audio=1`);

	const playAlbum = page.getByTestId('audio-dev-play-album');
	await expect(playAlbum).toBeVisible();
	await playAlbum.click();

	const state = page.getByTestId('audio-engine-state');
	await expect(state).toHaveAttribute('data-status', 'playing');
	await expect(state).toHaveAttribute('data-index', '0');
	await expect(state).toHaveAttribute('data-items', AUDIO_TRACK_IDS.join(','));

	// Le flux demande bien l'endpoint audio universel, sans position de départ.
	expect(audioRequests).toHaveLength(1);
	const first = new URL(audioRequests[0]!);
	expect(first.pathname).toBe(`/Audio/${AUDIO_TRACK_IDS[0]}/universal`);
	expect(first.searchParams.get('StartTimeTicks')).toBe('0');

	// Le WAV dure 2 s : à la fin, le lecteur enchaîne seul sur la piste 2.
	await expect(state).toHaveAttribute('data-index', '1', { timeout: 20_000 });
	await expect(state).toHaveAttribute('data-status', 'playing');
	expect(new URL(audioRequests.at(-1)!).pathname).toBe(
		`/Audio/${AUDIO_TRACK_IDS[1]}/universal`
	);

	await page.reload();

	const restored = page.getByTestId('audio-engine-state');
	await expect(restored).toHaveAttribute('data-index', '1');
	await expect(restored).toHaveAttribute('data-items', AUDIO_TRACK_IDS.join(','));
	// Une file restaurée n'autoplay pas : elle attend l'utilisateur.
	await expect(restored).toHaveAttribute('data-status', 'idle');
});

test('le build de production ne rend ni déclencheur ni état audio', async ({ page }) => {
	const origin = 'http://127.0.0.1:4173';
	await signInWithFixture(page, origin);

	await page.goto(`${origin}/web/#/details?id=${AUDIO_ALBUM_ID}&audio=1`);

	await expect(page.getByTestId('details-page')).toBeVisible();
	await expect(page.getByTestId('audio-dev-play-album')).toHaveCount(0);
	await expect(page.getByTestId('audio-engine-state')).toHaveCount(0);
});

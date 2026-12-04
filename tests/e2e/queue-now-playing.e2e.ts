import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';

import { AUDIO_ALBUM_ID, AUDIO_TRACK_IDS, mockAudioRoutes } from './audio';
import { mockDetailsRoutes } from './details';
import { mockMusicRoutes } from './music';
import { signInWithFixture } from './session';

// Le serveur DEV expose le déclencheur de lecture d'album (#38) : c'est le seul
// chemin, en dehors de la barre elle-même, pour obtenir une session audio réelle
// et donc une barre now-playing visible (#49).
const DEV_ORIGIN = 'http://127.0.0.1:4174';
const SCREENSHOTS = 'qa/visual/queue';

/** WAV silencieux de 60 s : la fixture de 2 s changerait de piste pendant le test. */
function silentWav(seconds: number): Buffer {
	const sampleRate = 8000;
	const dataSize = sampleRate * seconds;
	const buffer = Buffer.alloc(44 + dataSize);
	buffer.write('RIFF', 0);
	buffer.writeUInt32LE(36 + dataSize, 4);
	buffer.write('WAVEfmt ', 8);
	buffer.writeUInt32LE(16, 16);
	buffer.writeUInt16LE(1, 20);
	buffer.writeUInt16LE(1, 22);
	buffer.writeUInt32LE(sampleRate, 24);
	buffer.writeUInt32LE(sampleRate, 28);
	buffer.writeUInt16LE(1, 32);
	buffer.writeUInt8(8, 34);
	buffer.write('data', 36);
	buffer.writeUInt32LE(dataSize, 40);
	buffer.fill(128, 44);
	return buffer;
}

/** Nombre de feuilles de style du `<head>` qui portent la règle de la page file. */
function maskingRules(page: import('@playwright/test').Page): Promise<number> {
	return page.evaluate(
		() =>
			document.head.querySelectorAll('style[data-queue-fullscreen]').length
	);
}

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

	// Après un rechargement sur #/queue, la file restaurée n'a plus de DTO :
	// la page relit ses métadonnées par identifiants.
	await page.route(
		(url) =>
			url.pathname === '/Items' &&
			(url.searchParams.getAll('ids').length > 0 || url.searchParams.getAll('ids[]').length > 0),
		(route) => {
			const items = AUDIO_TRACK_IDS.map((id, index) => ({
				Id: id,
				Name: `Piste ${index + 1}`,
				Type: 'Audio',
				MediaType: 'Audio',
				RunTimeTicks: 60_000_000
			}));
			return route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({ Items: items, TotalRecordCount: items.length, StartIndex: 0 })
			});
		}
	);

	// Après les helpers : le dernier gestionnaire enregistré gagne.
	await page.route(
		(url) => /^\/Audio\/[^/]+\/universal$/.test(url.pathname),
		(route) =>
			route.fulfill({ status: 200, contentType: 'audio/wav', body: silentWav(60) })
	);
	await page.route(
		(url) => /\/Items\/[^/]+\/Images\//.test(url.pathname),
		(route) =>
			route.fulfill({
				status: 200,
				contentType: 'image/svg+xml',
				body: '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><rect width="96" height="96" fill="#7a3d6b"/><circle cx="48" cy="48" r="22" fill="#e0607e"/></svg>'
			})
	);
});

async function startAlbum(page: import('@playwright/test').Page): Promise<void> {
	await page.goto(`/web/#/details?id=${AUDIO_ALBUM_ID}&audio=1`);
	await page.getByTestId('audio-dev-play-album').click();
	await expect(page.getByTestId('audio-engine-state')).toHaveAttribute(
		'data-status',
		'playing'
	);
}

test('la barre est visible hors file et masquée sur #/queue, puis revient', async ({ page }) => {
	mkdirSync(SCREENSHOTS, { recursive: true });
	const bar = page.getByTestId('now-playing-bar');

	await startAlbum(page);

	// Repère : la barre existe bel et bien sur une autre route avec la même session.
	await page.goto('/web/#/home');
	await expect(page.getByTestId('home-page')).toBeVisible();
	await expect(bar).toBeVisible();
	await expect.poll(() => maskingRules(page)).toBe(0);

	await page.setViewportSize({ width: 1440, height: 900 });
	await page.screenshot({ path: `${SCREENSHOTS}/avec-barre-1440x900.png` });
	await page.setViewportSize({ width: 390, height: 844 });
	await page.screenshot({ path: `${SCREENSHOTS}/avec-barre-390x844.png` });

	// Navigation vers la file, session toujours en lecture.
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/web/#/queue');
	await expect(page.getByTestId('queue-page')).toBeVisible();
	await expect(page.getByTestId('queue-item')).toHaveCount(AUDIO_TRACK_IDS.length);

	// La barre est encore dans le DOM (le shell la monte) mais explicitement masquée :
	// la référence déclare `isNowPlayingBarEnabled: false` sur cette route.
	await expect(bar).toHaveCount(1);
	await expect(bar).not.toBeVisible();
	expect(
		await bar.evaluate((element) => getComputedStyle(element).display)
	).toBe('none');
	expect(await maskingRules(page)).toBe(1);
	await page.screenshot({ path: `${SCREENSHOTS}/barre-masquee-1440x900.png` });

	await page.setViewportSize({ width: 390, height: 844 });
	await page.screenshot({ path: `${SCREENSHOTS}/barre-masquee-390x844.png` });

	// Retour : la règle est démontée avec la page et la barre réapparaît.
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/web/#/home');
	await expect(bar).toBeVisible();
	expect(await maskingRules(page)).toBe(0);
});

test('un chargement direct sur #/queue monte la règle et ne la laisse pas fuir', async ({
	page
}) => {
	const bar = page.getByTestId('now-playing-bar');

	await startAlbum(page);
	await page.goto('/web/#/queue');
	await expect(page.getByTestId('queue-page')).toBeVisible();
	expect(await maskingRules(page)).toBe(1);

	// Rechargement direct sur la file : la règle est remontée par la page.
	await page.reload();
	await expect(page.getByTestId('queue-page')).toBeVisible();
	expect(await maskingRules(page)).toBe(1);
	await expect(bar).not.toBeVisible();

	// Sortie de la file : plus aucune règle résiduelle dans le document.
	await page.goto('/web/#/home');
	await expect(page.getByTestId('home-page')).toBeVisible();
	expect(await maskingRules(page)).toBe(0);
});

import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';

import { AUDIO_ALBUM_ID, AUDIO_TRACK_IDS, mockAudioRoutes } from './audio';
import { mockDetailsRoutes } from './details';
import { mockMediaGridRoutes } from './media-grid';
import { mockMusicRoutes } from './music';
import { signInWithFixture } from './session';
import { DIRECT_ITEM_ID, mockVideoRoutes } from './video';

// Le moteur audio (#38) est monté par le layout : la barre (#49) le consomme
// sans jamais créer de média. Le serveur DEV expose le déclencheur d'album.
const DEV_ORIGIN = 'http://127.0.0.1:4174';
const SCREENSHOTS = 'qa/visual/now-playing';

/**
 * WAV silencieux long : la fixture d'audio.ts dure 2 s, trop court pour un
 * scénario qui enchaîne navigation, seek et captures sans que `ended` ne
 * change de piste. Même format (PCM 8 bits mono 8 kHz), 60 s.
 */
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
	buffer.writeUInt16LE(8, 34);
	buffer.write('data', 36);
	buffer.writeUInt32LE(dataSize, 40);
	buffer.fill(128, 44);
	return buffer;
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
	// Enregistré après : Playwright exécute le dernier gestionnaire en premier.
	const wav = silentWav(60);
	await page.route(
		(url) => /^\/Audio\/[^/]+\/universal$/.test(url.pathname),
		(route) => route.fulfill({ status: 200, contentType: 'audio/wav', body: wav })
	);
	await mockVideoRoutes(page);
	// Pochette déterministe (aucun réseau, aucun fixture binaire dans git).
	await page.route(
		(url) => /\/Items\/[^/]+\/Images\//.test(url.pathname),
		(route) =>
			route.fulfill({
				status: 200,
				contentType: 'image/svg+xml',
				body: '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><rect width="96" height="96" fill="#7a3d6b"/><circle cx="48" cy="48" r="22" fill="#e0607e"/></svg>'
			})
	);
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
	await expect(page.getByTestId('now-playing-bar')).toBeVisible();
}

async function audioSnapshot(
	page: import('@playwright/test').Page
): Promise<{ paused: boolean; src: string; count: number; mediaCount: number }> {
	return page.evaluate(() => {
		const elements = [...document.querySelectorAll<HTMLAudioElement>('audio')];
		const element = elements[0];
		return {
			paused: element?.paused ?? true,
			src: element?.src ?? '',
			count: elements.length,
			mediaCount: document.querySelectorAll('audio, video').length
		};
	});
}

test('la barre affiche pochette, album et piste, sans second média', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await playAlbum(page);

	const bar = page.getByTestId('now-playing-bar');
	await expect(bar.getByTestId('now-playing-title')).toHaveText('Random Access Memories');
	await expect(bar.getByTestId('now-playing-secondary')).toHaveText('Piste 1');
	await expect(bar.getByTestId('now-playing-cover')).toBeVisible();

	// Un seul `<audio>` dans tout le document : la barre ne crée aucun média.
	const snapshot = await audioSnapshot(page);
	expect(snapshot.count).toBe(1);
	expect(snapshot.mediaCount).toBe(1);
});

test('les contrôles pilotent la session existante (play/pause, seek, suivant, volume)', async ({
	page
}) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await playAlbum(page);

	const state = page.getByTestId('audio-engine-state');
	const bar = page.getByTestId('now-playing-bar');

	// Pause depuis la barre : le média unique se met en pause.
	await bar.getByTestId('now-playing-playpause').click();
	await expect(state).toHaveAttribute('data-status', 'paused');
	await expect.poll(async () => (await audioSnapshot(page)).paused).toBe(true);

	// Lecture depuis la barre : same session, same élément.
	await bar.getByTestId('now-playing-playpause').click();
	await expect(state).toHaveAttribute('data-status', 'playing');
	await expect.poll(async () => (await audioSnapshot(page)).paused).toBe(false);

	// Seek : la barre applique la position au même `<audio>`.
	await bar.getByTestId('now-playing-progress').fill('50');
	await bar.getByTestId('now-playing-progress').dispatchEvent('change');
	await expect
		.poll(async () =>
			page.evaluate(() => document.querySelector<HTMLAudioElement>('audio')?.currentTime ?? 0)
		)
		.toBeGreaterThan(0.5);

	// Volume à 30 % puis coupure du son.
	await bar.getByTestId('now-playing-volume').fill('30');
	await expect
		.poll(async () => page.evaluate(() => document.querySelector<HTMLAudioElement>('audio')?.volume ?? -1))
		.toBeCloseTo(0.3, 2);
	await bar.getByTestId('now-playing-mute').click();
	await expect
		.poll(async () => page.evaluate(() => document.querySelector<HTMLAudioElement>('audio')?.muted ?? false))
		.toBe(true);

	// Suivant / précédent suivent la file partagée.
	await bar.getByTestId('now-playing-next').click();
	await expect(state).toHaveAttribute('data-index', '1');
	await expect(bar.getByTestId('now-playing-secondary')).toHaveText('Piste 2');

	await bar.getByTestId('now-playing-previous').click();
	await expect(state).toHaveAttribute('data-index', '0');
});

test('la barre survit aux navigations : même média, aucune coupure', async ({ page }) => {
	await playAlbum(page);

	// Marque l'élément vivant : une recréation perdrait la propriété.
	await page.evaluate(() => {
		const element = document.querySelector<HTMLAudioElement>('audio');
		if (element) (element as HTMLAudioElement & { __same?: boolean }).__same = true;
	});

	await page.goto('/web/#/home');
	await expect(page.getByTestId('home-page')).toBeVisible();
	await expect(page.getByTestId('now-playing-bar')).toBeVisible();

	const snapshot = await audioSnapshot(page);
	expect(snapshot.count).toBe(1);
	expect(snapshot.mediaCount).toBe(1);
	expect(snapshot.paused).toBe(false);
	expect(
		await page.evaluate(
			() =>
				(document.querySelector<HTMLAudioElement & { __same?: boolean }>('audio')?.__same ??
					false)
		)
	).toBe(true);

	await page.goto(`/web/#/music?tab=albums`);
	await expect(page.getByTestId('music-page')).toBeVisible();
	await expect(page.getByTestId('now-playing-bar')).toBeVisible();
	const afterMusic = await audioSnapshot(page);
	expect(afterMusic.count).toBe(1);
	expect(afterMusic.mediaCount).toBe(1);

	// Même identifiant de piste, index inchangé : la barre lit le même état.
	await expect(page.getByTestId('audio-engine-state')).toHaveAttribute('data-items', AUDIO_TRACK_IDS.join(','));
});

test('la barre ne recouvre pas la fin de la liste (390 et 1440)', async ({ page }) => {
	await playAlbum(page);
	await mockMediaGridRoutes(page);

	for (const width of [390, 1440]) {
		await page.setViewportSize({ width, height: 900 });
		await page.goto('/web/#/movies');
		await expect(page.getByTestId('media-grid')).toBeVisible();

		// Grille paginée (3 pages) : défiler jusqu'à ce que le nombre de cartes
		// soit stable, puis une dernière fois pour atteindre le vrai bas.
		let previous = 0;
		for (let attempt = 0; attempt < 10; attempt += 1) {
			await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
			await page.waitForTimeout(200);
			const count = await page.locator('[data-testid="media-grid-item"]').count();
			if (attempt > 0 && count === previous) break;
			previous = count;
		}
		await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
		await page.waitForTimeout(100);

		const measure = await page.evaluate(() => {
			const bar = document.querySelector<HTMLElement>('[data-testid="now-playing-bar"]');
			const shell = document.querySelector<HTMLElement>('.shell');
			const items = [...document.querySelectorAll<HTMLElement>('[data-testid="media-grid-item"]')];
			const last = items.at(-1);
			if (!bar || !shell || !last) return null;

			return {
				lastBottom: last.getBoundingClientRect().bottom,
				barTop: bar.getBoundingClientRect().top,
				barHeight: bar.getBoundingClientRect().height,
				padding: Number.parseFloat(getComputedStyle(shell).paddingBottom)
			};
		});

		expect(measure, `mesure absente à ${width}px`).not.toBeNull();
		// Le shell réserve exactement la hauteur publiée par la barre.
		expect(Math.abs((measure?.padding ?? 0) - (measure?.barHeight ?? 0))).toBeLessThanOrEqual(1);
		// Le bas du dernier élément reste au-dessus du haut de la barre (±1 px).
		expect((measure?.lastBottom ?? Infinity) - (measure?.barTop ?? 0)).toBeLessThanOrEqual(1);
	}
});

test('pas de reprise après rechargement, comme la référence', async ({ page }) => {
	await playAlbum(page);

	await page.reload();
	await expect(page.getByTestId('audio-engine-state')).toHaveAttribute('data-status', 'idle');
	await expect(page.getByTestId('now-playing-bar')).toHaveCount(0);
	await expect.poll(async () => (await audioSnapshot(page)).paused).toBe(true);
});

test('masquée en plein écran vidéo, un seul média actif', async ({ page }) => {
	await playAlbum(page);

	await page.goto(`/web/#/video?id=${DIRECT_ITEM_ID}`);
	await expect(page.getByTestId('video-page')).toBeVisible();
	await expect(page.getByTestId('now-playing-bar')).toHaveCount(0);

	// La vidéo démarre : la musique est en pause, jamais deux sorties actives.
	await expect(page.getByTestId('audio-engine-state')).toHaveAttribute('data-status', 'paused');
	await expect.poll(async () => (await audioSnapshot(page)).paused).toBe(true);
});

test.describe('barre now-playing — mobile', () => {
	test.use({ viewport: { width: 390, height: 844 } });

	test('compacte, expandable, sans débordement et cibles ≥ 44 px', async ({ page }) => {
		await playAlbum(page);

		const bar = page.getByTestId('now-playing-bar');
		await expect(bar).toBeVisible();

		// Compacte : pas de transport précédent/suivant ni volume tant que repliée.
		await expect(bar.getByTestId('now-playing-previous')).toBeHidden();
		await expect(bar.getByTestId('now-playing-expand')).toBeVisible();

		await bar.getByTestId('now-playing-expand').click();
		await expect(bar.getByTestId('now-playing-previous')).toBeVisible();
		await expect(bar.getByTestId('now-playing-next')).toBeVisible();
		await expect(bar.getByTestId('now-playing-volume')).toBeVisible();

		const overflow = await page.evaluate(
			() => document.documentElement.scrollWidth - document.documentElement.clientWidth
		);
		expect(overflow).toBe(0);

		const smallTargets = await page.evaluate(() => {
			const barElement = document.querySelector('[data-testid="now-playing-bar"]');
			if (!barElement) return ['barre absente'];
			return [...barElement.querySelectorAll('button, input[type="range"]')]
				.map((element) => {
					const box = element.getBoundingClientRect();
					return { box, label: element.getAttribute('data-testid') ?? element.tagName };
				})
				.filter(({ box }) => box.width < 44 || box.height < 44)
				.map(({ label, box }) => `${label}: ${Math.round(box.width)}×${Math.round(box.height)}`);
		});
		expect(smallTargets).toEqual([]);
	});
});

test.describe('porte visuelle barre now-playing', () => {
	mkdirSync(SCREENSHOTS, { recursive: true });

	const sizes = [
		{ name: '390x844', width: 390, height: 844 },
		{ name: '1440x900', width: 1440, height: 900 },
		{ name: '1920x1080', width: 1920, height: 1080 }
	];

	for (const size of sizes) {
		test(`captures ${size.name}`, async ({ page }) => {
			await page.setViewportSize({ width: size.width, height: size.height });
			await page.goto('/web/#/home');
			await expect(page.getByTestId('home-page')).toBeVisible();

			await page.goto(`/web/#/details?id=${AUDIO_ALBUM_ID}&audio=1`);
			await page.getByTestId('audio-dev-play-album').click();
			await expect(page.getByTestId('now-playing-bar')).toBeVisible();

			if (size.width <= 767) {
				await page.getByTestId('now-playing-expand').click();
			}

			// Défilement au bas de la page : la capture prouve que la dernière
			// piste reste au-dessus de la barre (padding du shell).
			await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
			await page.waitForTimeout(250);
			await page.screenshot({ path: `${SCREENSHOTS}/lecture-${size.name}.png` });

			await page.getByTestId('now-playing-playpause').click();
			await expect(page.getByTestId('audio-engine-state')).toHaveAttribute('data-status', 'paused');
			await page.screenshot({ path: `${SCREENSHOTS}/pause-${size.name}.png` });
		});
	}

	test('barre absente en plein écran vidéo', async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto(`/web/#/video?id=${DIRECT_ITEM_ID}`);
		await expect(page.getByTestId('video-page')).toBeVisible();
		await expect(page.getByTestId('now-playing-bar')).toHaveCount(0);
		await page.waitForTimeout(400);
		await page.screenshot({ path: `${SCREENSHOTS}/absente-video-1440x900.png` });
	});
});

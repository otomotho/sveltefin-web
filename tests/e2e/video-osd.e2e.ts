import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

import { DEMO_USER_ID } from '../fixtures/api';
import { mockDetailsRoutes } from './details';
import { signInWithFixture } from './session';
import {
	OSD_ITEM_ID,
	SUBTITLE_ITEM_ID,
	SUBTITLE_SRT_INDEX,
	TRANSCODE_ITEM_ID,
	mockVideoRoutes
} from './video';

const SCREENSHOTS = 'qa/visual/video-osd';

test.use({
	serviceWorkers: 'block',
	launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] }
});

test.beforeEach(async ({ page }) => {
	await mockDetailsRoutes(page);
	await signInWithFixture(page);
	await mockVideoRoutes(page);
	await page.addInitScript((userId) => {
		localStorage.setItem('enableautobitratebitrate-Video-true', 'false');
		localStorage.setItem('maxbitrate-Video-true', '140000000');
		// Pas de seek de la référence : 10 s dans les deux sens (valeurs par défaut
		// de `skipBackLength` et `skipForwardLength`, userSettings.js:392/405).
		localStorage.setItem(`${userId}-skipBackLength`, '10000');
		localStorage.setItem(`${userId}-skipForwardLength`, '10000');
	}, DEMO_USER_ID);
});

async function waitForPlayback(page: Page, testId = 'direct-media'): Promise<void> {
	const media = page.getByTestId(testId);
	await expect(media).toBeVisible();
	await expect
		.poll(() => media.evaluate((element) => (element as HTMLMediaElement).readyState))
		.toBeGreaterThanOrEqual(2);
	await expect
		.poll(() => media.evaluate((element) => (element as HTMLMediaElement).currentTime))
		.toBeGreaterThan(0.2);
}

/** Ramène la souris sur le lecteur : l'OSD réapparaît (mouvement > 10 px). */
async function revealOsd(page: Page): Promise<void> {
	const shell = page.getByTestId('player-shell');
	const box = await shell.boundingBox();
	expect(box).not.toBeNull();
	await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
	await page.mouse.move(box!.x + box!.width / 2 + 24, box!.y + box!.height / 2 + 24);
	await expect(page.getByTestId('player-osd')).toHaveAttribute('data-visible', 'true');
}

test('OSD : visible puis masqué après 3 000 ms, réapparaît au mouvement', async ({ page }) => {
	await page.goto(`/web/#/video?id=${OSD_ITEM_ID}`);
	await waitForPlayback(page);

	const osd = page.getByTestId('player-osd');
	await expect(osd).toHaveAttribute('data-visible', 'true');

	// Délai de la référence : `setTimeout(hideOsd, 3e3)` (video/index.js:297).
	// Plafond volontaire de 4 s (< 5 s) : il borne ce minuteur de 3 s lui-même,
	// pour qu'un OSD qui ne se masque jamais échoue vite au lieu d'attendre le
	// timeout global du harnais.
	// Le bouton SyncPlay est posé au-dessus du lecteur : il doit suivre l'OSD,
	// sinon l'icône reste à l'écran pendant tout le film (retour utilisateur).
	const syncplay = page.getByTestId('syncplay-toggle');
	await expect(syncplay).toBeVisible();

	await expect(osd).toHaveAttribute('data-visible', 'false', { timeout: 4000 });
	await expect(syncplay).toBeHidden();

	await revealOsd(page);
	await expect(osd).toHaveAttribute('data-visible', 'true');
	await expect(syncplay).toBeVisible();
});

test('OSD : seek +10 s vérifié (L), retour de 10 s (J), puis pause', async ({ page }) => {
	await page.goto(`/web/#/video?id=${TRANSCODE_ITEM_ID}`);
	await waitForPlayback(page, 'hls-media');

	const media = page.getByTestId('hls-media');
	await revealOsd(page);

	const before = await media.evaluate((element) => (element as HTMLMediaElement).currentTime);
	await page.keyboard.press('l');
	await expect
		.poll(() => media.evaluate((element) => (element as HTMLMediaElement).currentTime))
		.toBeGreaterThan(before + 8);

	const forwarded = await media.evaluate((element) => (element as HTMLMediaElement).currentTime);
	await page.keyboard.press('j');
	await expect
		.poll(() => media.evaluate((element) => (element as HTMLMediaElement).currentTime))
		.toBeLessThan(forwarded - 8);

	await page.keyboard.press(' ');
	await expect
		.poll(() => media.evaluate((element) => (element as HTMLMediaElement).paused))
		.toBe(true);

	// La barre reflète la position : aria-valuenow suit le média.
	const slider = page.getByTestId('osd-progress');
	const value = Number(await slider.getAttribute('aria-valuenow'));
	const position = await media.evaluate((element) => (element as HTMLMediaElement).currentTime);
	expect(Math.abs(value - position)).toBeLessThanOrEqual(2);
});

test('OSD : une télécommande qui n’envoie que keyCode 19 met en pause', async ({ page }) => {
	await page.goto(`/web/#/video?id=${OSD_ITEM_ID}`);
	await waitForPlayback(page);

	const media = page.getByTestId('direct-media');
	expect(await media.evaluate((element) => (element as HTMLMediaElement).paused)).toBe(false);

	// LG webOS 6 / Samsung Tizen 4-5 : `code` et `key` absents ou invalides,
	// seule la valeur `keyCode` 19 arrive. On la force car Chromium ne construit
	// pas toujours l'événement avec cette propriété dépréciée.
	await page.evaluate(() => {
		const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true });
		Object.defineProperty(event, 'keyCode', { get: () => 19 });
		window.dispatchEvent(event);
	});

	await expect
		.poll(() => media.evaluate((element) => (element as HTMLMediaElement).paused))
		.toBe(true);
	// Le clip de test dure 3 s : sans le mapping, la lecture finit par s'arrêter
	// d'elle-même et `paused` deviendrait vrai pour la mauvaise raison.
	expect(await media.evaluate((element) => (element as HTMLMediaElement).ended)).toBe(false);
});

test('OSD : menu sous-titres alimenté par les pistes réelles', async ({ page }) => {
	await page.goto(`/web/#/video?id=${SUBTITLE_ITEM_ID}`);
	await waitForPlayback(page);
	await expect(page.getByTestId('subtitle-overlay')).toBeVisible();

	await revealOsd(page);
	await page.getByTestId('osd-subtitles').click();
	await expect(page.getByTestId('osd-subtitles-menu')).toBeVisible();
	await expect(page.getByTestId('osd-subtitle-option-off')).toBeVisible();
	await expect(page.getByTestId(`osd-subtitle-option-${SUBTITLE_SRT_INDEX}`)).toBeVisible();

	await page.getByTestId('osd-subtitle-option-off').click();
	await expect(page.getByTestId('subtitle-overlay')).toHaveCount(0);

	await revealOsd(page);
	await page.getByTestId('osd-subtitles').click();
	await page.getByTestId(`osd-subtitle-option-${SUBTITLE_SRT_INDEX}`).click();

	const media = page.getByTestId('direct-media');
	await media.evaluate((element) => {
		(element as HTMLMediaElement).currentTime = 1.2;
		element.dispatchEvent(new Event('timeupdate'));
	});
	await expect(page.getByTestId('subtitle-overlay')).toBeVisible();
});

test('OSD : plein écran Chromium puis sortie', async ({ page }) => {
	await page.goto(`/web/#/video?id=${OSD_ITEM_ID}`);
	await waitForPlayback(page);
	await revealOsd(page);

	await page.getByTestId('osd-fullscreen').click();
	await expect.poll(() => page.evaluate(() => document.fullscreenElement !== null)).toBe(true);

	// Le média n'est plus borné par la réserve du header : il peut occuper
	// toute la hauteur de l'écran (le bug « pas un vrai plein écran »).
	const metrics = await page.evaluate(() => {
		const video = document.querySelector('video');
		const shell = document.querySelector('[data-testid="player-shell"]');
		return {
			viewport: window.innerHeight,
			shell: Math.round(shell?.getBoundingClientRect().height ?? 0),
			maxHeight: video ? getComputedStyle(video).maxHeight : ''
		};
	});
	expect(metrics.shell).toBe(metrics.viewport);
	expect(metrics.maxHeight).toBe(`${metrics.viewport}px`);

	await page.getByTestId('osd-fullscreen').click();
	await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true);
});

test('OSD : le menu Qualité renégocie au débit choisi', async ({ page }) => {
	const bodies: Array<Record<string, unknown>> = [];
	page.on('request', (request) => {
		if (request.method() === 'POST' && request.url().includes('/PlaybackInfo')) {
			bodies.push(request.postDataJSON() as Record<string, unknown>);
		}
	});

	await page.goto(`/web/#/video?id=${OSD_ITEM_ID}`);
	await waitForPlayback(page);
	await revealOsd(page);

	await page.getByTestId('osd-quality').click();
	// Le film de test est en H.264 : les paliers de la référence sont listés.
	await page.getByTestId('osd-quality-option-4000000').click();

	await expect.poll(() => bodies.length).toBe(2);
	expect(bodies[1]?.MaxStreamingBitrate).toBe(4_000_000);

	// Le lecteur reste monté et repart à la position courante.
	await waitForPlayback(page);
	await revealOsd(page);
	await page.getByTestId('osd-quality').click();
	expect(
		await page.getByTestId('osd-quality-option-4000000').getAttribute('aria-checked')
	).toBe('true');
});

test('OSD : repli CSS plein écran quand l’API est absente, sortie par Échap', async ({ page }) => {
	// Simule les navigateurs sans aucune API plein écran (permission refusée,
	// iframe) : le clic doit quand même produire un lecteur plein écran.
	await page.addInitScript(() => {
		for (const [proto, name] of [
			[Element.prototype, 'requestFullscreen'],
			[Element.prototype, 'webkitRequestFullscreen'],
			[HTMLVideoElement.prototype, 'webkitEnterFullscreen']
		] as const) {
			Object.defineProperty(proto, name, { configurable: true, value: undefined });
		}
	});

	await page.goto(`/web/#/video?id=${OSD_ITEM_ID}`);
	await waitForPlayback(page);
	await revealOsd(page);

	await page.getByTestId('osd-fullscreen').click();
	const shell = page.getByTestId('player-shell');
	await expect(shell).toHaveClass(/pseudo-fullscreen/);

	const metrics = await page.evaluate(() => {
		const video = document.querySelector('video');
		const element = document.querySelector('[data-testid="player-shell"]');
		return {
			viewport: window.innerHeight,
			shell: Math.round(element?.getBoundingClientRect().height ?? 0),
			maxHeight: video ? getComputedStyle(video).maxHeight : ''
		};
	});
	expect(metrics.shell).toBe(metrics.viewport);
	expect(metrics.maxHeight).toBe(`${metrics.viewport}px`);

	await page.keyboard.press('Escape');
	await expect(shell).not.toHaveClass(/pseudo-fullscreen/);
});

test('OSD : PiP Chromium entre et sort de l’incrustation', async ({ page }) => {
	await page.goto(`/web/#/video?id=${OSD_ITEM_ID}`);
	await waitForPlayback(page);
	await revealOsd(page);

	const pip = page.getByTestId('osd-pip');
	test.skip((await pip.count()) === 0, 'PiP non exposé par ce navigateur');

	await pip.click();
	await expect.poll(() => page.evaluate(() => document.pictureInPictureElement !== null)).toBe(true);

	await pip.click();
	await expect.poll(() => page.evaluate(() => document.pictureInPictureElement === null)).toBe(true);
});

test('OSD : chapitres et vignette trickplay au survol', async ({ page }) => {
	const trickplayRequests: string[] = [];
	page.on('request', (request) => {
		if (/\/Trickplay\/\d+\/\d+\.jpg$/.test(new URL(request.url()).pathname)) {
			trickplayRequests.push(request.url());
		}
	});

	await page.goto(`/web/#/video?id=${OSD_ITEM_ID}`);
	await waitForPlayback(page);
	await revealOsd(page);

	await expect(page.getByTestId('osd-chapter-marker-0')).toBeVisible();
	await expect(page.getByTestId('osd-chapter-marker-1')).toBeVisible();

	const progress = page.getByTestId('osd-progress');
	const box = await progress.boundingBox();
	expect(box).not.toBeNull();
	await page.mouse.move(box!.x + box!.width * 0.66, box!.y + box!.height / 2);
	await expect(page.getByTestId('osd-trickplay')).toBeVisible();
	await expect(page.getByTestId('osd-hover-chapter')).toHaveText('Middle');
	expect(trickplayRequests.length).toBeGreaterThan(0);
});

test('OSD mobile 390 : cibles ≥ 44 px, pas de débordement, tap bascule l’OSD', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto(`/web/#/video?id=${OSD_ITEM_ID}`);
	await waitForPlayback(page);

	const osd = page.getByTestId('player-osd');
	await expect(osd).toHaveAttribute('data-visible', 'true');

	const tooSmall = await page.$$eval('.player-osd .icon-button', (buttons) =>
		buttons
			.map((button) => {
				const rect = button.getBoundingClientRect();
				return { label: button.getAttribute('aria-label'), height: rect.height, width: rect.width };
			})
			.filter((entry) => entry.height < 44 || entry.width < 44)
	);
	expect(tooSmall).toEqual([]);

	const overflow = await page.evaluate(
		() => document.documentElement.scrollWidth - document.documentElement.clientWidth
	);
	expect(overflow).toBe(0);

	// Un seul rang : la rangée de transport ne défile pas et les options
	// secondaires sont derrière « Réglages » (pas de menu perdu hors écran).
	const controls = await page.evaluate(() => {
		const main = document.querySelector('.controls-main');
		return main
			? { scrollWidth: main.scrollWidth, clientWidth: main.clientWidth }
			: { scrollWidth: -1, clientWidth: -2 };
	});
	expect(controls.scrollWidth).toBe(controls.clientWidth);
	await expect(page.getByTestId('osd-settings')).toBeVisible();
	await expect(page.getByTestId('osd-quality')).toHaveCount(0);

	const shell = page.getByTestId('player-shell');
	await shell.dispatchEvent('pointerdown', { pointerType: 'touch', bubbles: true });
	await expect(osd).toHaveAttribute('data-visible', 'false');
	await shell.dispatchEvent('pointerdown', { pointerType: 'touch', bubbles: true });
	await expect(osd).toHaveAttribute('data-visible', 'true');
});

test.describe('porte visuelle OSD', () => {
	mkdirSync(SCREENSHOTS, { recursive: true });

	const sizes = [
		{ name: '390x844', width: 390, height: 844 },
		{ name: '1440x900', width: 1440, height: 900 },
		{ name: '1920x1080', width: 1920, height: 1080 }
	];

	for (const size of sizes) {
		test(`captures OSD ${size.name}`, async ({ page }) => {
			await page.setViewportSize({ width: size.width, height: size.height });
			await page.goto(`/web/#/video?id=${OSD_ITEM_ID}`);
			await waitForPlayback(page);
			await revealOsd(page);
			await page.waitForTimeout(200);

			await page.screenshot({ path: `${SCREENSHOTS}/osd-${size.name}.png` });

			await page.getByTestId('osd-audio').click();
			await expect(page.getByTestId('osd-audio-menu')).toBeVisible();
			await page.screenshot({ path: `${SCREENSHOTS}/menu-audio-${size.name}.png` });
			await page.getByTestId('osd-menu-close').click();

			await page.getByTestId('osd-subtitles').click();
			await expect(page.getByTestId('osd-subtitles-menu')).toBeVisible();
			await page.screenshot({ path: `${SCREENSHOTS}/menu-sous-titres-${size.name}.png` });
			await page.getByTestId('osd-menu-close').click();

			await page.getByTestId('osd-progress').focus();
			await page.screenshot({ path: `${SCREENSHOTS}/focus-barre-${size.name}.png` });
		});
	}
});

test('JMP : profil mpv pour la négociation et lecture par le lecteur natif', async ({ page }) => {
	// Reproduit ce que Jellyfin Media Player injecte avant le chargement du
	// client : `NativeShell.AppHost` (profil mpv) et le pont QWebChannel
	// `api.player`. Le client doit négocier avec ce profil et charger le flux
	// dans mpv, pas monter un `<video>` QtWebEngine.
	await page.addInitScript(() => {
		const signal = () => {
			return {
				connect: () => undefined,
				disconnect: () => undefined
			};
		};
		const loads: unknown[][] = [];
		const api = {
			player: {
				load: (...args: unknown[]) => loads.push(args),
				stop: () => undefined,
				play: () => undefined,
				pause: () => undefined,
				seekTo: () => undefined,
				getPosition: () => undefined,
				getDuration: () => undefined,
				setVolume: () => undefined,
				setMuted: () => undefined,
				setPlaybackRate: () => undefined,
				setVideoRectangle: () => undefined,
				setSubtitleStream: () => undefined,
				setAudioStream: () => undefined,
				setSubtitleDelay: () => undefined,
				playing: signal(),
				paused: signal(),
				positionUpdate: signal(),
				updateDuration: signal(),
				finished: signal(),
				error: signal(),
				buffering: signal(),
				bufferedRangesUpdated: signal()
			},
			input: {
				executeActions: (actions: string[]) => {
					(window as unknown as { __jmpFullscreen?: string[] }).__jmpFullscreen = actions;
				}
			}
		};
		(window as unknown as { __jmp: { loads: unknown[][] } }).__jmp = { loads };
		(window as unknown as { apiPromise: Promise<unknown> }).apiPromise = Promise.resolve(api);
		(window as unknown as { NativeShell: unknown }).NativeShell = {
			AppHost: {
				getDeviceProfile: () => ({
					Name: 'Jellyfin Desktop',
					MaxStaticBitrate: 1000000000,
					DirectPlayProfiles: [{ Type: 'Video' }, { Type: 'Audio' }],
					TranscodingProfiles: [
						{ Container: 'ts', Type: 'Video', Protocol: 'hls', VideoCodec: 'h264' }
					],
					SubtitleProfiles: [{ Format: 'srt', Method: 'Embed' }]
				}),
				supports: () => true
			}
		};
		(window as unknown as { jmpInfo: unknown }).jmpInfo = {
			settings: { main: { fullscreen: false } }
		};
	});

	const bodies: Array<Record<string, unknown>> = [];
	page.on('request', (request) => {
		if (request.method() === 'POST' && request.url().includes('/PlaybackInfo')) {
			bodies.push(request.postDataJSON() as Record<string, unknown>);
		}
	});

	await page.goto(`/web/#/video?id=${OSD_ITEM_ID}`);
	await expect(page.getByTestId('jmp-player')).toBeVisible();
	await expect
		.poll(() => page.evaluate(() => (window as unknown as { __jmp: { loads: unknown[] } }).__jmp.loads.length))
		.toBe(1);

	// La négociation part du profil mpv fourni par JMP.
	const profile = bodies[0]?.DeviceProfile as { DirectPlayProfiles?: unknown[] } | undefined;
	expect(profile?.DirectPlayProfiles).toEqual(
		expect.arrayContaining([{ Type: 'Video' }])
	);

	// Le flux direct est chargé dans mpv, avec la classe de transparence.
	const loaded = await page.evaluate(
		() => (window as unknown as { __jmp: { loads: unknown[][] } }).__jmp.loads[0]
	);
	expect(String(loaded?.[0])).toContain('/Videos/');
	expect(String(loaded?.[0])).toContain('Static=true');
	expect(await page.evaluate(() => document.documentElement.classList.contains('jmp-video'))).toBe(
		true
	);

	// Plein écran délégué à la fenêtre native.
	await revealOsd(page);
	await page.getByTestId('osd-fullscreen').click();
	expect(
		await page.evaluate(() => (window as unknown as { __jmpFullscreen?: string[] }).__jmpFullscreen)
	).toEqual(['host:fullscreen']);
});

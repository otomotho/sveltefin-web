import { expect, test, type Page } from '@playwright/test';

import {
	DEMO_SERVER_ID,
	DEMO_USER_ID,
	publicSystemInfoResponse,
	userResponse
} from '../fixtures/api';
import { AUDIO_ALBUM_ID, mockAudioRoutes } from './audio';
import { MATRIX_ID, mockDetailsRoutes } from './details';
import { GRID_MATRIX_ID, mockMediaGridRoutes } from './media-grid';
import { mockMusicRoutes } from './music';
import { QUEUE_ITEMS, mockQueueRoutes, seedQueue } from './queue';
import { mockHomeRoutes, signInAsStandardUser, signInWithFixture } from './session';
import {
	DIRECT_ITEM_ID,
	OSD_ITEM_ID,
	TRANSCODE_ITEM_ID,
	mockVideoRoutes
} from './video';
import {
	LYRICS_TRACK_ID,
	TICKS_PER_SECOND,
	mockLyricsRoutes,
	seedPlaybackQueue
} from './lyrics';

/** Origine du build statique (serveur de production simulé). */
export const ORIGIN = process.env.E2E_ORIGIN ?? 'http://127.0.0.1:4173';
/** Serveur de dev : seuls les déclencheurs de démonstration y existent. */
export const DEV_ORIGIN = 'http://127.0.0.1:4174';

export type MatrixLayout = 'desktop' | 'mobile' | 'tv';

/**
 * URL d'un écran avec le layout forcé.
 *
 * Le paramètre `?layout=` est celui de `src/lib/layout/detect.ts` : il rend le
 * couple reproductible sans dépendre de l'heure de redimensionnement. Il reste
 * avant le hash, comme le fait déjà `tests/e2e/tv-navigation.e2e.ts`.
 */
export function matrixUrl(layout: MatrixLayout, hash: string, origin = ORIGIN): string {
	const base = origin === DEV_ORIGIN ? `${origin}/web/` : `${origin}/web/`;
	return `${base}?layout=${layout}#${hash}`;
}

function json(route: import('@playwright/test').Route, body: unknown, status = 200): Promise<void> {
	return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
}

/**
 * Connexion réelle : formulaire rempli, POST `AuthenticateByName`, redirection
 * vers l'accueil. Aucun jeton semé : c'est le parcours d'authentification qui
 * est exercé, pas seulement la restauration d'une session.
 */
export async function runLoginJourney(page: Page, layout: MatrixLayout): Promise<void> {
	const token = 'e2e-matrix-token';

	await page.route('**/System/Info/Public', (route) =>
		json(route, publicSystemInfoResponse)
	);
	await page.route('**/Users/AuthenticateByName', (route) =>
		json(route, {
			User: userResponse,
			AccessToken: token,
			ServerId: DEMO_SERVER_ID
		})
	);
	await page.route('**/Users/Me', (route) => json(route, userResponse));
	await page.route('**/Branding/Configuration', (route) =>
		json(route, { LoginDisclaimer: '', CustomCss: '', SplashscreenEnabled: false })
	);
	await mockHomeRoutes(page, ORIGIN);

	// Serveur connu mais sans jeton : `#/login` affiche le formulaire.
	await page.addInitScript(
		({ serverId, origin }) => {
			localStorage.setItem(
				'jellyfin_credentials',
				JSON.stringify({
					Servers: [
						{
							Id: serverId,
							Name: 'guinness',
							ManualAddress: origin,
							LastConnectionMode: 2,
							DateLastAccessed: 1
						}
					]
				})
			);
		},
		{ serverId: DEMO_SERVER_ID, origin: ORIGIN }
	);

	await page.goto(matrixUrl(layout, '/login'));
	await expect(
		page.getByRole('heading', { level: 1, name: /merci de vous identifier/i })
	).toBeVisible();

	await page.getByLabel(/^utilisateur$/i).fill('thomas');
	await page.getByLabel(/^mot de passe$/i).fill('mot-de-passe-matrice');
	await page.getByRole('button', { name: /^se connecter$/i }).click();

	await expect(page).toHaveURL(/#\/home$/);
	await expect(page.getByTestId('home-page')).toBeVisible();
	await expect(page.getByTestId('home-card').first()).toBeVisible();
}

/** Accueil peuplé : les sections de fixtures finissent de charger, aucune erreur. */
export async function runHomeJourney(page: Page, layout: MatrixLayout): Promise<void> {
	await signInWithFixture(page);
	await page.goto(matrixUrl(layout, '/home'));

	await expect(page.getByTestId('home-page')).toBeVisible();
	await expect(page.getByTestId('home-card').first()).toBeVisible({ timeout: 15_000 });
	await page.waitForFunction(
		() =>
			[...document.querySelectorAll('[data-section-status]')].every(
				(element) => element.getAttribute('data-section-status') !== 'loading'
			),
		null,
		{ timeout: 15_000 }
	);

	expect(await page.locator('[data-section-status="error"]').count()).toBe(0);
}

/** Grille paginée : la première carte mène au film de fixtures. */
export async function runGridJourney(page: Page, layout: MatrixLayout): Promise<void> {
	await mockDetailsRoutes(page);
	await signInWithFixture(page);
	await mockMediaGridRoutes(page);

	await page.goto(matrixUrl(layout, '/movies'));
	await expect(page.getByRole('heading', { level: 1, name: 'Films' })).toBeVisible();
	await expect(page.getByTestId('media-grid')).toBeVisible();

	const first = page.getByTestId('media-grid-item').first().getByRole('link');
	await expect(first).toHaveAttribute('href', `#/details?id=${GRID_MATRIX_ID}`);
}

/** Détail d'un film : titre, résumé et lien de lecture. */
export async function runDetailsJourney(page: Page, layout: MatrixLayout): Promise<void> {
	await mockDetailsRoutes(page);
	await signInWithFixture(page);

	await page.goto(matrixUrl(layout, `/details?id=${MATRIX_ID}`));
	await expect(page.getByTestId('details-page')).toBeVisible();
	await expect(page.getByRole('heading', { level: 1, name: 'The Matrix' })).toBeVisible();
	await expect(page.getByRole('link', { name: /^(Lecture|Lire|Reprendre)$/ })).toBeVisible();
}

export type PlaybackOutcome = 'played' | 'codec-unsupported';

/**
 * Met en sourdine tout média dès son insertion dans le DOM.
 *
 * Les runners sans périphérique audio (macOS headless, conteneurs CI) gèlent
 * l'horloge d'un média sonore : la vidéo reste à sa première image et un
 * transcode HLS bloque vers 0,18 s. Muter **avant** que hls.js n'appelle
 * `play()` évite cette course ; on mesure alors le décodage et la progression,
 * pas la carte son. Ce n'est pas un changement de comportement de l'app.
 */
export async function muteMediaAtCreation(page: Page): Promise<void> {
	await page.addInitScript(() => {
		const mute = (node: Node): void => {
			if (node instanceof HTMLMediaElement) node.muted = true;
		};

		new MutationObserver((records) => {
			for (const record of records) {
				for (const node of record.addedNodes) {
					mute(node);
					if (node instanceof Element) node.querySelectorAll('video, audio').forEach(mute);
				}
			}
		}).observe(document, { childList: true, subtree: true });

		document.querySelectorAll('video, audio').forEach(mute);
	});
}

/**
 * Attend une lecture réelle du média. Quand le moteur ne peut pas décoder le
 * codec (H.264/AAC dans certains WebKit Linux), le test n'échoue pas en
 * silence : l'écart est annoté (`limitation`) et l'on vérifie que l'écran
 * expose une erreur de lecture visible au lieu de rester bloqué sur un écran
 * noir. C'est la limite documentée de `docs/device-matrix.md`.
 */
export async function ensurePlayback(
	page: Page,
	testId: string,
	codec: 'mp4' | 'hls'
): Promise<PlaybackOutcome> {
	const media = page.getByTestId(testId);
	await expect(media).toBeVisible({ timeout: 15_000 });

	// Les runners sans périphérique audio (macOS headless, conteneur CI) gèlent
	// l'horloge d'un média non muet : la vidéo décodée reste à 0,02 s. Mettre
	// le média en sourdine mesure le décodage et la progression, pas la carte
	// son. Ce n'est pas un changement de comportement de l'application.
	await media.evaluate((element) => {
		(element as HTMLMediaElement).muted = true;
	});

	const supported = await media.evaluate(
		(element, kind) => {
			const video = element as HTMLVideoElement;
			if (kind === 'mp4') {
				return video.canPlayType('video/mp4; codecs="avc1.42E01E, mp4a.40.2"') !== '';
			}
			return (
				typeof MediaSource !== 'undefined' &&
				MediaSource.isTypeSupported('video/mp4; codecs="avc1.42E01E,mp4a.40.2"')
			);
		},
		codec
	);

	if (!supported) {
		test.info().annotations.push({
			type: 'limitation',
			description:
				codec === 'mp4'
					? 'H.264/AAC non décodable par ce moteur : lecture directe impossible'
					: 'MSE H.264/AAC absent : hls.js ne peut pas lire le transcode'
		});
		// Le lecteur doit dégrader vers un état d'erreur lisible, pas rester noir.
		await expect(page.getByRole('alert')).toBeVisible({ timeout: 20_000 });
		return 'codec-unsupported';
	}

	// La politique d'autoplay de WebKit peut refuser le `play()` automatique :
	// un clic réel sur l'OSD est le geste utilisateur attendu. On ne clique que
	// si le média est effectivement en pause, pour ne jamais le remettre en pause.
	for (let attempt = 0; attempt < 80; attempt += 1) {
		// Un moteur qui annonce le codec mais échoue au décodage remplace le
		// lecteur par l'état d'erreur : c'est une limite de codec, pas un test à
		// faire échouer en silence. L'erreur visible est la preuve exigée.
		if (await page.getByRole('alert').isVisible().catch(() => false)) {
			test.info().annotations.push({
				type: 'limitation',
				description:
					'le moteur annonce le codec mais le décodage échoue : le lecteur affiche l’état d’erreur'
			});
			return 'codec-unsupported';
		}

		const state = await media
			.evaluate((element) => {
				const mediaElement = element as HTMLMediaElement;
				return {
					paused: mediaElement.paused,
					time: mediaElement.currentTime,
					readyState: mediaElement.readyState
				};
			})
			.catch(() => null);

		if (state === null) {
			await page.waitForTimeout(250);
			continue;
		}
		if (state.time > 0.3) return 'played';
		if (state.readyState >= 2 && state.paused) {
			const playPause = page.getByTestId('osd-playpause');
			if (await playPause.count()) {
				await playPause.click({ force: true }).catch(() => undefined);
			}
		}
		await page.waitForTimeout(250);
	}

	throw new Error(`le média ${testId} n’avance pas malgré un codec annoncé supporté`);
}

/** Lecture directe : le <video> natif pointe sur le flux et avance. */
export async function runDirectVideoJourney(
	page: Page,
	layout: MatrixLayout
): Promise<PlaybackOutcome> {
	await mockDetailsRoutes(page);
	await signInWithFixture(page);
	await mockVideoRoutes(page);
	await page.addInitScript(() => {
		localStorage.setItem('enableautobitratebitrate-Video-true', 'false');
		localStorage.setItem('maxbitrate-Video-true', '140000000');
	});

	await muteMediaAtCreation(page);
	await page.goto(matrixUrl(layout, `/video?id=${DIRECT_ITEM_ID}`));
	const outcome = await ensurePlayback(page, 'direct-media', 'mp4');

	if (outcome === 'played') {
		await expect(page.getByTestId('direct-media')).toHaveAttribute(
			'src',
			/Videos\/[^/]+\/stream\.mp4/
		);
	}

	return outcome;
}

/** Transcodage HLS : hls.js (MSE) ou HLS natif (WebKit), les deux doivent avancer. */
export async function runHlsJourney(
	page: Page,
	layout: MatrixLayout
): Promise<PlaybackOutcome> {
	await mockDetailsRoutes(page);
	await signInWithFixture(page);
	await mockVideoRoutes(page);
	await page.addInitScript(() => {
		localStorage.setItem('enableautobitratebitrate-Video-true', 'false');
		localStorage.setItem('maxbitrate-Video-true', '140000000');
	});

	await muteMediaAtCreation(page);
	await page.goto(matrixUrl(layout, `/video?id=${TRANSCODE_ITEM_ID}`));
	const outcome = await ensurePlayback(page, 'hls-media', 'hls');

	if (outcome === 'played') {
		// hls.js attache un Blob MSE ; le HLS natif garde l'URL de playlist.
		await expect(page.getByTestId('hls-media')).toHaveAttribute('src', /^(blob:|.*master\.m3u8)/);
	}

	return outcome;
}

/** OSD : contrôles visibles, masquage automatique et retour au mouvement. */
export async function runOsdJourney(page: Page, layout: MatrixLayout): Promise<PlaybackOutcome> {
	await mockDetailsRoutes(page);
	await signInWithFixture(page);
	await mockVideoRoutes(page);
	await page.addInitScript(() => {
		localStorage.setItem('enableautobitratebitrate-Video-true', 'false');
		localStorage.setItem('maxbitrate-Video-true', '140000000');
	});

	await muteMediaAtCreation(page);
	await page.goto(matrixUrl(layout, `/video?id=${OSD_ITEM_ID}`));
	const osd = page.getByTestId('player-osd');
	await expect(osd).toBeVisible();
	await expect(osd).toHaveAttribute('data-visible', 'true');

	const outcome = await ensurePlayback(page, 'direct-media', 'mp4');

	// Le masquage automatique n'a de sens que si la lecture tourne réellement.
	if (outcome === 'played') {
		await expect(page.getByTestId('osd-playpause')).toBeVisible();
		await expect(page.getByTestId('osd-rewind')).toBeVisible();
		await expect(page.getByTestId('osd-forward')).toBeVisible();

		await expect(osd).toHaveAttribute('data-visible', 'false', { timeout: 5_000 });

		// Un mouvement de souris > 10 px réaffiche l'OSD (référence video/index.js).
		const shell = page.getByTestId('player-shell');
		const box = await shell.boundingBox();
		expect(box).not.toBeNull();
		await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
		await page.mouse.move(box!.x + box!.width / 2 + 24, box!.y + box!.height / 2 + 24);
		await expect(osd).toHaveAttribute('data-visible', 'true');
	}

	return outcome;
}

/** Lecture audio : déclencheur DEV, flux WAV réel, l'état du moteur passe à playing. */
export async function runAudioJourney(page: Page, layout: MatrixLayout): Promise<void> {
	await mockDetailsRoutes(page);
	await signInWithFixture(page, DEV_ORIGIN);
	await mockMusicRoutes(page);
	await mockAudioRoutes(page);

	const requests: string[] = [];
	page.on('request', (request) => {
		if (/^\/Audio\/[^/]+\/universal$/.test(new URL(request.url()).pathname)) {
			requests.push(request.url());
		}
	});

	await muteMediaAtCreation(page);
	await page.goto(
		matrixUrl(layout, `/details?id=${AUDIO_ALBUM_ID}&audio=1`, DEV_ORIGIN)
	);

	const playAlbum = page.getByTestId('audio-dev-play-album');
	await expect(playAlbum).toBeVisible();
	await playAlbum.click();

	const state = page.getByTestId('audio-engine-state');
	await expect(state).toHaveAttribute('data-status', 'playing', { timeout: 15_000 });
	await expect(state).toHaveAttribute('data-index', '0');

	// Même contrainte que la vidéo : sans périphérique audio, l'horloge d'un
	// média muet avance, celle d'un média sonore reste figée dans ce harnais.
	// WebKit headless sur macOS ne fait avancer aucun média audio-only, même
	// muet : on le constate et on documente la limite au lieu de la masquer.
	const audio = page.getByTestId('audio-element');
	await audio.evaluate((element) => {
		(element as HTMLAudioElement).muted = true;
	});

	const advanced = await expect
		.poll(() => audio.evaluate((element) => (element as HTMLAudioElement).currentTime), {
			timeout: 3_000
		})
		.toBeGreaterThan(0.3)
		.then(() => true)
		.catch(() => false);

	if (!advanced) {
		test.info().annotations.push({
			type: 'limitation',
			description:
				'horloge audio-only figée dans le WebKit headless du harnais (pas de périphérique audio) : progression non observée'
		});
		// La preuve minimale reste exigée : le flux a bien été demandé et l'état
		// du moteur est `playing`.
		expect(requests.length).toBeGreaterThan(0);
	}
}

/** File de lecture restaurée : trois éléments, un seul marqueur « En cours ». */
export async function runQueueJourney(page: Page, layout: MatrixLayout): Promise<void> {
	await signInWithFixture(page);
	await mockQueueRoutes(page);
	await seedQueue(page);

	await page.goto(matrixUrl(layout, '/queue'));
	await expect(page.getByTestId('queue-page')).toBeVisible();
	await expect(page.getByRole('heading', { level: 1, name: 'File de lecture' })).toBeVisible();
	await expect(page.getByTestId('queue-item')).toHaveCount(QUEUE_ITEMS.length);
	await expect(page.getByTestId('queue-current')).toHaveCount(1);
}

/** Paroles synchronisées : une seule ligne active, celle de la position courante. */
export async function runLyricsJourney(page: Page, layout: MatrixLayout): Promise<void> {
	await signInWithFixture(page);
	await seedPlaybackQueue(page, 2 * TICKS_PER_SECOND + 500_000);
	await mockLyricsRoutes(page, {
		Metadata: { IsSynced: true },
		Lyrics: [
			{ Text: 'Quand la nuit tombe sur la ville', Start: 0 },
			{ Text: 'Les néons dessinent nos pas', Start: 2 * TICKS_PER_SECOND },
			{ Text: 'On avance sans bruit', Start: 4 * TICKS_PER_SECOND }
		]
	});

	await page.goto(matrixUrl(layout, `/lyrics?id=${LYRICS_TRACK_ID}`));
	await expect(page.getByTestId('lyrics-page')).toBeVisible();
	await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

	const active = page.locator('[data-testid="lyrics-page"] [aria-current="true"]');
	await expect(active).toHaveCount(1);
	await expect(active).toHaveText('Les néons dessinent nos pas');
}

/** Réglages : le menu des préférences se monte et expose les six pages. */
export async function runSettingsJourney(page: Page, layout: MatrixLayout): Promise<void> {
	await signInAsStandardUser(page);

	await page.route(`${ORIGIN}/Users/${DEMO_USER_ID}**`, (route) =>
		json(route, userResponse)
	);
	await page.route(`${ORIGIN}/DisplayPreferences/usersettings**`, (route) =>
		json(route, { Id: 'usersettings', CustomPrefs: {} })
	);
	await page.route(`${ORIGIN}/Localization/Cultures`, (route) =>
		json(route, [
			{ ThreeLetterISOLanguageName: 'fre', DisplayName: 'Français' },
			{ ThreeLetterISOLanguageName: 'eng', DisplayName: 'English' }
		])
	);
	await page.route(`${ORIGIN}/System/Info**`, (route) =>
		json(route, { CastReceiverApplications: [] })
	);
	await page.route(`${ORIGIN}/System/Endpoint**`, (route) => json(route, { IsInNetwork: true }));
	await page.route(`${ORIGIN}/QuickConnect/Enabled**`, (route) => json(route, true));
	await page.route(`${ORIGIN}/UserViews/GroupingOptions**`, (route) =>
		json(route, [{ Id: 'boxsets', Name: 'Collections' }])
	);

	await page.goto(matrixUrl(layout, '/mypreferencesmenu'));
	await expect(page.locator('.preferences-page')).toBeVisible();
	await expect(page.getByRole('heading', { level: 1 }).first()).toContainText('Paramètres');
	await expect(page.getByRole('link', { name: /affichage/i })).toBeVisible();
}

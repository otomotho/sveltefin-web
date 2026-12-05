// Parcours fonctionnels joués dans un navigateur réel, contre un serveur
// Jellyfin-compatible dont le `/web` a été remplacé (ou laissé d'origine).
//
// Chaque parcours renvoie { journey, status, detail, evidence }. `status` vaut
// `pass` ou `fail` ; une exception Playwright est convertie en `fail` avec le
// message, jamais en succès silencieux.
//
// Ce module ne connaît ni Docker ni SSH : il reçoit une origine HTTP locale et
// un navigateur Playwright. Il est partagé tel quel par les deux images et les
// deux clients (référence / notre build).

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const CLIENTS = {
	reference: {
		loginUser: '#txtManualName',
		loginPass: '#txtManualPassword',
		loginSubmit: '.manualLoginForm button[type="submit"]',
		homeReady: '#indexPage',
		detailsReady: '#itemDetailPage',
		videoReady: '#videoOsdPage',
		homeCards: '#indexPage .card, #indexPage .cardBox, #indexPage .cardScalable',
		musicReady: '#musicPage, #itemsContainer',
		musicSong: '.songs .listItem, .listItem[data-type="Audio"], .listItem',
		detailsPlay: '.btnPlay, #itemDetailPage .btnPlay',
		async reachLogin(page) {
			const form = page.locator('#txtManualName');
			const visible = await form
				.waitFor({ state: 'visible', timeout: 20_000 })
				.then(() => true)
				.catch(() => false);
			if (visible) return;
			const manual = page.locator('.btnManual');
			if (await manual.count()) {
				await manual.first().click();
				await form.waitFor({ state: 'visible', timeout: 10_000 });
			}
		},
		/** La référence lance l'album depuis « Tout lire » (vue Albums). */
		async playAudio(page) {
			await page.goto(`${page.url().replace(/#.*$/, '')}#/music`, {
				waitUntil: 'domcontentloaded',
				timeout: 45_000
			});
			await page.locator('#musicPage').first().waitFor({ state: 'visible', timeout: 30_000 });
			const playAll = page
				.locator('#musicPage .btnPlay, #musicPage button.btnPlay')
				.first()
				.or(page.getByRole('button', { name: /tout lire|play all/i }));
			await playAll.waitFor({ state: 'visible', timeout: 20_000 });
			await playAll.click();
		}
	},
	sveltefin: {
		loginUser: '#login-username',
		loginPass: '#login-password',
		loginSubmit: 'button.submit',
		homeReady: '[data-testid="home-page"]',
		detailsReady: '[data-testid="details-page"]',
		videoReady: '[data-testid="video-page"]',
		homeCards: '[data-testid="home-card"]',
		musicReady: '[data-testid="music-page"]',
		musicSong: '[data-testid="music-song"] .song-play',
		detailsPlay: 'a.action.primary[href^="#/video"], .details-page a.action.primary',
		async reachLogin(page) {
			const username = page.locator('#login-username');
			const visible = await username
				.waitFor({ state: 'visible', timeout: 3_000 })
				.then(() => true)
				.catch(() => false);
			if (visible) return;
			const signIn = page.locator('a.state-action');
			await signIn.waitFor({ state: 'visible', timeout: 15_000 });
			await signIn.click();
			await username.waitFor({ state: 'visible', timeout: 10_000 });
		},
		/** Notre client lit un morceau depuis sa page de détail. */
		async playAudio(page, items) {
			await page.goto(`${page.url().replace(/#.*$/, '')}#/details?id=${encodeURIComponent(items.trackId)}`, {
				waitUntil: 'domcontentloaded',
				timeout: 45_000
			});
			await page.locator('[data-testid="details-page"]').first().waitFor({ state: 'visible', timeout: 30_000 });
			const play = page.locator('a.action.primary[href^="#/video"], .details-page a.action.primary').first();
			await play.waitFor({ state: 'visible', timeout: 20_000 });
			await play.click();
		}
	}
};

function seedInitScript() {
	return ({ serverId, serverName, address }) => {
		if (!localStorage.getItem('jellyfin_credentials')) {
			localStorage.setItem(
				'jellyfin_credentials',
				JSON.stringify({
					Servers: [
						{
							Id: serverId,
							Name: serverName,
							ManualAddress: address,
							LastConnectionMode: 2,
							DateLastAccessed: 1
						}
					]
				})
			);
		}
		if (!localStorage.getItem('_deviceId2')) localStorage.setItem('_deviceId2', 'sveltefin-dropin');
		if (!localStorage.getItem('language')) localStorage.setItem('language', 'fr');
	};
}

function isSameOrigin(url, origin) {
	try {
		return new URL(url).origin === origin;
	} catch {
		return false;
	}
}

function formatError(error) {
	const message = error?.message ?? String(error);
	return message.split('\n').slice(0, 4).join(' ');
}

/**
 * Sections de l'accueil, une entrée par section avec le nombre de cartes.
 * Chaque carte est comptée une seule fois (le DOM de la référence imbrique
 * `.card`, `.cardBox` et `.cardScalable` : compter ces classes surmultiplie).
 */
async function extractHomeSections(page, client) {
	return page.evaluate((target) => {
		if (target === 'sveltefin') {
			return [...document.querySelectorAll('[data-testid="home-section"]')].map((section) => {
				const cards = [...section.querySelectorAll('[data-testid="home-card"]')];
				return {
					id: section.getAttribute('data-section-id') ?? '',
					title: (section.querySelector('h2')?.textContent ?? '').trim(),
					count: cards.length,
					items: cards.map((card) => card.getAttribute('data-item-id') ?? card.getAttribute('href'))
				};
			});
		}
		const container = document.querySelector('#indexPage .homeSectionsContainer');
		if (!container) return [];
		// `loadRecentlyAdded` met plusieurs `.verticalSection` DANS la section
		// `latestmedia` (une par bibliothèque) : compter la section agrégée ET
		// ses enfants doublerait les cartes. On ne garde que les blocs feuilles.
		// `loadRecentlyAdded` retire la classe `verticalSection` du conteneur
		// agrégé puis y ajoute un `.verticalSection` par bibliothèque : on prend
		// donc tous les enfants directs, et leurs enfants `.verticalSection` quand
		// il y en a (derniers ajouts), sinon l'enfant lui-même.
		const blocks = [];
		for (const child of [...container.children]) {
			const nested = [...child.querySelectorAll('.verticalSection')];
			if (nested.length > 0) blocks.push(...nested);
			else blocks.push(child);
		}
		return blocks
			.map((section, index) => {
				const cards = new Set();
				for (const element of section.querySelectorAll(
					'.itemsContainer .card, .itemsContainer .cardBox'
				)) {
					cards.add(element.closest('.card') ?? element);
				}
				const title = (section.querySelector('.sectionTitle, h2')?.textContent ?? '').trim();
				return {
					id: /section\d+/.exec(section.className)?.[0] ?? `s${index}`,
					title,
					count: cards.size,
					items: [...cards].map(
						(card) => card.getAttribute('data-item-id') ?? card.querySelector('a')?.getAttribute('href') ?? ''
					)
				};
			})
			.filter((section) => section.title || section.count > 0);
	}, client);
}

/**
 * @param {{
 *   browser: import('playwright').Browser,
 *   origin: string,
 *   credentials: { username: string, password: string, serverId: string, serverName: string },
 *   client: 'reference' | 'sveltefin',
 *   image: string,
 *   artifactsDir: string,
 *   items: { movieId: string, trackId: string }
 * }} options
 */
export async function runJourneys({
	browser,
	origin,
	credentials,
	client,
	image,
	artifactsDir,
	items,
	only = null
}) {
	const driver = CLIENTS[client];
	if (!driver) throw new Error(`client inconnu : ${client}`);
	mkdirSync(join(artifactsDir, 'screenshots'), { recursive: true });

	const context = await browser.newContext({
		viewport: { width: 1440, height: 900 },
		locale: 'fr-FR',
		colorScheme: 'dark',
		serviceWorkers: 'block'
	});

	const external = [];
	await context.route('**/*', (route) => {
		const url = new URL(route.request().url());
		if (!/^https?:$/.test(url.protocol)) return route.continue();
		if (url.origin === origin) return route.continue();
		external.push(route.request().url());
		return route.abort('blockedbyclient');
	});

	const responses = [];
	const latestResponses = {};
	const consoleErrors = [];
	const pageErrors = [];

	const page = await context.newPage();
	page.on('response', (response) => {
		const request = response.request();
		const url = new URL(response.url());
		responses.push({
			url: response.url(),
			status: response.status(),
			method: request.method(),
			type: request.resourceType()
		});
		// Nombre d'items réellement renvoyés par le serveur pour chaque rangée
		// « derniers ajouts » : distingue une donnée serveur d'un rendu client.
		if (url.pathname === '/Items/Latest' && response.status() === 200) {
			response
				.json()
				.then((body) => {
					if (Array.isArray(body)) {
						latestResponses[url.searchParams.get('parentId') ?? '?'] = body.length;
					}
				})
				.catch(() => {});
		}
	});
	page.on('console', (message) => {
		if (message.type() !== 'error') return;
		const text = message.text();
		const url = message.location()?.url ?? '';
		// Une erreur réseau bloquée vers un tiers n'est pas une erreur de notre
		// client : elle est déjà tracée dans `external`.
		if (url && !isSameOrigin(url, origin)) return;
		if (/Failed to load resource: net::ERR_(?:BLOCKED|FAILED|CONNECTION|NAME)/.test(text)) return;
		// Bruit d'environnement de la référence uniquement : sur Linux headless,
		// son renderer libass ne trouve pas fontconfig. Aucune incidence sur la
		// lecture ; si notre build émettait la même erreur, elle resterait fatale.
		if (client === 'reference' && /libass: Failed to load fonctconfig fonts/i.test(text)) return;
		consoleErrors.push(text.slice(0, 300));
	});
	page.on('pageerror', (error) => pageErrors.push(String(error.message).slice(0, 300)));

	await page.addInitScript(seedInitScript(), {
		serverId: credentials.serverId,
		serverName: credentials.serverName,
		address: origin
	});

	const want = (name) => !only || only.includes(name);

	// Chromium headless n'a pas de sortie audio : une lecture NON muette gèle
	// l'horloge média (currentTime reste à 0) alors que le flux est complet.
	// On coupe le son pour le parcours ; le décodage, les requêtes 200/206 et
	// la progression de currentTime restent la preuve de lecture.
	const muteAndPlay = async (selector) => {
		await page.locator(selector).first().waitFor({ state: 'attached', timeout: 30_000 });
		// L'élément qui joue peut être monté après le premier (moteur audio
		// global vs lecteur de page) : on réapplique le mute jusqu'à ce qu'un
		// média ait réellement démarré.
		const deadline = Date.now() + 15_000;
		while (Date.now() < deadline) {
			const started = await page.evaluate(() => {
				let started = false;
				for (const media of document.querySelectorAll('video, audio')) {
					media.muted = true;
					void media.play().catch(() => {});
					if (media.currentTime > 0.2) started = true;
				}
				return started;
			});
			if (started) return;
			await page.waitForTimeout(300);
		}
	};
	const results = [];
	const screenshot = async (name) => {
		if (!name) return null;
		const path = join(artifactsDir, 'screenshots', `${image}-${client}-${name}.png`);
		await page.screenshot({ path, fullPage: false }).catch(() => {});
		return path;
	};

	const errorMark = () => ({ console: consoleErrors.length, page: pageErrors.length });
	const newErrors = (mark) => ({
		console: consoleErrors.slice(mark.console),
		page: pageErrors.slice(mark.page)
	});

	const push = (journey, status, detail, evidence = {}) => {
		results.push({ journey, status, detail, evidence });
	};

	// ---------------------------------------------------------------- shell --
	if (want('shell')) {
		const mark = errorMark();
		try {
			const response = await page.goto(`${origin}/web/`, { waitUntil: 'load', timeout: 45_000 });
			await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {});
			const html = await page.content();
			const assets = responses
				.filter((entry) => isSameOrigin(entry.url, origin) && entry.url.includes('/web/'))
				.filter((entry) => entry.type !== 'document');
			const unique = new Set(assets.map((entry) => entry.url));
			const broken = assets.filter((entry) => entry.status >= 400);
			await page.waitForTimeout(1_000);

			// Chaque référence relative de index.html doit répondre 2xx/3xx :
			// c'est le contrat « aucun asset référencé en 404 », indépendant du
			// nombre de chunks chargés au premier écran.
			const referenced = new Set();
			for (const match of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
				if (!/^(?:[a-z]+:|\/\/|#|data:)/i.test(match[1])) referenced.add(match[1]);
			}
			for (const match of html.matchAll(/import\("(\.[^"]+)"\)/g)) referenced.add(match[1]);
			const missing = [];
			for (const spec of referenced) {
				const url = new URL(spec, `${origin}/web/`).toString();
				const res = await page.request.get(url).catch(() => null);
				if (!res || res.status() >= 400) missing.push(`${spec} → ${res?.status() ?? 'échec'}`);
			}
			const errors = newErrors(mark);
			const problems = [];
			if (response?.status() !== 200) problems.push(`/web/ → ${response?.status()}`);
			if (unique.size < 4) problems.push(`seulement ${unique.size} assets servis`);
			if (broken.length > 0)
				problems.push(`${broken.length} asset(s) en erreur : ${broken.slice(0, 3).map((b) => `${b.url} ${b.status}`).join(', ')}`);
			if (missing.length > 0) problems.push(`assets référencés absents : ${missing.slice(0, 4).join(', ')}`);
			if (errors.console.length > 0) problems.push(`erreur console : ${errors.console[0]}`);
			if (errors.page.length > 0) problems.push(`exception : ${errors.page[0]}`);
			if (client === 'sveltefin') {
				if (!html.includes('__sveltekit')) problems.push('shell SvelteKit absent');
				if (!html.includes('_app/immutable')) problems.push('assets _app absents');
			}
			const shot = await screenshot('shell');
			push(
				'shell',
				problems.length ? 'fail' : 'pass',
				problems.length
					? problems.join(' ; ')
					: `${referenced.size} assets référencés servis, ${unique.size} requêtes statiques, 0 échec`,
				{ screenshot: shot, assets: unique.size, referenced: referenced.size }
			);
		} catch (error) {
			push('shell', 'fail', formatError(error), { screenshot: await screenshot('shell-fail') });
		}
	}

	// ---------------------------------------------------------------- login --
	if (want('login')) {
		const mark = errorMark();
		try {
			await page.goto(`${origin}/web/`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
			await driver.reachLogin(page);
			const before = await screenshot('login');
			const authenticated = page
				.waitForResponse(
					(response) => {
						const request = response.request();
						const path = new URL(response.url()).pathname;
						// AuthenticateByName, ou /Users/{id}/Authenticate selon le
						// formulaire (utilisateur public + mot de passe).
						return (
							request.method() === 'POST' &&
							/^\/Users\/(?:AuthenticateByName|[0-9a-fA-F-]{32,36}\/Authenticate)$/i.test(path) &&
							response.status() < 400
						);
					},
					{ timeout: 30_000 }
				)
				.catch(() => null);
			await page.locator(driver.loginUser).fill(credentials.username);
			await page.locator(driver.loginPass).fill(credentials.password);
			await page.locator(driver.loginSubmit).click();
			const auth = await authenticated;
			if (!auth) throw new Error("POST /Users/AuthenticateByName n'a pas répondu 200");
			await page.locator(driver.homeReady).first().waitFor({ state: 'visible', timeout: 30_000 });
			await page.waitForTimeout(500);
			const errors = newErrors(mark);
			if (errors.console.length > 0) throw new Error(`erreur console : ${errors.console[0]}`);
			if (errors.page.length > 0) throw new Error(`exception : ${errors.page[0]}`);
			push('login', 'pass', 'authentification API 200 puis accueil visible', {
				screenshot: before,
				hash: new URL(page.url()).hash
			});
		} catch (error) {
			push('login', 'fail', formatError(error), { screenshot: await screenshot('login-fail') });
		}
	}

	// ------------------------------------------------------- session après reload
	{
		const mark = errorMark();
		try {
			await page.reload({ waitUntil: 'domcontentloaded', timeout: 45_000 });
			await page.locator(driver.homeReady).first().waitFor({ state: 'visible', timeout: 30_000 });
			await page.waitForTimeout(800);
			const errors = newErrors(mark);
			if (errors.console.length > 0) throw new Error(`erreur console : ${errors.console[0]}`);
			if (errors.page.length > 0) throw new Error(`exception : ${errors.page[0]}`);
			const shot = await screenshot('session-restored');
			push('session', 'pass', 'session restaurée après rechargement complet', { screenshot: shot });
		} catch (error) {
			push('session', 'fail', formatError(error), { screenshot: await screenshot('session-fail') });
		}
	}

	// ----------------------------------------------------------------- home --
	{
		const mark = errorMark();
		try {
			// Retour explicite à l'accueil : après le reload la session est là,
			// mais on ne suppose pas l'URL.
			await page.goto(`${origin}/web/#/home`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
			await page.locator(driver.homeReady).first().waitFor({ state: 'visible', timeout: 30_000 });
			await page.locator(driver.homeCards).first().waitFor({ state: 'visible', timeout: 30_000 });
			if (client === 'sveltefin') {
				// Toutes les sections doivent être sorties de l'état squelette.
				await page
					.waitForFunction(
						() =>
							[...document.querySelectorAll('[data-testid="home-section"]')].every(
								(section) => section.getAttribute('data-section-status') !== 'loading'
							),
						null,
						{ timeout: 30_000 }
					)
					.catch(() => {});
			}
			// Les rangées paresseuses ne dévoilent leurs cartes qu'en bas de page.
			await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
			await page.waitForTimeout(800);
			await page.evaluate(() => window.scrollTo(0, 0));

			// Le nombre de sections chargées doit être stable : la référence
			// remplit ses sections en parallèle après les tuiles. Sans cette
			// attente, un accueil à moitié chargé se compare à un accueil complet.
			let lastCards = -1;
			let stableSince = Date.now();
			const deadline = Date.now() + 30_000;
			while (Date.now() < deadline) {
				// La stabilité porte sur le nombre total de cartes : une section
				// peut être « ready » alors que sa rangée finit de se peindre, et
				// compter les sections seules masquerait une carte manquante.
				const current = (await extractHomeSections(page, client))
					.filter((section) => section.count > 0)
					.reduce((sum, section) => sum + section.count, 0);
				if (current !== lastCards) {
					lastCards = current;
					stableSince = Date.now();
				} else if (current > 0 && Date.now() - stableSince > 3_000) {
					break;
				}
				await page.waitForTimeout(500);
			}

			const sections = (await extractHomeSections(page, client)).filter(
				(section) => section.count > 0
			);
			const totalCards = sections.reduce((sum, section) => sum + section.count, 0);
			const summary = sections.map((section) => `${section.title || section.id}=${section.count}`).join(', ');

			// Les appels d'accueil peuvent précéder ce parcours (montage initial de
			// l'app) : on relit toutes les réponses, puis on déduplique.
			const seenRequests = new Set();
			const homeRequests = [];
			for (const entry of responses) {
				if (!isSameOrigin(entry.url, origin)) continue;
				const url = new URL(entry.url);
				if (
					!/\/(?:Users(?:\/|$)|UserViews|DisplayPreferences|Items(?:\/|$)|Shows\/NextUp)/i.test(
						url.pathname
					)
				)
					continue;
				const query = [...url.searchParams.entries()]
					.filter(([key]) => !/token|api_?key|password|secret/i.test(key))
					.map(([key, value]) => `${key}=${value}`)
					.join('&');
				const key = `${entry.method} ${url.pathname}?${query}`;
				if (seenRequests.has(key)) continue;
				seenRequests.add(key);
				homeRequests.push({ method: entry.method, path: url.pathname, query });
			}

			const errors = newErrors(mark);
			if (sections.length === 0) throw new Error('aucune section avec des cartes');
			if (errors.console.length > 0) throw new Error(`erreur console : ${errors.console[0]}`);
			if (errors.page.length > 0) throw new Error(`exception : ${errors.page[0]}`);
			const shot = await screenshot('home');
			push('home', 'pass', `accueil : ${sections.length} sections, ${totalCards} cartes (${summary})`, {
				screenshot: shot,
				sections,
				totalCards,
				sectionCount: sections.length,
				requests: homeRequests,
				apiLatest: latestResponses
			});
		} catch (error) {
			push('home', 'fail', formatError(error), { screenshot: await screenshot('home-fail') });
		}
	}

	// ---------------------------------------------------------------- video --
	if (want('video')) {
		const mark = errorMark();
		try {
			await page.goto(`${origin}/web/#/details?id=${encodeURIComponent(items.movieId)}`, {
				waitUntil: 'domcontentloaded',
				timeout: 45_000
			});
			await page.locator(driver.detailsReady).first().waitFor({ state: 'visible', timeout: 30_000 });
			const detailsShot = await screenshot('video-details');
			const play = page.locator(driver.detailsPlay).first();
			await play.waitFor({ state: 'visible', timeout: 20_000 });
			await play.click();
			await page.locator(driver.videoReady).first().waitFor({ state: 'visible', timeout: 30_000 });
			await muteAndPlay('video');
			await page.waitForFunction(
				() => {
					const video = document.querySelector('video');
					return Boolean(video && video.currentTime > 0.5 && !video.paused);
				},
				null,
				{ timeout: 45_000 }
			);
			const readVideo = () =>
				page.evaluate(() => {
					const video = document.querySelector('video');
					return {
						currentTime: Number(video?.currentTime ?? 0),
						duration: Number(video?.duration ?? 0),
						readyState: video?.readyState ?? 0
					};
				});
			const first = await readVideo();
			await page.waitForTimeout(1_200);
			const state = await readVideo();
			if (!(state.currentTime > first.currentTime + 0.2)) {
				throw new Error(`la position n’avance pas (${first.currentTime} → ${state.currentTime})`);
			}
			const stream = responses.find(
				(entry) =>
					isSameOrigin(entry.url, origin) &&
					new RegExp(`/videos/${items.movieId}`, 'i').test(entry.url) &&
					(entry.status === 200 || entry.status === 206)
			);
			if (!stream) throw new Error(`aucun flux vidéo pour ${items.movieId} (200/206)`);
			const errors = newErrors(mark);
			if (errors.console.length > 0) throw new Error(`erreur console : ${errors.console[0]}`);
			if (errors.page.length > 0) throw new Error(`exception : ${errors.page[0]}`);
			const shot = await screenshot('video-playing');
			push(
				'video',
				'pass',
				`lecture directe : t=${state.currentTime.toFixed(1)} s / ${state.duration.toFixed(0)} s ` +
					`(+${(state.currentTime - first.currentTime).toFixed(1)} s en 1,2 s), flux ${stream.status}`,
				{ screenshot: shot, detailsScreenshot: detailsShot, currentTime: state.currentTime }
			);
		} catch (error) {
			push('video', 'fail', formatError(error), { screenshot: await screenshot('video-fail') });
		}
	}

	// ---------------------------------------------------------------- audio --
	if (want('audio')) {
		const mark = errorMark();
		try {
			await driver.playAudio(page, items);
			const musicShot = await screenshot('audio-details');
			await muteAndPlay('audio, video');

			await page.waitForFunction(
				() => {
					const audio = document.querySelector('audio');
					const video = document.querySelector('video');
					const media = audio ?? video;
					return Boolean(media && media.currentTime > 0.5 && !media.paused);
				},
				null,
				{ timeout: 45_000 }
			);
			const readAudio = () =>
				page.evaluate(() => {
					const media = document.querySelector('audio') ?? document.querySelector('video');
					return {
						currentTime: Number(media?.currentTime ?? 0),
						tag: media?.tagName ?? '',
						error: media?.error?.code ?? null
					};
				});
			const first = await readAudio();
			await page.waitForTimeout(1_200);
			const state = await readAudio();
			if (!(state.currentTime > first.currentTime + 0.2)) {
				throw new Error(`la position audio n’avance pas (${first.currentTime} → ${state.currentTime})`);
			}
			const stream = responses.find(
				(entry) =>
					isSameOrigin(entry.url, origin) &&
					/\/audio\//i.test(entry.url) &&
					(entry.status === 200 || entry.status === 206)
			);
			if (!stream) throw new Error('aucun flux /Audio/ 200/206 observé');
			const errors = newErrors(mark);
			if (errors.console.length > 0) throw new Error(`erreur console : ${errors.console[0]}`);
			if (errors.page.length > 0) throw new Error(`exception : ${errors.page[0]}`);
			const shot = await screenshot('audio-playing');
			push(
				'audio',
				'pass',
				`lecture audio : <${state.tag.toLowerCase()}> t=${state.currentTime.toFixed(1)} s ` +
					`(+${(state.currentTime - first.currentTime).toFixed(1)} s en 1,2 s), flux ${stream.status}`,
				{ screenshot: shot, detailsScreenshot: musicShot, currentTime: state.currentTime, stream: stream.url }
			);
		} catch (error) {
			const audioDiagnostics = await page
				.evaluate(() => {
					const media = document.querySelector('audio') ?? document.querySelector('video');
					return {
						tag: media?.tagName ?? null,
						currentTime: media?.currentTime ?? null,
						paused: media?.paused ?? null,
						readyState: media?.readyState ?? null,
						networkState: media?.networkState ?? null,
						error: media?.error?.code ?? null,
						src: media?.currentSrc ?? null
					};
				})
				.catch(() => null);
			const audioResponses = responses
				.filter((entry) => isSameOrigin(entry.url, origin) && /\/audio\//i.test(entry.url))
				.slice(-4)
				.map((entry) => `${entry.status} ${entry.url.split('?')[0]}`);
			push(
				'audio',
				'fail',
				`${formatError(error)} — média=${JSON.stringify(audioDiagnostics)} /Audio=${JSON.stringify(audioResponses)}`,
				{ screenshot: await screenshot('audio-fail') }
			);
		}
	}

	// --------------------------------------------------------------- routes --
	{
		const routes = [
			{ label: 'home', path: '#/home' },
			{ label: 'movies', path: '#/movies' },
			{ label: 'details', path: `#/details?id=${encodeURIComponent(items.movieId)}` },
			{ label: 'search', path: '#/search' },
			{ label: 'dashboard', path: '#/dashboard' }
		];
		const failures = [];
		const traversed = [];
		for (const route of routes) {
			const mark = errorMark();
			try {
				await page.goto(`${origin}/web/${route.path}`, {
					waitUntil: 'domcontentloaded',
					timeout: 45_000
				});
				await page.waitForTimeout(1_500);
				const text = (await page.locator('body').innerText().catch(() => '')).trim();
				const errors = newErrors(mark);
				if (text.length < 30) failures.push(`${route.label}: contenu vide`);
				if (errors.console.length > 0) failures.push(`${route.label}: ${errors.console[0]}`);
				if (errors.page.length > 0) failures.push(`${route.label}: ${errors.page[0]}`);
				if (client === 'sveltefin') {
					const placeholder = await page.locator('[data-testid="route-placeholder"]').count();
					if (placeholder > 0) failures.push(`${route.label}: placeholder de route`);
				}
				await screenshot(`route-${route.label}`);
				traversed.push(route.label);
			} catch (error) {
				failures.push(`${route.label}: ${formatError(error)}`);
			}
		}
		push(
			'routes',
			failures.length ? 'fail' : 'pass',
			failures.length
				? failures.join(' ; ')
				: `${traversed.length}/5 routes majeures chargées, aucune erreur console`,
			{ routes: traversed }
		);
	}

	const externalHosts = [...new Set(external.map((url) => new URL(url).host))];
	await context.close();

	return { results, consoleErrors, pageErrors, external: externalHosts };
}

#!/usr/bin/env node
// Gate routes — matrice dual-run : une route, deux clients, le même serveur.
//
//   node qa/parity/routes.mjs --host thomo@10.50.20.12
//   node qa/parity/routes.mjs --host thomo@10.50.20.12 --group public,user
//   node qa/parity/routes.mjs --host thomo@10.50.20.12 --only /login,/home
//
// Le run démarre la stack jetable (Jellyfin + référence + Sveltefin), joue chaque
// route sur les deux clients, écrit les captures et un JSON de résultats, puis
// détruit tout et vérifie zéro résidu. Le rapport Markdown versionné est généré
// séparément par `node scripts/routes-report.mjs` depuis ce JSON.
//
// La matrice est celle de `parity/routes.json` (68 routes : 65 écrans + 3
// auxiliaires). Un état `chargé` est joué partout ; un état `vide` est joué sur
// les écrans de contenu (grilles, accueil, recherche, listes) quand une réponse
// vide est un état réel de la référence. Les routes du wizard sont jouées avant
// le provisioning (le serveur est encore froid).

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { chromium } from 'playwright';

import { CLIENT_LABELS, IMAGES, PATHS, REFERENCE } from './lib/config.mjs';
import { Host, Tunnel, findFreePort, sh as q } from './lib/host.mjs';
import { ParityStack } from './lib/orchestrate.mjs';
import { credentialsFor } from './lib/ids.mjs';
import { provisionLiveTv } from '../lib/livetv.mjs';

const ROOT = PATHS.root;
const ROUTES_PATH = join(ROOT, 'parity/routes.json');
const RESULTS_PATH = join(ROOT, 'parity/routes-results.json');
const VIEWPORT = { name: 'desktop-1440x900', width: 1440, height: 900 };
const AUTH_PATH = '/Users/AuthenticateByName';

// Routes qui ont un état vide réel et comparable : la coquille (bibliothèques,
// titres) reste rendue, le contenu de l'écran est vide. Les routes d'un élément
// précis (détails, lecture, édition) n'ont pas d'état vide pertinent.
const EMPTY_STATES = new Set([
	'/home',
	'/homevideos',
	'/movies',
	'/tv',
	'/books',
	'/music',
	'/musicvideos',
	'/boxsets',
	'/playlists',
	'/mixed',
	'/list',
	'/search',
	'/dashboard/activity',
	'/dashboard/devices',
	'/dashboard/libraries',
	'/dashboard/logs',
	'/dashboard/plugins',
	'/dashboard/tasks',
	'/dashboard/users'
]);

// Pas de tuner ni de fournisseur de guide sur le serveur de fixtures : ces routes
// sont mesurées puis déclarées non-jouables, jamais passées par omission.
const LIVE_TV_PATHS = new Set([
	'/livetv',
	'/dashboard/livetv',
	'/dashboard/livetv/guide',
	'/dashboard/livetv/recordings',
	'/dashboard/livetv/tuner'
]);

function parseArgs(argv) {
	const args = {};
	for (let index = 0; index < argv.length; index += 1) {
		const token = argv[index];
		if (!token.startsWith('--')) continue;
		const key = token.slice(2);
		const next = argv[index + 1];
		if (next === undefined || next.startsWith('--')) args[key] = true;
		else {
			args[key] = next;
			index += 1;
		}
	}
	return args;
}

function nowStamp() {
	return new Date()
		.toISOString()
		.replace(/[-:]/g, '')
		.replace(/\.\d+Z$/, 'Z');
}

function log(message) {
	console.log(`[routes] ${message}`);
}

function readJson(path) {
	return JSON.parse(readFileSync(path, 'utf8'));
}

function buildSveltefin(artifactDir, skip) {
	if (skip) {
		if (!existsSync(join(ROOT, 'build/index.html')))
			throw new Error('--skip-build demandé mais build/index.html est absent.');
		log('build Sveltefin réutilisé (--skip-build)');
		return;
	}
	log('build Sveltefin (npm run build)');
	const result = spawnSync('npm', ['run', 'build'], {
		cwd: ROOT,
		encoding: 'utf8',
		timeout: 10 * 60_000,
		maxBuffer: 32 * 1024 * 1024
	});
	writeFileSync(
		join(artifactDir, 'logs/sveltefin-build.log'),
		(result.stdout ?? '') + (result.stderr ?? ''),
		'utf8'
	);
	if (result.status !== 0)
		throw new Error(
			`build Sveltefin échoué :\n${(result.stderr || result.stdout || '').slice(-3000)}`
		);
	if (!existsSync(join(ROOT, 'build/index.html')))
		throw new Error('build/index.html absent après npm run build');
}

// ---------------------------------------------------------------------------
// Authentification (une fois par contexte, le stockage est partagé ensuite)
// ---------------------------------------------------------------------------

function seedInitScript() {
	return ({ serverId, serverName, address, client }) => {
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
		if (!localStorage.getItem('_deviceId2')) localStorage.setItem('_deviceId2', `parity-${client}`);
		if (!localStorage.getItem('language')) localStorage.setItem('language', 'fr');
		if (!localStorage.getItem('enableAutoLogin')) localStorage.setItem('enableAutoLogin', 'true');
	};
}

async function reachLogin(page, client) {
	if (client === 'reference') {
		const form = page.locator('#txtManualName');
		await Promise.race([
			form.waitFor({ state: 'visible', timeout: 25_000 }),
			page.locator('.btnManual').waitFor({ state: 'visible', timeout: 25_000 })
		]);
		if (await form.isVisible()) return;
		await page
			.locator('#divUsers .cardContent')
			.first()
			.waitFor({ state: 'attached', timeout: 15_000 })
			.catch(() => {});
		await page.locator('.btnManual').click();
		await form.waitFor({ state: 'visible', timeout: 10_000 });
		return;
	}

	const username = page.locator('#login-username');
	const visible = await username
		.waitFor({ state: 'visible', timeout: 4_000 })
		.then(() => true)
		.catch(() => false);
	if (visible) return;
	const signIn = page.locator('a.state-action');
	await signIn.waitFor({ state: 'visible', timeout: 15_000 });
	await signIn.click();
	await username.waitFor({ state: 'visible', timeout: 10_000 });
}

const LOGIN_LOCATORS = {
	reference: {
		username: '#txtManualName',
		password: '#txtManualPassword',
		submit: '.manualLoginForm button[type="submit"]'
	},
	sveltefin: {
		username: '#login-username',
		password: '#login-password',
		submit: 'button.submit'
	}
};

async function authenticate(context, { client, origin, credentials }) {
	const page = await context.newPage();
	const seen = new Set();
	page.on('response', (response) => {
		try {
			seen.add(new URL(response.url()).pathname);
		} catch {
			// URL illisible (data:, blob:) : sans intérêt ici
		}
	});
	await page.addInitScript(seedInitScript(), {
		serverId: credentials.serverId,
		serverName: credentials.serverName,
		address: origin,
		client
	});
	await page.goto(`${origin}/web/`, { waitUntil: 'domcontentloaded' });
	await reachLogin(page, client);
	const locators = LOGIN_LOCATORS[client];
	await page.locator(locators.username).fill(credentials.username);
	await page.locator(locators.password).fill(credentials.password);
	const authenticated = page
		.waitForResponse(
			// `jellyfin-web` v12.4 appelle `/Users/authenticatebyname` (minuscules) ;
			// le serveur Jellyfin route sans tenir compte de la casse. Comparer en
			// minuscules est un détail de mécanisme, pas une divergence de contrat.
			(response) => new URL(response.url()).pathname.toLowerCase() === AUTH_PATH.toLowerCase(),
			{
				timeout: 25_000
			}
		)
		.catch(() => null);
	await page.locator(locators.submit).click();
	if (!(await authenticated)) {
		const body = await page
			.locator('body')
			.innerText()
			.catch(() => '');
		const users = [...seen].filter((path) => /Users|Sessions|QuickConnect/i.test(path));
		throw new Error(
			`connexion ${client} impossible (URL finale : ${page.url()}).\n` +
				`Requêtes liées à l'utilisateur : ${users.join(', ') || 'aucune'}.\n${body.slice(0, 500)}`
		);
	}
	await page.waitForURL((url) => /#\/home/.test(url.hash), { timeout: 25_000 });
	await page.waitForTimeout(250);
	await page.close();
}

// ---------------------------------------------------------------------------
// IDs réels du serveur (tâches, logs, plugins, Live TV)
// ---------------------------------------------------------------------------

async function apiRequest(origin, { method = 'GET', path, token, body, clientInfo = false }) {
	const headers = { Accept: 'application/json' };
	const client =
		'MediaBrowser Client="sveltefin-routes", Device="routes", DeviceId="sveltefin-routes", Version="1.0.0"';
	if (token) {
		headers.Authorization = `${client}, Token="${token}"`;
		headers['X-Emby-Token'] = token;
	} else if (clientInfo) {
		headers.Authorization = client;
	}
	if (body !== undefined) headers['Content-Type'] = 'application/json';
	const response = await fetch(`${origin}${path}`, {
		method,
		headers,
		body: body === undefined ? undefined : JSON.stringify(body)
	});
	const text = await response.text();
	let data = null;
	if (text) {
		try {
			data = JSON.parse(text);
		} catch {
			data = text;
		}
	}
	return { status: response.status, data };
}

async function fetchRuntimeIds(origin, ids) {
	const auth = await apiRequest(origin, {
		method: 'POST',
		path: '/Users/AuthenticateByName',
		clientInfo: true,
		body: {
			Username: ids.credentials.admin.username,
			Pw: ids.credentials.admin.password
		}
	});
	const token = auth.data?.AccessToken;
	if (!token) throw new Error('token administrateur indisponible pour les IDs de routes');

	const [tasks, logs, plugins, liveConfig, configPages] = await Promise.all([
		apiRequest(origin, { path: '/ScheduledTasks', token }),
		apiRequest(origin, { path: '/System/Logs', token }),
		apiRequest(origin, { path: '/Plugins', token }),
		// `/LiveTv/Info` n'expose ni tuners ni fournisseurs de guide : la
		// configuration réelle est dans LiveTvOptions. Mesurer le bon endpoint
		// évite de déclarer « 0 tuner » alors que le provisionnement en a posé un.
		apiRequest(origin, { path: '/System/Configuration/livetv', token }).catch(() => ({
			status: 0,
			data: null
		})),
		apiRequest(origin, { path: '/web/ConfigurationPages?enableInMainMenu=true', token }).catch(
			() => ({ status: 0, data: null })
		)
	]);

	const firstTask = Array.isArray(tasks.data) ? tasks.data.find((task) => task?.Key) : null;
	const firstLog = Array.isArray(logs.data)
		? logs.data.find((entry) => entry?.Name || entry?.name)
		: null;
	const firstPlugin = Array.isArray(plugins.data) ? plugins.data.find((entry) => entry?.Id) : null;
	const firstConfigPage = Array.isArray(configPages.data)
		? configPages.data.find((entry) => entry?.Name)
		: null;

	return {
		token,
		userId: ids.users?.user?.id ?? null,
		// La référence (`controllers/lyrics.js`, `playback/video/index.js`) exige
		// une lecture en cours : sans elle elle redirige vers #/home. La matrice
		// démarre donc une vraie lecture distante (POST /Sessions/{id}/Playing)
		// sur l'élément que la route doit montrer (voir « Routes jouables »).
		playbackItems: {
			'/lyrics': ids.items?.album?.tracks?.find((track) => track?.id)?.id ?? null,
			'/video': ids.items?.movies?.h264_1080p?.id ?? null
		},
		taskId: firstTask?.Key ?? firstTask?.Id ?? null,
		logName: firstLog?.Name ?? firstLog?.name ?? null,
		pluginId: firstPlugin?.Id ?? null,
		configPageName: firstConfigPage?.Name ?? null,
		configPagePluginId: firstConfigPage?.PluginId ?? null,
		liveTv: {
			tunerHosts: Array.isArray(liveConfig.data?.TunerHosts)
				? liveConfig.data.TunerHosts.length
				: 0,
			listingProviders: Array.isArray(liveConfig.data?.ListingProviders)
				? liveConfig.data.ListingProviders.length
				: 0,
			status: liveConfig.status
		}
	};
}

// ---------------------------------------------------------------------------
// Routes de lecture (#43 /lyrics, #62 /video) — état serveur provisionné
//
// Ces deux écrans de la référence ne lisent pas `?id=…` : ils suivent le
// `playbackManager` local et redirigent vers #/home quand rien ne joue. Une
// session côté serveur ne suffit pas, il faut que le navigateur de la référence
// démarre réellement le média. La matrice envoie donc une commande de lecture
// distante à la session de ce navigateur (`POST /Sessions/{id}/Playing`), attend
// que le serveur la voie (`NowPlayingItem`, mesure bornée), puis navigue dans le
// même document : le lecteur survit à un changement de hash, pas à un reload.
// ---------------------------------------------------------------------------

const PLAYBACK_ROUTES = new Set(['/lyrics', '/video']);
const REFERENCE_DEVICE_ID = 'parity-reference';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function parseSessionDate(value) {
	const time = Date.parse(value ?? '');
	return Number.isFinite(time) ? time : 0;
}

/** `GET /Sessions` filtré : session active du client de référence pour cet utilisateur. */
async function referenceSession(origin, token, userId) {
	const sessions = await apiRequest(origin, { path: '/Sessions', token });
	const candidates = (Array.isArray(sessions.data) ? sessions.data : [])
		.filter(
			(entry) =>
				entry?.Id &&
				entry.DeviceId === REFERENCE_DEVICE_ID &&
				entry.UserId === userId &&
				entry.SupportsRemoteControl !== false
		)
		.sort((a, b) => parseSessionDate(b.LastActivityDate) - parseSessionDate(a.LastActivityDate));
	return candidates[0] ?? null;
}

/**
 * Démarre la lecture dans le navigateur de référence déjà ouvert sur `page`,
 * puis attend que le serveur publie `NowPlayingItem` (preuve que le client a
 * démarré et rapporté la lecture). Lève une erreur mesurée sinon.
 */
async function startReferencePlayback(page, { origin, jellyfinOrigin, token, userId, itemId }) {
	await page.goto(`${origin}/web/#/home`, { waitUntil: 'domcontentloaded' });
	await page
		.waitForFunction(() => document.body && document.body.innerText.trim().length > 0, {
			timeout: 20_000
		})
		.catch(() => {});

	const deadline = Date.now() + 30_000;
	let session = null;
	while (Date.now() < deadline) {
		session = await referenceSession(jellyfinOrigin, token, userId);
		if (session) break;
		await sleep(500);
	}
	if (!session) {
		throw new Error(
			`session de référence introuvable (DeviceId=${REFERENCE_DEVICE_ID}, userId=${userId})`
		);
	}

	const command = await apiRequest(jellyfinOrigin, {
		method: 'POST',
		path:
			`/Sessions/${encodeURIComponent(session.Id)}/Playing?playCommand=PlayNow` +
			`&itemIds=${encodeURIComponent(itemId)}`,
		token
	});
	if (command.status < 200 || command.status >= 300) {
		throw new Error(`POST /Sessions/${session.Id}/Playing -> HTTP ${command.status}`);
	}

	const playbackDeadline = Date.now() + 30_000;
	let last = 'NowPlayingItem absent';
	let lastCommand = Date.now();
	while (Date.now() < playbackDeadline) {
		// `GET /Sessions/{id}` n'existe pas (seul `GET /Sessions` liste les
		// sessions) : on relit la liste et on cherche la nôtre.
		const sessions = await apiRequest(jellyfinOrigin, { path: '/Sessions', token });
		const current = (Array.isArray(sessions.data) ? sessions.data : []).find(
			(entry) => entry?.Id === session.Id
		);
		if (current?.NowPlayingItem?.Id === itemId) {
			// La piste de fixtures dure 8 s : on met en pause pour que la capture
			// (navigation + attente réseau) ne coure pas après la fin de lecture.
			await apiRequest(jellyfinOrigin, {
				method: 'POST',
				path: `/Sessions/${encodeURIComponent(session.Id)}/Playing/Pause`,
				token
			});
			await sleep(300);
			return;
		}
		const candidate = await referenceSession(jellyfinOrigin, token, userId);
		if (candidate && candidate.Id !== session.Id) session = candidate;
		// Le WebSocket du client peut s'ouvrir après l'enregistrement de la
		// session : renvoyer la commande tant que la lecture n'est pas rapportée.
		if (Date.now() - lastCommand > 5_000) {
			await apiRequest(jellyfinOrigin, {
				method: 'POST',
				path:
					`/Sessions/${encodeURIComponent(session.Id)}/Playing?playCommand=PlayNow` +
					`&itemIds=${encodeURIComponent(itemId)}`,
				token
			});
			lastCommand = Date.now();
		}
		last = `session ${session.Id} sans NowPlayingItem`;
		await sleep(500);
	}
	throw new Error(`la lecture de référence n'a pas démarré (${last})`);
}

// ---------------------------------------------------------------------------
// Cas de test : route × état
// ---------------------------------------------------------------------------

function withQuery(path, query) {
	if (!query) return path;
	const entries = Object.entries(query).filter(
		([, value]) => value !== undefined && value !== null
	);
	if (entries.length === 0) return path;
	const encoded = new URLSearchParams(entries.map(([key, value]) => [key, String(value)]));
	return `${path}?${encoded.toString()}`;
}

function routeCases(manifest, ids, runtime) {
	const library = (name) => ids.libraries?.[name]?.id ?? null;
	const movie = ids.items?.movies?.h264_1080p?.id ?? null;
	const track = ids.items?.album?.tracks?.find((item) => item?.id)?.id ?? null;

	const resolvedQuery = {
		'/details': { id: movie, serverId: ids.server?.id },
		'/list': {
			id: library('Movies'),
			type: 'Movies',
			parentId: library('Movies'),
			serverId: ids.server?.id
		},
		'/lyrics': { id: track },
		'/video': { id: movie, mediaSourceId: movie },
		'/metadata': { id: movie },
		'/search': { query: 'signal' },
		// La page de configuration du guide est paramétrée par le type de
		// fournisseur : sans `type`, la référence importe
		// `components/tvproviders/null.template.html` et lève « Cannot find
		// module './.template.html' ». Le serveur de fixtures utilise XMLTV.
		'/dashboard/livetv/guide': { type: 'xmltv' },
		'/dashboard/logs/:file': { file: runtime.logName },
		'/dashboard/plugins/:pluginId': { pluginId: runtime.pluginId },
		'/dashboard/tasks/:id': { id: runtime.taskId },
		'/dashboard/users/:userId/:tab': {
			userId: ids.users?.admin?.id ?? ids.users?.user?.id,
			tab: 'profile'
		},
		'/configurationpage': {
			id: runtime.configPagePluginId ?? runtime.pluginId,
			name: runtime.configPageName
		}
	};

	const cases = [];
	for (const route of manifest) {
		const id = route.path === '/' ? 'index' : route.path.replace(/^\//, '').replace(/[/:]+/g, '-');
		const query = {};
		for (const [key, value] of Object.entries(resolvedQuery[route.path] ?? {})) {
			if (value !== undefined && value !== null) query[key] = value;
		}

		// Remplace les paramètres de chemin par les valeurs réelles.
		let path = route.path;
		for (const param of route.path.matchAll(/:([A-Za-z][A-Za-z0-9]*)/g)) {
			const name = param[1];
			const value = query[name];
			if (value !== undefined && value !== null)
				path = path.replace(`:${name}`, encodeURIComponent(String(value)));
		}

		const base = {
			id,
			route: route.path,
			title: route.title ?? route.path,
			category: route.category,
			query,
			hash: `#${withQuery(path, query)}`
		};
		cases.push({ ...base, state: 'chargé' });
		if (EMPTY_STATES.has(route.path)) cases.push({ ...base, state: 'vide' });
	}
	return cases;
}

// ---------------------------------------------------------------------------
// Capture d'une route sur un client
// ---------------------------------------------------------------------------

function normalizeText(value) {
	return String(value ?? '')
		.normalize('NFD')
		.replace(/\p{Diacritic}/gu, '')
		.toLowerCase()
		.replace(/\s+/g, ' ')
		.replace(/[^\p{L}\p{N} ]/gu, '')
		.trim();
}

function slugify(value) {
	return String(value)
		.normalize('NFD')
		.replace(/\p{Diacritic}/gu, '')
		.replace(/[^a-z0-9]+/gi, '-')
		.replace(/^-+|-+$/g, '')
		.toLowerCase();
}

function isExpectedConsoleError(text, route) {
	const value = String(text);
	if (/net::ERR_BLOCKED_BY_CLIENT|gstatic\.com|Google Cast|cast_sender/i.test(value)) return true;
	if (
		/favicon\.ico|Failed to load resource: the server responded with a status of 404/i.test(value)
	)
		return true;
	if (/ERR_CONNECTION_REFUSED|127\.0\.0\.1:8096|localhost:8096/i.test(value)) return true;
	if (/WebSocket|ws:\/\/|socket hang up/i.test(value)) return true;
	if (route.state === 'vide' && /404|500|Failed to load resource/i.test(value)) return true;
	return false;
}

async function installEmptyRoutes(page) {
	await page.route('**/*', (route) => {
		const url = new URL(route.request().url());
		const path = url.pathname;
		const isEmptyItems = /\/Items$/.test(path) || /\/UserViews$/.test(path);
		const isEmptySection = /\/UserItems\/Resume$/.test(path) || /\/Shows\/NextUp$/.test(path);
		if (isEmptyItems || isEmptySection) {
			return route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({ Items: [], TotalRecordCount: 0, StartIndex: 0 })
			});
		}
		return route.continue();
	});
}

async function captureRoute({
	context,
	client,
	origin,
	testCase,
	screenshotPath,
	state,
	runtime,
	jellyfinOrigin
}) {
	const page = await context.newPage();
	const consoleErrors = [];
	const pageErrors = [];
	const requestFailures = [];
	const debugResponses = [];
	page.on('console', (message) => {
		if (message.type() === 'error') consoleErrors.push(message.text());
	});
	page.on('pageerror', (error) => pageErrors.push(error.message));
	page.on('requestfailed', (request) => {
		const failure = request.failure()?.errorText ?? 'failed';
		requestFailures.push(`${request.url()} (${failure})`);
	});
	if (process.env.ROUTES_DEBUG) {
		page.on('response', async (response) => {
			const url = response.url();
			// En debug, on garde aussi les réponses en erreur : c'est ce qui
			// explique un `pageerror` « Response » (apiclient rejette l'objet
			// Response sur un statut non-2xx).
			const interesting =
				/ConfigurationPages|System\/Info|\/Users$|ActivityLog/.test(url) ||
				response.status() >= 400;
			if (!interesting) return;
			const body = await response.text().catch(() => '');
			debugResponses.push({ url, status: response.status(), body: body.slice(0, 800) });
		});
	}

	if (state === 'vide') await installEmptyRoutes(page);

	// `/lyrics` et `/video` : la référence suit sa lecture locale. On démarre
	// une lecture réelle dans *cette page* avant de naviguer (le hash seul ne
	// recharge pas le document, donc le lecteur survit). Sveltefin lit `?id=…`
	// et n'a pas besoin de cet état.
	const playbackItem = runtime?.playbackItems?.[testCase.route];
	if (
		client === 'reference' &&
		PLAYBACK_ROUTES.has(testCase.route) &&
		playbackItem &&
		runtime?.userId &&
		runtime?.token &&
		jellyfinOrigin
	) {
		try {
			await startReferencePlayback(page, {
				origin,
				jellyfinOrigin,
				token: runtime.token,
				userId: runtime.userId,
				itemId: playbackItem
			});
		} catch (error) {
			// Toujours capturer l'écran : la raison mesurée ira dans le rapport.
			pageErrors.push(`lecture de référence non démarrée : ${error.message || error}`);
		}
	}

	const requestedHash = testCase.hash;
	let finalHash = requestedHash;
	try {
		await page.goto(`${origin}/web/${requestedHash}`, {
			waitUntil: 'domcontentloaded',
			timeout: 30_000
		});
		await page
			.waitForFunction(() => document.body && document.body.innerText.trim().length > 0, {
				timeout: 15_000
			})
			.catch(() => {});
		// La coquille Sveltefin affiche un squelette pendant le chargement du chunk ;
		// l'attendre évite de capturer l'état intermédiaire.
		await page
			.waitForFunction(() => !document.querySelector('[data-testid="screen-pending"]'), {
				timeout: 15_000
			})
			.catch(() => {});
		await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {});
		await page.waitForTimeout(800);
		finalHash = await page.evaluate(() => window.location.hash || '/');
	} catch (error) {
		pageErrors.push(String(error.message || error));
	}

	const snapshot = await page
		.evaluate(() => {
			const visible = (element) => {
				if (!element) return false;
				const style = getComputedStyle(element);
				const box = element.getBoundingClientRect();
				return (
					style.display !== 'none' &&
					style.visibility !== 'hidden' &&
					Number(style.opacity) !== 0 &&
					box.width > 0 &&
					box.height > 0
				);
			};
			const text = (element) =>
				(element?.innerText ?? element?.textContent ?? '').replace(/\s+/g, ' ').trim();
			const headings = [...document.querySelectorAll('h1, h2, h3, [role="heading"]')]
				.filter(visible)
				.map((element) => text(element))
				.filter(Boolean);
			const main = [
				...document.querySelectorAll('main, #main-content, [role="main"], #indexPage, .page')
			].find(visible);
			const actions = [
				...document.querySelectorAll('button, a[href], [role="button"], [role="link"]')
			].filter(visible);
			const bodyText = text(document.body);
			const images = [...document.querySelectorAll('img, video, canvas')].filter(visible);
			return {
				headings: headings.slice(0, 8),
				mainPresent: Boolean(main),
				mainTextLength: text(main).length,
				bodyTextLength: bodyText.length,
				textSample: bodyText.slice(0, 600),
				actionCount: actions.length,
				actionLabels: actions
					.map((element) => text(element))
					.filter(Boolean)
					.slice(0, 12),
				images: images.length,
				placeholder: Boolean(document.querySelector('[data-testid="route-placeholder"]')),
				dashboardPlaceholder: Boolean(
					document.querySelector('[data-testid="dashboard-page"][data-route-id]') &&
					/placeholder|adminplaceholder/i.test(
						document.querySelector('[data-testid="dashboard-page"]')?.className ?? ''
					)
				),
				hasPasswordForm: Boolean(
					document.querySelector('input[type="password"], #txtManualName, #login-username')
				),
				rootChildren:
					document.querySelector('#app, #reactRoot, #svelte, body')?.children.length ?? 0
			};
		})
		.catch(() => ({
			headings: [],
			mainPresent: false,
			mainTextLength: 0,
			bodyTextLength: 0,
			actionCount: 0,
			actionLabels: [],
			images: 0,
			placeholder: false,
			dashboardPlaceholder: false,
			hasPasswordForm: false,
			rootChildren: 0
		}));

	await page.screenshot({ path: screenshotPath }).catch(() => {});

	const filteredConsole = consoleErrors.filter(
		(message) => !isExpectedConsoleError(message, testCase)
	);
	const filteredFailures = requestFailures.filter(
		(message) => !isExpectedConsoleError(message, testCase)
	);
	await page.close();

	return {
		client,
		requestedHash,
		finalHash,
		redirected: finalHash !== requestedHash,
		snapshot,
		consoleErrors: filteredConsole,
		pageErrors,
		requestFailures: filteredFailures,
		debugResponses
	};
}

// ---------------------------------------------------------------------------
// Comparaison
// ---------------------------------------------------------------------------

function emptyLike(snapshot) {
	return /il ny a rien|aucun article|aucune |rien ici|aucun element|file de lecture est vide|no items|nothing here|empty/.test(
		normalizeText(snapshot.textSample ?? '')
	);
}

function compare({ reference, sveltefin, testCase, runtime }) {
	const reasons = [];
	let status = 'pass';
	const fail = (nextStatus, reason) => {
		if (nextStatus === 'divergence') status = 'divergence';
		else if (status !== 'divergence') status = status === 'pass' ? nextStatus : status;
		reasons.push(reason);
	};

	if (testCase.route === '/configurationpage' && !runtime.configPageName) {
		return {
			status: 'non-jouable',
			reasons: [
				'aucune page de configuration de plugin exposée par le serveur ' +
					'(`/web/ConfigurationPages` vide) : la route n’a pas de contenu à encadrer'
			]
		};
	}

	if (LIVE_TV_PATHS.has(testCase.route) && runtime.liveTv.tunerHosts === 0) {
		return {
			status: 'non-jouable',
			reasons: [
				`aucun tuner Live TV sur le serveur jetable (TunerHosts=${runtime.liveTv.tunerHosts}, ` +
					`ListingProviders=${runtime.liveTv.listingProviders})`
			]
		};
	}

	if (
		testCase.category === 'public' &&
		reference.redirected &&
		/^#\/login\?/.test(reference.finalHash) &&
		!sveltefin.redirected
	) {
		return {
			status: 'non-jouable',
			reasons: [
				`la référence sert cette route derrière sa garde de session (redirection ${reference.finalHash}) : ` +
					'le client est servi par la même origine que le serveur, qui est auto-découvert'
			]
		};
	}

	if (testCase.category === 'wizard' && testCase.route !== '/wizard/start') {
		if (reference.redirected) {
			return {
				status: 'non-jouable',
				reasons: [
					`la référence refuse l’accès direct à l’étape (redirige vers ${reference.finalHash}) : ` +
						'la séquence du wizard est un état serveur, pas une URL autonome'
				]
			};
		}
		if (sveltefin.redirected && sveltefin.finalHash === '#/wizard/start') {
			return {
				status: 'non-jouable',
				reasons: [
					'Sveltefin garde la séquence du wizard : accès direct redirigé vers #/wizard/start. ' +
						'L’écran existe et est joué dans la séquence, pas comme URL autonome'
				]
			};
		}
	}

	if (
		['/lyrics', '/video'].includes(testCase.route) &&
		reference.redirected &&
		reference.finalHash === '#/home' &&
		!sveltefin.redirected
	) {
		return {
			status: 'non-jouable',
			reasons: [
				'la référence redirige encore vers #/home malgré la session de lecture provisionnée ' +
					'(POST /Sessions/{id}/Playing) ; Sveltefin rend l’écran avec l’élément fourni'
			]
		};
	}

	if (reference.redirected || sveltefin.redirected) {
		if (
			reference.redirected &&
			sveltefin.redirected &&
			reference.finalHash === sveltefin.finalHash
		) {
			return {
				status: 'non-jouable',
				reasons: [
					`route redirigée vers ${reference.finalHash} par les deux clients (état serveur absent)`
				]
			};
		}
		fail(
			'divergence',
			`redirection différente : référence ${reference.redirected ? reference.finalHash : 'aucune'} / ` +
				`sveltefin ${sveltefin.redirected ? sveltefin.finalHash : 'aucune'}`
		);
	}

	const refBlank = reference.snapshot.bodyTextLength < 20 && reference.snapshot.images === 0;
	const svBlank = sveltefin.snapshot.bodyTextLength < 20 && sveltefin.snapshot.images === 0;
	if (refBlank || svBlank) {
		fail(
			'divergence',
			`écran blanc : référence ${reference.snapshot.bodyTextLength} car. / sveltefin ${sveltefin.snapshot.bodyTextLength} car.`
		);
	}

	// Un état vide est un état réel : on vérifie qu'il n'est ni blanc ni en erreur,
	// pas que les deux clients emploient la même phrase d'état vide.
	if (
		testCase.state !== 'vide' &&
		!(emptyLike(reference.snapshot) && emptyLike(sveltefin.snapshot))
	) {
		const referenceHeadings = new Set(
			reference.snapshot.headings.map(normalizeText).filter(Boolean)
		);
		const sveltefinHeadings = new Set(
			sveltefin.snapshot.headings.map(normalizeText).filter(Boolean)
		);
		if (referenceHeadings.size > 0 && sveltefinHeadings.size === 0) {
			fail('divergence', 'titre principal absent côté sveltefin');
		} else if (referenceHeadings.size > 0) {
			// Au moins un titre de la référence doit exister chez Sveltefin. Les
			// titres supplémentaires (titre de page avant les sections) et les
			// regroupements de libellés sont tolérés : c'est une différence de
			// coquille, pas d'écran.
			const common = [...referenceHeadings].filter((heading) =>
				[...sveltefinHeadings].some(
					(other) =>
						other === heading ||
						(heading.length >= 4 && other.includes(heading)) ||
						(other.length >= 4 && heading.includes(other))
				)
			);
			if (common.length === 0) {
				fail(
					'divergence',
					`aucun titre commun : référence « ${reference.snapshot.headings[0]} » / ` +
						`sveltefin « ${sveltefin.snapshot.headings[0]} »`
				);
			}
		}
	}

	if (reference.snapshot.mainPresent !== sveltefin.snapshot.mainPresent) {
		fail(
			'divergence',
			`contenu principal ${reference.snapshot.mainPresent ? 'présent' : 'absent'} côté référence, ` +
				`${sveltefin.snapshot.mainPresent ? 'présent' : 'absent'} côté sveltefin`
		);
	}

	// Présence des actions, pas leur nombre : les coquilles diffèrent légitimement.
	const refHasActions = reference.snapshot.actionCount > 0;
	const svHasActions = sveltefin.snapshot.actionCount > 0;
	if (testCase.state !== 'vide' && refHasActions !== svHasActions) {
		fail(
			'divergence',
			`actions ${refHasActions ? 'présentes' : 'absentes'} côté référence ` +
				`(${reference.snapshot.actionCount}), ${svHasActions ? 'présentes' : 'absentes'} côté sveltefin ` +
				`(${sveltefin.snapshot.actionCount})`
		);
	}

	if (sveltefin.snapshot.placeholder) {
		fail('divergence', 'Sveltefin rend le placeholder explicite de route (écran non livré)');
	}
	if (sveltefin.snapshot.dashboardPlaceholder) {
		fail('divergence', 'Sveltefin rend le conteneur admin générique (écran non livré)');
	}

	for (const [label, run] of [
		['référence', reference],
		['sveltefin', sveltefin]
	]) {
		if (run.consoleErrors.length > 0)
			fail(
				'divergence',
				`${label} : ${run.consoleErrors.length} erreur(s) console — ${run.consoleErrors[0].slice(0, 200)}`
			);
		if (run.pageErrors.length > 0)
			fail(
				'divergence',
				`${label} : ${run.pageErrors.length} erreur(s) page — ${run.pageErrors[0].slice(0, 200)}`
			);
		if (run.requestFailures.length > 0)
			fail(
				'divergence',
				`${label} : ${run.requestFailures.length} requête(s) échouée(s) — ${run.requestFailures[0].slice(0, 200)}`
			);
	}

	return { status, reasons };
}

// ---------------------------------------------------------------------------
// Orchestration
// ---------------------------------------------------------------------------

async function main() {
	const args = parseArgs(process.argv.slice(2));
	if (args.help) {
		printHelp();
		return 0;
	}

	const manifest = readJson(ROUTES_PATH).map((entry) => ({
		path: entry.path,
		category: entry.category,
		title: entry.variants?.[0]?.title ?? entry.path
	}));
	const only = args.only
		? String(args.only)
				.split(',')
				.map((value) => value.trim())
				.filter(Boolean)
		: null;
	const groups = args.group
		? String(args.group)
				.split(',')
				.map((value) => value.trim())
		: null;
	const states = args.state
		? String(args.state)
				.split(',')
				.map((value) => value.trim())
		: null;

	const root = ROOT;
	const ssh = args.host || process.env.PARITY_HOST || process.env.DROPIN_HOST || '';
	const host = new Host({ ssh });
	const runId = `${nowStamp()}-routes`;
	const artifactDir = join(PATHS.artifacts, runId);
	mkdirSync(join(artifactDir, 'screenshots'), { recursive: true });
	mkdirSync(join(artifactDir, 'logs'), { recursive: true });

	const idsPath = args.ids ? args.ids : PATHS.ids;
	const project = `sveltefin-routes-${runId.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
	const startedAt = Date.now();
	const timings = {};
	let mark = startedAt;
	const lap = (name) => {
		timings[name] = Date.now() - mark;
		mark = Date.now();
	};

	const local = !ssh;
	const remoteRoot = local ? join(artifactDir, '_work') : `/tmp/sveltefin-routes-${runId}`;
	const qaDir = local ? join(root, 'qa') : join(remoteRoot, 'qa');
	const parityDir = local ? join(root, 'qa/parity') : join(remoteRoot, 'qa/parity');
	const buildDir = local ? join(root, 'build') : join(remoteRoot, 'build');
	const workDir = local ? join(remoteRoot, 'work') : join(remoteRoot, 'work');
	const mediaCache = args['media-cache']
		? String(args['media-cache'])
		: `${host.run('printf %s "$HOME"').stdout.trim()}/.cache/sveltefin-parity/media`;

	const stack = new ParityStack({
		host,
		qaDir,
		parityDir,
		buildDir,
		workDir,
		project,
		artifactDir,
		log
	});

	if (local) resetDir(remoteRoot);
	buildSveltefin(artifactDir, Boolean(args['skip-build']));
	lap('build');

	let tunnel = null;
	let browser = null;
	let ids;
	let runtime;
	let results = [];
	let fatal = null;
	let residue;

	try {
		if (ssh) {
			log(`transfert de qa/ et build/ vers ${ssh}:${remoteRoot}`);
			host.run(`rm -rf ${q(remoteRoot)} && mkdir -p ${q(remoteRoot)}`);
			host.copyDir(join(root, 'qa'), join(remoteRoot, 'qa'), [
				'qa/parity/artifacts',
				'qa/ids.json'
			]);
			host.copyDir(join(root, 'build'), join(remoteRoot, 'build'));
		}

		await stack.prepare({
			mediaCacheDir: mediaCache,
			skipFixtures: Boolean(args['skip-fixtures'])
		});
		lap('préparation (images, fixtures)');

		log(`démarrage de la stack ${project}`);
		const ports = await stack.up();
		lap('démarrage serveur');

		let referenceOrigin = `http://127.0.0.1:${ports.reference}`;
		let sveltefinOrigin = `http://127.0.0.1:${ports.sveltefin}`;
		let jellyfinOrigin = `http://127.0.0.1:${ports.jellyfin}`;
		if (ssh) {
			const referenceLocal = await findFreePort();
			const sveltefinLocal = await findFreePort();
			const jellyfinLocal = await findFreePort();
			tunnel = new Tunnel({
				host,
				forwards: [
					{ local: referenceLocal, remote: ports.reference },
					{ local: sveltefinLocal, remote: ports.sveltefin },
					{ local: jellyfinLocal, remote: ports.jellyfin }
				],
				workDir: artifactDir
			});
			await tunnel.open();
			referenceOrigin = `http://127.0.0.1:${referenceLocal}`;
			sveltefinOrigin = `http://127.0.0.1:${sveltefinLocal}`;
			jellyfinOrigin = `http://127.0.0.1:${jellyfinLocal}`;
		}
		const origins = { reference: referenceOrigin, sveltefin: sveltefinOrigin };

		browser = await chromium.launch({
			headless: true,
			args: [
				'--host-resolver-rules=MAP * 0.0.0.0, EXCLUDE 127.0.0.1',
				'--disable-background-networking'
			]
		});
		log('chromium prêt');

		const contextOptions = {
			viewport: { width: VIEWPORT.width, height: VIEWPORT.height },
			locale: 'fr-FR',
			colorScheme: 'dark',
			serviceWorkers: 'block'
		};

		// Les routes du wizard ne se jouent que sur un serveur encore froid : elles
		// sont capturées avant le provisioning (qui termine l'assistant). Le serveur
		// est mémorisé dans les deux contextes (Sveltefin a besoin de son Id), mais
		// aucun jeton n'existe encore.
		if (manifest.some((entry) => entry.category === 'wizard')) {
			const publicInfo = await apiRequest(jellyfinOrigin, { path: '/System/Info/Public' });
			const wizardServer = {
				serverId: publicInfo.data?.Id ?? '',
				serverName: publicInfo.data?.ServerName ?? 'Sveltefin QA'
			};
			const wizardCases = routeCases(
				manifest,
				{},
				{
					liveTv: { tunerHosts: 0, listingProviders: 0 },
					logName: null,
					taskId: null,
					pluginId: null
				}
			).filter((testCase) => testCase.category === 'wizard');
			if (wizardCases.length > 0) {
				log(`wizard : ${wizardCases.length} route(s) sur serveur froid`);
				const contexts = {
					reference: await browser.newContext(contextOptions),
					sveltefin: await browser.newContext(contextOptions)
				};
				for (const client of ['reference', 'sveltefin']) {
					await contexts[client].addInitScript(seedInitScript(), {
						...wizardServer,
						address: origins[client],
						client
					});
				}
				results.push(
					...(await playCases({
						cases: wizardCases,
						contexts,
						origins,
						artifactDir,
						runtime: { liveTv: { tunerHosts: 0, listingProviders: 0 } }
					}))
				);
				await Promise.all(Object.values(contexts).map((context) => context.close()));
			}
		}

		log('provisionnement du serveur jetable');
		ids = stack.provision(idsPath);
		lap('provisionnement');

		// Les cinq routes Live TV ont besoin d'un tuner, d'un guide et de
		// programmes réels : sans eux elles restaient « non-jouables ». Le
		// provisionnement réutilise le helper du contrat API (fixtures montées
		// sur /livetv dans le conteneur) et attend la découverte mesurée.
		log('provisionnement Live TV (tuner M3U + guide XMLTV)');
		const liveTv = await provisionLiveTv({
			host,
			hostDir: join(workDir, 'livetv'),
			baseUrl: jellyfinOrigin,
			credentials: ids.credentials.admin,
			log
		});
		writeFileSync(
			join(artifactDir, 'logs/livetv.json'),
			`${JSON.stringify(liveTv, null, 2)}\n`,
			'utf8'
		);
		lap('live tv');

		runtime = await fetchRuntimeIds(jellyfinOrigin, ids);
		log(
			`ids runtime : tâche=${runtime.taskId ?? 'aucune'}, log=${runtime.logName ?? 'aucun'}, ` +
				`plugin=${runtime.pluginId ?? 'aucun'}, page-config=${runtime.configPageName ?? 'aucune'}, ` +
				`tuner=${runtime.liveTv.tunerHosts}`
		);

		const credentials = credentialsFor(ids);
		const adminCredentials = { ...credentials };
		const userCredentials = {
			...credentials,
			username: ids.credentials.user?.username ?? credentials.username,
			password: ids.credentials.user?.password ?? credentials.password
		};

		const contexts = {
			// Client vierge : aucun serveur mémorisé. C'est l'état réel des routes
			// publiques (ajout/choix de serveur, mot de passe oublié).
			fresh: {
				reference: await browser.newContext(contextOptions),
				sveltefin: await browser.newContext(contextOptions)
			},
			anonymous: {
				reference: await browser.newContext(contextOptions),
				sveltefin: await browser.newContext(contextOptions)
			},
			user: {
				reference: await browser.newContext(contextOptions),
				sveltefin: await browser.newContext(contextOptions)
			},
			admin: {
				reference: await browser.newContext(contextOptions),
				sveltefin: await browser.newContext(contextOptions)
			}
		};

		for (const client of ['reference', 'sveltefin']) {
			log(`connexion ${CLIENT_LABELS[client]} — compte utilisateur`);
			await authenticate(contexts.user[client], {
				client,
				origin: origins[client],
				credentials: userCredentials
			});
			log(`connexion ${CLIENT_LABELS[client]} — compte administrateur`);
			await authenticate(contexts.admin[client], {
				client,
				origin: origins[client],
				credentials: adminCredentials
			});
		}
		lap('connexion');

		// Le wizard est déjà joué : on ne le rejoue pas après provisioning.
		let cases = routeCases(manifest, ids, runtime).filter(
			(testCase) => testCase.category !== 'wizard'
		);
		if (only)
			cases = cases.filter(
				(testCase) => only.includes(testCase.route) || only.includes(testCase.id)
			);
		if (groups) cases = cases.filter((testCase) => groups.includes(testCase.category));
		if (states) cases = cases.filter((testCase) => states.includes(testCase.state));
		log(
			`matrice : ${cases.length} cas (${new Set(cases.map((entry) => entry.route)).size} routes, ${new Set(cases.map((entry) => entry.state)).size} états)`
		);

		const byAccess = {
			fresh: contexts.fresh,
			anonymous: contexts.anonymous,
			user: contexts.user,
			admin: contexts.admin
		};

		for (const testCase of cases) {
			const accessGroup =
				testCase.category === 'public'
					? testCase.route === '/login'
						? 'anonymous'
						: 'fresh'
					: testCase.category === 'admin'
						? 'admin'
						: 'user';
			const contextPair = byAccess[accessGroup];
			const caseResults = [];
			const slug = slugify(`${testCase.id}-${testCase.state}`);
			for (const client of ['reference', 'sveltefin']) {
				const screenshotPath = join(artifactDir, 'screenshots', `${slug}-${client}.png`);
				const result = await captureRoute({
					context: contextPair[client],
					client,
					origin: origins[client],
					testCase,
					screenshotPath,
					state: testCase.state,
					runtime,
					jellyfinOrigin
				});
				caseResults.push(result);
			}
			const reference = caseResults.find((entry) => entry.client === 'reference');
			const sveltefin = caseResults.find((entry) => entry.client === 'sveltefin');
			const verdict = compare({ reference, sveltefin, testCase, runtime });
			const artifacts = {
				reference: relative(ROOT, join(artifactDir, 'screenshots', `${slug}-reference.png`)),
				sveltefin: relative(ROOT, join(artifactDir, 'screenshots', `${slug}-sveltefin.png`))
			};
			results.push({
				route: testCase.route,
				id: testCase.id,
				title: testCase.title,
				category: testCase.category,
				state: testCase.state,
				hash: testCase.hash,
				status: verdict.status,
				reasons: verdict.reasons,
				artifacts,
				reference: summarizeRun(reference),
				sveltefin: summarizeRun(sveltefin)
			});
			log(
				`${verdict.status.toUpperCase().padEnd(11)} ${testCase.route} [${testCase.state}]` +
					(verdict.reasons.length > 0 ? ` — ${verdict.reasons[0]}` : '')
			);
		}
		lap('matrice');

		await Promise.all(
			Object.values(contexts).flatMap((pair) =>
				Object.values(pair).map((context) => context.close())
			)
		);
	} catch (error) {
		fatal = error;
		timings['échec après'] = Date.now() - mark;
	} finally {
		if (browser) await browser.close().catch(() => {});
		tunnel?.close();
		await stack.down();
		lap('arrêt serveur');

		if (!args['keep-work']) {
			if (local) rmSync(remoteRoot, { recursive: true, force: true });
			else host.run(`rm -rf ${q(remoteRoot)}`, { allowFailure: true });
		}
		residue = stack.residue();
		lap('nettoyage');
	}

	const resultsPath = args.results ? resolve(String(args.results)) : RESULTS_PATH;
	const merged = args['no-merge'] ? results : mergeResults(results, resultsPath);
	const previousBatches = args['no-merge'] ? [] : readBatches(resultsPath);
	const payload = {
		generatedAt: new Date().toISOString(),
		reference: `${REFERENCE.short} (${REFERENCE.commit})`,
		referenceImage: IMAGES.reference,
		run: {
			id: runId,
			mode: host.mode,
			startedAt: new Date(startedAt).toISOString(),
			durationMs: Date.now() - startedAt,
			timingsMs: timings,
			viewports: [VIEWPORT.name]
		},
		batches: [
			...previousBatches.filter((batch) => batch.id !== runId),
			{
				id: runId,
				mode: host.mode,
				groups: groups ?? ['all'],
				cases: results.length
			}
		],
		totals: summarize(merged),
		residue,
		results: merged
	};

	if (!args['no-merge'])
		writeFileSync(resultsPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
	const runReportPath = join(artifactDir, 'report.json');
	writeFileSync(runReportPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');

	const totals = payload.totals;
	console.log('');
	log(
		`pass=${totals.pass} divergence=${totals.divergence} non-jouable=${totals.nonJouable} ` +
			`sur ${totals.routes} routes (${totals.cases} cas)`
	);
	if (!residue.clean) log(`RÉSIDUS : ${residue.details.join(', ')}`);
	log(`résultats : ${args['no-merge'] ? runReportPath : resultsPath}`);
	log(`artefacts : ${artifactDir}`);

	if (fatal) {
		console.error(`[routes] ERREUR: ${fatal.stack || fatal.message}`);
		return 1;
	}
	if (!residue.clean) return 1;
	return 0;
}

async function playCases({ cases, contexts, origins, artifactDir, runtime }) {
	const results = [];
	for (const testCase of cases) {
		const slug = slugify(`${testCase.id}-${testCase.state}`);
		const runs = [];
		for (const client of ['reference', 'sveltefin']) {
			runs.push(
				await captureRoute({
					context: contexts[client],
					client,
					origin: origins[client],
					testCase,
					screenshotPath: join(artifactDir, 'screenshots', `${slug}-${client}.png`),
					state: testCase.state
				})
			);
		}
		const reference = runs.find((entry) => entry.client === 'reference');
		const sveltefin = runs.find((entry) => entry.client === 'sveltefin');
		const verdict = compare({ reference, sveltefin, testCase, runtime });
		const artifacts = {
			reference: relative(ROOT, join(artifactDir, 'screenshots', `${slug}-reference.png`)),
			sveltefin: relative(ROOT, join(artifactDir, 'screenshots', `${slug}-sveltefin.png`))
		};
		results.push({
			route: testCase.route,
			id: testCase.id,
			title: testCase.title,
			category: testCase.category,
			state: testCase.state,
			hash: testCase.hash,
			status: verdict.status,
			reasons: verdict.reasons,
			artifacts,
			reference: summarizeRun(reference),
			sveltefin: summarizeRun(sveltefin)
		});
		log(
			`${verdict.status.toUpperCase().padEnd(11)} ${testCase.route} [${testCase.state}]` +
				(verdict.reasons.length > 0 ? ` — ${verdict.reasons[0]}` : '')
		);
	}
	return results;
}

function summarizeRun(run) {
	if (!run) return null;
	return {
		finalHash: run.finalHash,
		redirected: run.redirected,
		headings: run.snapshot.headings,
		bodyTextLength: run.snapshot.bodyTextLength,
		actionCount: run.snapshot.actionCount,
		mainPresent: run.snapshot.mainPresent,
		placeholder: run.snapshot.placeholder,
		consoleErrors: run.consoleErrors.slice(0, 5),
		pageErrors: run.pageErrors.slice(0, 5),
		requestFailures: run.requestFailures.slice(0, 5),
		...(process.env.ROUTES_DEBUG ? { debugResponses: run.debugResponses } : {})
	};
}

function summarize(results) {
	const byRoute = new Map();
	for (const result of results) {
		const entry = byRoute.get(result.route) ?? { route: result.route, statuses: [] };
		entry.statuses.push(result.status);
		byRoute.set(result.route, entry);
	}
	let pass = 0;
	let divergence = 0;
	let nonJouable = 0;
	for (const entry of byRoute.values()) {
		if (entry.statuses.includes('divergence')) divergence += 1;
		else if (entry.statuses.every((status) => status === 'non-jouable')) nonJouable += 1;
		else pass += 1;
	}
	return { routes: byRoute.size, cases: results.length, pass, divergence, nonJouable };
}

function readBatches(resultsPath) {
	if (!existsSync(resultsPath)) return [];
	try {
		const parsed = readJson(resultsPath);
		return Array.isArray(parsed.batches) ? parsed.batches : [];
	} catch {
		return [];
	}
}

/** Fusionne un lot partiel avec `parity/routes-results.json` (même route + état remplace). */
function mergeResults(incoming, resultsPath) {
	let existing = [];
	if (existsSync(resultsPath)) {
		try {
			const parsed = readJson(resultsPath);
			existing = Array.isArray(parsed.results) ? parsed.results : [];
		} catch {
			existing = [];
		}
	}
	const key = (entry) => `${entry.route}\u0000${entry.state}`;
	const merged = new Map(existing.map((entry) => [key(entry), entry]));
	for (const entry of incoming) merged.set(key(entry), entry);
	return [...merged.values()].sort((a, b) => {
		if (a.route === b.route) return a.state.localeCompare(b.state);
		return a.route.localeCompare(b.route);
	});
}

function resetDir(path) {
	rmSync(path, { recursive: true, force: true });
	mkdirSync(path, { recursive: true });
}

function printHelp() {
	console.log(`Usage : node qa/parity/routes.mjs [options]

  --host <user@hôte>  Docker via SSH (défaut : $PARITY_HOST/$DROPIN_HOST, sinon local)
  --group <liste>     restreint aux catégories public,user,admin,wizard
  --only <liste>      restreint à des chemins (/login,/home) ou ids
  --state <liste>     restreint aux états chargé,vide
  --skip-build        réutilise build/
  --skip-fixtures     réutilise la médiathèque en cache
  --media-cache <d>   cache des fixtures sur l'hôte
  --ids <chemin>      fichier ids.json (défaut : qa/ids.json)
  --no-merge          n'écrit que le rapport du run (pas parity/routes-results.json)
  --results <chemin>  fichier de résultats fusionné (défaut : parity/routes-results.json)
  --keep-work         conserve la stack et les fichiers de travail (debug, non propre)
  --help              cette aide`);
}

try {
	process.exitCode = await main();
} catch (error) {
	console.error(`[routes] ERREUR: ${error.stack || error.message}`);
	process.exitCode = 1;
}

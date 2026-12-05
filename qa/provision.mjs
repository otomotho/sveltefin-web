#!/usr/bin/env node
// Provision a cold Jellyfin QA server through its admin API and export the
// stable IDs the Playwright dual-run harness needs.
//
// No dependencies: Node >= 18 (global fetch). Idempotent: run it twice against
// the same server and it converges (libraries, users, policies, states).
//
// Usage:
//   node qa/provision.mjs --base-url http://127.0.0.1:8096
//
// Environment fallbacks: JELLYFIN_URL, QA_ADMIN_USER, QA_ADMIN_PASSWORD,
// QA_USER_PASSWORD, QA_OUT.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const args = parseArgs(process.argv.slice(2));

const BASE_URL = (args['base-url'] || process.env.JELLYFIN_URL || 'http://127.0.0.1:8096').replace(
	/\/+$/,
	''
);
const ADMIN_USER = args['admin-user'] || process.env.QA_ADMIN_USER || 'admin';
const ADMIN_PASSWORD =
	args['admin-password'] || process.env.QA_ADMIN_PASSWORD || 'sveltefin-qa-admin';
const USER_PASSWORD = args['user-password'] || process.env.QA_USER_PASSWORD || 'sveltefin-qa-user';
const CHILD_PASSWORD =
	args['child-password'] || process.env.QA_CHILD_PASSWORD || 'sveltefin-qa-child';
const OUT = resolve(args.out || process.env.QA_OUT || `${HERE}/ids.json`);
const TIMEOUT_MS = Number(args.timeout || process.env.QA_TIMEOUT_MS || 180_000);
const START = performance.now();
const timings = {};

const LIBRARIES = [
	{ name: 'Movies', collectionType: 'movies', path: '/media/Movies' },
	{ name: 'Shows', collectionType: 'tvshows', path: '/media/Shows' },
	{ name: 'Music', collectionType: 'music', path: '/media/Music' },
	{ name: 'Books', collectionType: 'books', path: '/media/Books' },
	{
		name: 'Photos',
		collectionType: 'homevideos',
		path: '/media/Photos',
		options: { EnablePhotos: true }
	}
];

const LIBRARY_OPTIONS = {
	Enabled: true,
	EnableInternetProviders: false,
	EnableRealtimeMonitor: false,
	EnableChapterImageExtraction: false,
	ExtractChapterImagesDuringLibraryScan: false,
	EnableTrickplayImageExtraction: false,
	ExtractTrickplayImagesDuringLibraryScan: false,
	SaveLocalMetadata: false,
	EnableAutomaticSeriesGrouping: true
};

// ---------------------------------------------------------------------------
// tiny HTTP client
// ---------------------------------------------------------------------------

function log(...parts) {
	console.log(`[provision] ${parts.join(' ')}`);
}

function elapsed() {
	return Math.round(performance.now() - START);
}

function stage(name, extra = '') {
	timings[name] = elapsed();
	log(`${name} @ ${timings[name]} ms${extra ? ` (${extra})` : ''}`);
}

function parseArgs(argv) {
	const out = {};
	for (let i = 0; i < argv.length; i++) {
		if (!argv[i].startsWith('--')) continue;
		const key = argv[i].slice(2);
		const next = argv[i + 1];
		if (next === undefined || next.startsWith('--')) out[key] = true;
		else {
			out[key] = next;
			i++;
		}
	}
	return out;
}

function sleep(ms) {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

class HttpError extends Error {
	constructor(status, method, path, payload) {
		const detail = payload && (payload.Message || payload.title || payload.detail);
		super(`${method} ${path} -> HTTP ${status}${detail ? `: ${detail}` : ''}`);
		this.status = status;
		this.payload = payload;
	}
}

async function request(
	path,
	{
		method = 'GET',
		token,
		deviceId = 'sveltefin-qa-provision',
		body,
		rawBody,
		bodyBytes,
		contentType,
		query,
		clientInfo = false,
		timeoutMs = 30_000
	} = {}
) {
	const url = new URL(`${BASE_URL}${path}`);
	for (const [key, value] of Object.entries(query || {})) {
		if (value === undefined || value === null) continue;
		url.searchParams.set(key, Array.isArray(value) ? value.join(',') : String(value));
	}

	const headers = { Accept: 'application/json' };
	// The wizard endpoints break if an Authorization header without a token is
	// present (403/404 instead of first-time setup), so only send client info
	// where the API expects it (login) and a token everywhere authenticated.
	if (token) {
		const authClient = `MediaBrowser Client="sveltefin-qa", Device="provision", DeviceId="${deviceId}", Version="1.0.0"`;
		headers.Authorization = `${authClient}, Token="${token}"`;
		headers['X-Emby-Token'] = token;
	} else if (clientInfo) {
		headers.Authorization = `MediaBrowser Client="sveltefin-qa", Device="provision", DeviceId="${deviceId}", Version="1.0.0"`;
	}
	if (contentType) headers['Content-Type'] = contentType;
	else if (bodyBytes !== undefined) headers['Content-Type'] = 'application/octet-stream';
	else if (body !== undefined) headers['Content-Type'] = 'application/json';

	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), timeoutMs);
	try {
		const response = await fetch(url, {
			method,
			headers,
			body:
				bodyBytes !== undefined
					? bodyBytes
					: rawBody !== undefined
						? rawBody
						: body === undefined
							? undefined
							: JSON.stringify(body),
			signal: controller.signal
		});
		const text = await response.text();
		let data;
		if (text) {
			try {
				data = JSON.parse(text);
			} catch {
				data = text;
			}
		}
		if (!response.ok) throw new HttpError(response.status, method, path, data);
		return data;
	} finally {
		clearTimeout(timer);
	}
}

// Retry while the server answers 503 (still starting) or the socket refuses.
async function retryRequest(path, options = {}) {
	const deadline = Date.now() + TIMEOUT_MS;
	let lastError;
	while (Date.now() < deadline) {
		try {
			return await request(path, options);
		} catch (error) {
			lastError = error;
			const retryable = error instanceof HttpError ? error.status === 503 : true;
			if (!retryable) throw error;
			await sleep(1_000);
		}
	}
	throw new Error(`timed out waiting for ${path}: ${lastError?.message || 'unknown error'}`);
}

// ---------------------------------------------------------------------------
// startup wizard + auth
// ---------------------------------------------------------------------------

// /health answers 200 with "Degraded" while the core is still booting; only
// "Healthy" means the API is ready for the wizard (early calls can 404).
async function waitForHealthy() {
	const deadline = Date.now() + TIMEOUT_MS;
	while (Date.now() < deadline) {
		try {
			const body = await request('/health', { timeoutMs: 5_000 });
			if (String(body).trim() === 'Healthy') return;
		} catch {
			// not listening yet
		}
		await sleep(500);
	}
	throw new Error(`server at ${BASE_URL} never became healthy in ${TIMEOUT_MS} ms`);
}

async function ensureWizard() {
	const info = await retryRequest('/System/Info/Public');
	if (info.StartupWizardCompleted) {
		log('startup wizard already completed');
		return info;
	}

	// The public endpoint can answer before the core is ready; the wizard calls
	// below retry on 503 until the server is actually accepting writes.
	await retryRequest('/Startup/Configuration', {
		method: 'POST',
		body: {
			ServerName: 'Sveltefin QA',
			UICulture: 'en-US',
			MetadataCountryCode: 'US',
			PreferredMetadataLanguage: 'en'
		}
	});

	// The first user can only be set once: a retried wizard (previous partial
	// run) returns 403. Skip it when the value is only a placeholder. Selon le
	// build 12.4 épinglé, `/Startup/User` renvoie `root` ou `MyJellyfinUser`
	// avant toute création réelle : les deux sont remplacés par le compte QA.
	const PLACEHOLDER_USERS = new Set(['root', 'MyJellyfinUser', '']);
	const firstUser = await retryRequest('/Startup/User');
	if (!firstUser?.Name || PLACEHOLDER_USERS.has(firstUser.Name)) {
		await retryRequest('/Startup/User', {
			method: 'POST',
			body: { Name: ADMIN_USER, Password: ADMIN_PASSWORD }
		});
	} else if (firstUser.Name !== ADMIN_USER) {
		throw new Error(
			`startup user is "${firstUser.Name}", expected "${ADMIN_USER}"; wipe the config volume and rerun`
		);
	}

	await retryRequest('/Startup/RemoteAccess', {
		method: 'POST',
		body: { EnableRemoteAccess: true }
	});
	await retryRequest('/Startup/Complete', { method: 'POST' });
	log('startup wizard completed');
	return retryRequest('/System/Info/Public');
}

async function authenticate(username, password) {
	// Jellyfin rotates the access token when the same DeviceId logs in again,
	// which would invalidate tokens we still hold (the admin one). Every login
	// therefore gets its own throw-away device id.
	const deviceId = `sveltefin-qa-${username}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
	const result = await request('/Users/AuthenticateByName', {
		method: 'POST',
		clientInfo: true,
		deviceId,
		body: { Username: username, Pw: password }
	});
	if (!result?.AccessToken) throw new Error(`no access token for ${username}`);
	return { token: result.AccessToken, user: result.User, serverId: result.ServerId, deviceId };
}

// ---------------------------------------------------------------------------
// libraries
// ---------------------------------------------------------------------------

async function ensureLibraries(adminToken) {
	let folders = await request('/Library/VirtualFolders', { token: adminToken });
	for (const library of LIBRARIES) {
		let folder = folders.find((entry) => entry.Name === library.name);
		if (!folder) {
			log(`creating library ${library.name} (${library.collectionType})`);
			await request('/Library/VirtualFolders', {
				method: 'POST',
				token: adminToken,
				query: {
					name: library.name,
					collectionType: library.collectionType,
					paths: library.path,
					refreshLibrary: false
				},
				body: {
					LibraryOptions: { ...LIBRARY_OPTIONS, ...(library.options || {}) }
				}
			});
		} else if (!(folder.Locations || []).includes(library.path)) {
			log(`adding path ${library.path} to existing library ${library.name}`);
			await request('/Library/VirtualFolders/Paths', {
				method: 'POST',
				token: adminToken,
				query: { refreshLibrary: false },
				body: { Name: library.name, Path: library.path }
			});
		}
		folders = await request('/Library/VirtualFolders', { token: adminToken });
		folder = folders.find((entry) => entry.Name === library.name);
		if (!folder) throw new Error(`library ${library.name} was not created`);
		library.id = folder.ItemId;
	}
	return folders;
}

// ---------------------------------------------------------------------------
// scan
// ---------------------------------------------------------------------------

async function waitForScan(adminToken, timeoutMs) {
	const before = await request('/ScheduledTasks', { token: adminToken });
	const taskBefore = before.find((task) => task.Key === 'RefreshLibrary');
	const previousEnd = taskBefore?.LastExecutionResult?.EndTimeUtc || null;

	await request('/Library/Refresh', { method: 'POST', token: adminToken });
	const started = Date.now();

	let last = null;
	while (Date.now() - started < timeoutMs) {
		const tasks = await request('/ScheduledTasks', { token: adminToken });
		const task = tasks.find((entry) => entry.Key === 'RefreshLibrary');
		last = task;
		if (task) {
			const finished =
				task.State === 'Idle' &&
				task.LastExecutionResult?.EndTimeUtc &&
				task.LastExecutionResult.EndTimeUtc !== previousEnd;
			if (finished) {
				const status = task.LastExecutionResult.Status;
				if (status !== 'Completed') {
					throw new Error(
						`library scan ended with ${status}: ${task.LastExecutionResult.ErrorMessage || 'no detail'}`
					);
				}
				return { ms: Date.now() - started, result: task.LastExecutionResult };
			}
		}
		await sleep(500);
	}
	throw new Error(
		`library scan did not finish in ${timeoutMs} ms (last state: ${last?.State || 'unknown'})`
	);
}

const REQUIRED_ITEMS = {
	movie4k: 'Aurora Drift (2026) - 2160p HEVC HDR.mp4',
	movie1080: 'Harbor Lights (2025) - 1080p H.264.mkv',
	episodeS01E01: 'Signal Lost S01E01 - Static.mkv',
	episodeS01E02: 'Signal Lost S01E02 - Carrier.mkv',
	episodeS01E03: 'Signal Lost S01E03 - Noise Floor.mkv',
	episodeS02E01: 'Signal Lost S02E01 - Reboot.mkv',
	episodeS02E02: 'Signal Lost S02E02 - Handshake.mkv',
	episodeS02E03: 'Signal Lost S02E03 - Dead Air.mkv',
	track1: '01 - Open Water.flac',
	track2: '02 - Salt and Steel.flac',
	track3: '03 - Night Watch.flac',
	book: 'The Little Server That Could.epub',
	photo: 'Harbor Sunset.jpg'
};

const ARTWORK_DIR = resolve(HERE, 'fixtures/artwork/qa');
// Un fichier par item, nommé d'après son titre (`make-artwork.py`) : aucune
// image partagée entre deux entrées de la bibliothèque.
const ARTWORK = {
	movie4k: 'aurora-drift.png',
	movie1080: 'harbor-lights.png',
	series: 'signal-lost.png',
	album: 'open-water.png',
	book: 'the-little-server-that-could.png',
	photo: 'harbor-sunset.png'
};

/**
 * Attache une affiche locale (PNG) à chaque élément indexé, via
 * `POST /Items/{id}/Images/Primary`, puis vérifie que
 * `GET /Items/{id}/Images/Primary` répond 200. Sans cette étape, Jellyfin
 * n'a aucun artwork (les fournisseurs Internet sont désactivés) et l'accueil
 * ne montre que des emplacements vides.
 */
async function attachArtwork(adminToken, targets) {
	const results = {};

	for (const [key, item] of Object.entries(targets)) {
		const file = ARTWORK[key];
		const itemId = item?.id || item?.Id;
		if (!file || !itemId) continue;

		const bytes = readFileSync(join(ARTWORK_DIR, file));
		// L'endpoint image de Jellyfin attend le corps en base64 (le contrôleur le
		// décode via FromBase64Transform), pas les octets bruts du PNG.
		await request(`/Items/${itemId}/Images/Primary`, {
			method: 'POST',
			token: adminToken,
			rawBody: bytes.toString('base64'),
			contentType: 'image/png'
		});

		const check = await fetch(`${BASE_URL}/Items/${itemId}/Images/Primary`, {
			headers: { 'X-Emby-Token': adminToken }
		});
		assert(
			check.status === 200,
			`artwork ${key} (${file}) did not return 200 (got ${check.status})`
		);
		results[key] = { itemId, file, status: check.status, bytes: bytes.length };
	}

	return results;
}

async function collectItems(adminToken, requiredCount, timeoutMs) {
	const started = Date.now();
	let items = [];
	while (Date.now() - started < timeoutMs) {
		const result = await request('/Items', {
			token: adminToken,
			query: {
				Recursive: true,
				IncludeItemTypes: 'Movie,Series,Season,Episode,MusicAlbum,Audio,Book,Photo',
				Fields: 'Path,RunTimeTicks',
				Limit: 500
			}
		});
		items = Array.isArray(result) ? result : result?.Items || [];
		const present = requiredCount(items);
		if (present) return { items, ms: Date.now() - started };
		await sleep(500);
	}
	return { items, ms: Date.now() - started, timedOut: true };
}

function byBasename(items, basename) {
	return items.find((item) => (item.Path || '').split(/[\\/]/).pop() === basename);
}

// ---------------------------------------------------------------------------
// users
// ---------------------------------------------------------------------------

async function ensureUsers(adminToken, libraries) {
	const existing = await request('/Users', { token: adminToken });
	const definitions = [
		{ role: 'admin', name: ADMIN_USER, password: ADMIN_PASSWORD },
		{ role: 'user', name: 'user', password: USER_PASSWORD },
		{ role: 'child', name: 'child', password: CHILD_PASSWORD }
	];
	const users = {};

	for (const definition of definitions) {
		let user = existing.find((entry) => entry.Name === definition.name);
		if (!user) {
			log(`creating user ${definition.name}`);
			user = await request('/Users/New', {
				method: 'POST',
				token: adminToken,
				body: { Name: definition.name, Password: definition.password }
			});
		}

		// A fresh QA server always matches. If a rerun finds a different password
		// there is no clean admin-side reset on 12.4, so fail loudly instead of
		// silently producing an ids.json whose credentials do not work.
		try {
			await authenticate(definition.name, definition.password);
		} catch {
			throw new Error(
				`cannot log in as ${definition.name}; wipe the config volume and rerun from a cold server`
			);
		}

		// Re-read the policy and mutate only the fields we care about, so a
		// partial POST never silently resets unrelated defaults.
		const current = await request(`/Users/${user.Id}`, { token: adminToken });
		const policy = { ...current.Policy };
		policy.IsAdministrator = definition.role === 'admin';
		policy.IsHidden = false;
		policy.IsDisabled = false;
		policy.EnableAllFolders = definition.role !== 'child';
		policy.EnabledFolders =
			definition.role === 'child' ? [libraries.Movies.id, libraries.Shows.id] : [];
		policy.EnableAllDevices = true;
		policy.EnableMediaPlayback = true;
		policy.EnableAudioPlaybackTranscoding = true;
		policy.EnableVideoPlaybackTranscoding = true;
		policy.EnablePlaybackRemuxing = true;
		policy.EnableRemoteAccess = true;
		// Le compte `user` doit pouvoir *regarder* la TV en direct : la route
		// `/livetv` est jouée avec ce compte par la matrice dual-run. L'admin
		// garde l'accès désactivé pour ne pas ajouter une section Live TV à
		// l'accueil admin comparé par le scénario `home` (Sveltefin ne rend pas
		// encore cette section). Le child reste restreint.
		policy.EnableLiveTvAccess = definition.role === 'user';
		policy.EnableLiveTvManagement = false;
		policy.EnableContentDownloading = definition.role === 'admin';
		policy.EnableContentDeletion = false;
		policy.EnableRemoteControlOfOtherUsers = definition.role === 'admin';
		policy.MaxParentalRating = definition.role === 'child' ? 13 : null;
		policy.BlockUnratedItems = [];
		await request(`/Users/${user.Id}/Policy`, {
			method: 'POST',
			token: adminToken,
			body: policy
		});

		users[definition.role] = {
			id: user.Id,
			name: definition.name,
			password: definition.password
		};
	}

	users.admin.isAdministrator = true;
	users.user.isAdministrator = false;
	users.child.isAdministrator = false;
	return users;
}

// ---------------------------------------------------------------------------
// user states (watched / resume / favorite / rating)
// ---------------------------------------------------------------------------

async function setUserData(token, userId, itemId, patch) {
	return request(`/UserItems/${itemId}/UserData`, {
		method: 'POST',
		token,
		query: { userId },
		body: patch
	});
}

async function getUserData(token, userId, itemId) {
	return request(`/UserItems/${itemId}/UserData`, {
		token,
		query: { userId }
	});
}

async function applyStates(users, itemsById) {
	// States live on the standard user so the child stays a restriction test.
	const user = users.user;
	const auth = await authenticate(user.name, user.password);

	const movie1080 = itemsById.movie1080;
	const episode = itemsById.episodeS01E01;
	const movie4k = itemsById.movie4k;
	const track = itemsById.track2;

	if (!movie1080 || !episode || !movie4k || !track) {
		throw new Error('missing fixture item for user states');
	}

	const runtimeTicks = Number(episode.runtimeTicks || 0);
	if (!runtimeTicks)
		throw new Error('episode has no RunTimeTicks; cannot compute a 45% resume point');
	const resumeTicks = Math.floor(runtimeTicks * 0.45);

	const wanted = {
		watched: { item: movie1080, patch: { Played: true } },
		resume: {
			item: episode,
			patch: { Played: false, PlaybackPositionTicks: resumeTicks, PlayedPercentage: 45 }
		},
		favorite: { item: movie4k, patch: { IsFavorite: true } },
		rated: { item: track, patch: { Rating: 8 } }
	};

	const states = {};
	for (const [name, { item, patch }] of Object.entries(wanted)) {
		await setUserData(auth.token, user.id, item.id, patch);
		const data = await getUserData(auth.token, user.id, item.id);
		states[name] = {
			userId: user.id,
			itemId: item.id,
			requested: patch,
			actual: {
				Played: data.Played,
				PlaybackPositionTicks: data.PlaybackPositionTicks,
				PlayedPercentage: data.PlayedPercentage,
				IsFavorite: data.IsFavorite,
				Rating: data.Rating
			}
		};
	}

	// Verify the server actually stored what we asked for (catches endpoint
	// changes early instead of producing a silently useless ids.json).
	assert(states.watched.actual.Played === true, 'watched state was not persisted');
	assert(
		states.resume.actual.PlaybackPositionTicks === resumeTicks,
		'resume position was not persisted'
	);
	assert(states.resume.actual.PlayedPercentage === 45, 'resume percentage was not persisted');
	assert(states.favorite.actual.IsFavorite === true, 'favorite state was not persisted');
	assert(Number(states.rated.actual.Rating) === 8, 'rating state was not persisted');
	return states;
}

function assert(condition, message) {
	if (!condition) throw new Error(message);
}

// ---------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------

async function main() {
	log(`target ${BASE_URL}`);

	await waitForHealthy();
	stage('server-healthy');

	const info = await ensureWizard();
	stage('server-ready');

	const admin = await authenticate(ADMIN_USER, ADMIN_PASSWORD);
	const adminToken = admin.token;
	stage('authenticated');

	const folders = await ensureLibraries(adminToken);
	const libraries = {};
	for (const definition of LIBRARIES) {
		const folder = folders.find((entry) => entry.Name === definition.name);
		libraries[definition.name] = {
			id: definition.id,
			collectionType: definition.collectionType,
			path: definition.path,
			itemId: folder?.ItemId || definition.id
		};
	}
	stage('libraries');

	const scan = await waitForScan(adminToken, TIMEOUT_MS);
	stage('scan', `${(scan.ms / 1000).toFixed(1)} s, status ${scan.result.Status}`);

	const {
		items,
		ms: collectMs,
		timedOut
	} = await collectItems(
		adminToken,
		(all) => {
			const found = Object.values(REQUIRED_ITEMS).every((basename) =>
				Boolean(byBasename(all, basename))
			);
			return found && all.some((item) => item.Type === 'Series' && item.Name === 'Signal Lost');
		},
		TIMEOUT_MS
	);
	if (timedOut) log(`warning: not every expected item showed up after ${collectMs} ms`);
	stage('items-visible', `${items.length} items`);

	const itemsById = {};
	for (const [key, basename] of Object.entries(REQUIRED_ITEMS)) {
		const item = byBasename(items, basename);
		if (!item) {
			log(`warning: missing item ${key} (${basename})`);
			continue;
		}
		itemsById[key] = {
			id: item.Id,
			name: item.Name,
			type: item.Type,
			path: item.Path,
			runtimeTicks: item.RunTimeTicks ?? null
		};
	}

	const series = items.find((item) => item.Type === 'Series' && item.Name === 'Signal Lost');
	const seasons = items
		.filter((item) => item.Type === 'Season' && item.SeriesId === series?.Id)
		.sort((a, b) => (a.IndexNumber || 0) - (b.IndexNumber || 0))
		.map((item) => ({
			id: item.Id,
			name: item.Name,
			indexNumber: item.IndexNumber,
			path: item.Path
		}));
	const album = items.find((item) => item.Type === 'MusicAlbum' && item.Name === 'Open Water');

	const artwork = await attachArtwork(adminToken, {
		movie4k: itemsById.movie4k,
		movie1080: itemsById.movie1080,
		series,
		album,
		book: itemsById.book,
		photo: itemsById.photo
	});
	stage('artwork', `${Object.keys(artwork).length} images`);

	const users = await ensureUsers(adminToken, libraries);
	stage('users');

	const states = await applyStates(users, itemsById);
	stage('states');

	const idFile = {
		generatedAt: new Date().toISOString(),
		baseUrl: BASE_URL,
		server: {
			id: info.Id,
			name: info.ServerName,
			version: info.Version,
			startupWizardCompleted: info.StartupWizardCompleted
		},
		credentials: {
			admin: { username: users.admin.name, password: users.admin.password },
			user: { username: users.user.name, password: users.user.password },
			child: { username: users.child.name, password: users.child.password }
		},
		users,
		libraries,
		items: {
			movies: {
				hdr4k: itemsById.movie4k || null,
				h264_1080p: itemsById.movie1080 || null
			},
			series: series
				? { id: series.Id, name: series.Name, type: series.Type, path: series.Path, seasons }
				: null,
			album: album
				? {
						id: album.Id,
						name: album.Name,
						type: album.Type,
						path: album.Path,
						tracks: [itemsById.track1, itemsById.track2, itemsById.track3].filter(Boolean)
					}
				: null,
			episodes: {
				s01e01: itemsById.episodeS01E01 || null,
				s01e02: itemsById.episodeS01E02 || null,
				s01e03: itemsById.episodeS01E03 || null,
				s02e01: itemsById.episodeS02E01 || null,
				s02e02: itemsById.episodeS02E02 || null,
				s02e03: itemsById.episodeS02E03 || null
			},
			book: itemsById.book || null,
			photo: itemsById.photo || null
		},
		artwork,
		states,
		scan: {
			status: scan.result.Status,
			startedAt: scan.result.StartTimeUtc,
			finishedAt: scan.result.EndTimeUtc,
			scanMs: scan.ms
		},
		timingsMs: { ...timings, total: elapsed() }
	};

	mkdirSync(dirname(OUT), { recursive: true });
	writeFileSync(OUT, `${JSON.stringify(idFile, null, 2)}\n`, 'utf8');

	log(`wrote ${OUT} (total ${elapsed()} ms)`);
	log(
		`items: ${Object.keys(itemsById).length}/${Object.keys(REQUIRED_ITEMS).length} expected; users: ${Object.keys(users).length}`
	);
	stage('done');
}

main().catch((error) => {
	console.error(`[provision] FAILED: ${error.message}`);
	process.exitCode = 1;
});

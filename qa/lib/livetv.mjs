// Live TV fixtures for the two QA harnesses (API contract and dual-run routes).
//
// A disposable Jellyfin accepts a local M3U playlist and a local XMLTV file:
// `M3uParser.GetListingsStream` opens any `Url` that does not start with
// `http`, and `XmlTvListingsProvider` opens `Info.Path` with `AsyncFile.OpenRead`
// when it is not remote. The harness therefore never needs a real video stream:
// the M3U only has to describe the channels, and the XMLTV only has to describe
// the guide.
//
// The files are written into a host directory that is bind-mounted read-only at
// `/livetv` in the Jellyfin container (see `qa/docker-compose.qa.yml`). A bind
// mount beats `docker cp`: it works identically for local Docker and `--host
// user@machine`, and it needs no `docker` invocation from the Mac.
//
// The channel playlist is versioned (`qa/fixtures/livetv/channels.m3u`); the
// guide is rendered from the versioned programme catalogue
// (`qa/fixtures/livetv/programmes.json`) over a rolling 24-hour window. A
// committed XMLTV with fixed dates would be a dead guide the next day, and
// `GET /LiveTv/Programs` would go back to being empty.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURE_DIR = join(HERE, '../fixtures/livetv');

const LIVETV_CONTAINER_DIR = '/livetv';
const CHANNELS_PATH = `${LIVETV_CONTAINER_DIR}/channels.m3u`;
const GUIDE_PATH = `${LIVETV_CONTAINER_DIR}/guide.xml`;

const SLOT_MS = 60_000;

/** The versioned M3U playlist, verbatim. */
function renderChannelsM3u() {
	return readFileSync(join(FIXTURE_DIR, 'channels.m3u'), 'utf8');
}

/** The versioned guide catalogue. */
function readCatalogue() {
	return JSON.parse(readFileSync(join(FIXTURE_DIR, 'programmes.json'), 'utf8'));
}

function escapeXml(value) {
	return String(value)
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;');
}

/** `YYYYMMDDHHMMSS +0000`, the XMLTV timestamp format. */
function xmltvDate(date) {
	const pad = (value) => String(value).padStart(2, '0');
	return (
		`${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
		`${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())} +0000`
	);
}

/**
 * Renders the XMLTV guide over a rolling window: one slot already on air, then
 * `slotCount` slots into the future. Anchoring on a 30-minute boundary keeps
 * every run inside a real programme instead of a gap.
 */
function renderGuideXml({ now = new Date() } = {}) {
	const catalogue = readCatalogue();
	const slotMinutes = catalogue.slotMinutes ?? 30;
	const slotCount = catalogue.slotCount ?? 48;
	const anchor = new Date(
		Math.floor(now.getTime() / (slotMinutes * SLOT_MS)) * slotMinutes * SLOT_MS
	);
	const windowStart = new Date(anchor.getTime() - slotMinutes * SLOT_MS);
	const windowEnd = new Date(windowStart.getTime() + slotCount * slotMinutes * SLOT_MS);

	const lines = [
		'<?xml version="1.0" encoding="UTF-8"?>',
		'<tv generator-info-name="sveltefin-qa">'
	];

	for (const channel of catalogue.channels) {
		lines.push(`  <channel id="${escapeXml(channel.id)}">`);
		lines.push(`    <display-name>${escapeXml(channel.name)}</display-name>`);
		lines.push('  </channel>');
	}

	for (const channel of catalogue.channels) {
		const rotation = channel.rotation ?? [];
		if (rotation.length === 0) continue;
		for (let slot = 0; slot < slotCount; slot += 1) {
			const entry = rotation[slot % rotation.length];
			const start = new Date(windowStart.getTime() + slot * slotMinutes * SLOT_MS);
			const stop = new Date(start.getTime() + slotMinutes * SLOT_MS);
			lines.push(
				`  <programme start="${xmltvDate(start)}" stop="${xmltvDate(stop)}" channel="${escapeXml(channel.id)}">`
			);
			lines.push(`    <title lang="fr">${escapeXml(entry.title)}</title>`);
			if (entry.description) {
				lines.push(`    <desc lang="fr">${escapeXml(entry.description)}</desc>`);
			}
			if (channel.series) {
				// `episode-num` makes Jellyfin set `IsSeries` and a `SeriesId`
				// (MD5 of the title), which is what `POST /LiveTv/SeriesTimers`
				// needs to resolve. Without it the server answers
				// « SeriesId for program not found ».
				lines.push(`    <episode-num system="xmltv_ns">0.${slot}.0/1</episode-num>`);
				lines.push(`    <sub-title lang="fr">Épisode ${slot + 1}</sub-title>`);
			}
			lines.push('  </programme>');
		}
	}

	lines.push('</tv>');
	lines.push('');
	return {
		content: lines.join('\n'),
		windowStart,
		windowEnd,
		channelCount: catalogue.channels.length
	};
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const q = (value) => `'${String(value).replaceAll("'", `'\\''`)}'`;

/**
 * Minimal HTTP client. `fetch` is global on Node >= 18 and on Bun.
 */
async function request(baseUrl, path, { method = 'GET', token, body, query } = {}) {
	const url = new URL(`${baseUrl}${path}`);
	for (const [key, value] of Object.entries(query ?? {})) {
		if (value === undefined || value === null) continue;
		url.searchParams.set(key, String(value));
	}
	const headers = { Accept: 'application/json' };
	if (token) {
		const client = `MediaBrowser Client="sveltefin-qa", Device="livetv", DeviceId="sveltefin-qa-livetv", Version="1.0.0"`;
		headers.Authorization = `${client}, Token="${token}"`;
		headers['X-Emby-Token'] = token;
	}
	if (body !== undefined) headers['Content-Type'] = 'application/json';

	const response = await fetch(url, {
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
	return { status: response.status, ok: response.ok, data };
}

async function login(baseUrl, credentials) {
	// Jellyfin rotates the token when the same DeviceId logs in again; a unique
	// id keeps the admin token used by the contract and by the routes harness
	// valid at the same time.
	const deviceId = `sveltefin-qa-livetv-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
	const response = await fetch(`${baseUrl}/Users/AuthenticateByName`, {
		method: 'POST',
		headers: {
			Accept: 'application/json',
			'Content-Type': 'application/json',
			Authorization: `MediaBrowser Client="sveltefin-qa", Device="livetv", DeviceId="${deviceId}", Version="1.0.0"`
		},
		body: JSON.stringify({ Username: credentials.username, Pw: credentials.password })
	});
	const payload = await response.json().catch(() => null);
	if (!response.ok || !payload?.AccessToken) {
		throw new Error(
			`Live TV : connexion administrateur impossible (HTTP ${response.status})` +
				(payload?.Message ? ` — ${payload.Message}` : '')
		);
	}
	return { token: payload.AccessToken, userId: payload.User?.Id };
}

async function liveTvInfo(baseUrl, token) {
	// `/LiveTv/Info` n'expose que les services et les utilisateurs autorisés :
	// la configuration des tuners et des fournisseurs de guide vit dans
	// `/System/Configuration/livetv` (LiveTvOptions).
	const info = await request(baseUrl, '/System/Configuration/livetv', { token });
	if (!info.ok) {
		throw new Error(`Live TV : GET /System/Configuration/livetv -> HTTP ${info.status}`);
	}
	return info.data ?? {};
}

/**
 * Provisions a tuner + a guide on an already-provisioned server, then waits
 * for the real guide refresh (bounded, state-driven: no arbitrary sleep).
 *
 * @param {object} options
 * @param {import('../parity/lib/host.mjs').Host} options.host
 * @param {string} options.hostDir directory on the Docker host, bind-mounted at /livetv
 * @param {string} options.baseUrl server reachable from this process
 * @param {{username: string, password: string}} options.credentials admin account
 * @param {(message: string) => void} [options.log]
 * @param {number} [options.timeoutMs]
 */
export async function provisionLiveTv({
	host,
	hostDir,
	baseUrl,
	credentials,
	log = () => {},
	timeoutMs = 180_000
}) {
	const guide = renderGuideXml();
	host.run(`mkdir -p ${q(hostDir)}`);
	host.writeFile(`${hostDir}/channels.m3u`, renderChannelsM3u());
	host.writeFile(`${hostDir}/guide.xml`, guide.content);
	log(`fixtures Live TV déposées dans ${hostDir} (montées sur ${LIVETV_CONTAINER_DIR})`);

	const { token, userId } = await login(baseUrl, credentials);
	if (!userId) throw new Error('Live TV : identifiant administrateur absent de la réponse');

	const before = await liveTvInfo(baseUrl, token);
	let tuner = (before.TunerHosts ?? []).find((entry) => entry.Url === CHANNELS_PATH);
	if (!tuner) {
		const created = await request(baseUrl, '/LiveTv/TunerHosts', {
			method: 'POST',
			token,
			body: {
				Type: 'm3u',
				Url: CHANNELS_PATH,
				FriendlyName: 'Sveltefin QA (M3U)',
				TunerCount: 1,
				AllowHWTranscoding: false
			}
		});
		if (!created.ok) {
			throw new Error(
				`Live TV : POST /LiveTv/TunerHosts -> HTTP ${created.status}` +
					(created.data?.Message ? ` — ${created.data.Message}` : '')
			);
		}
		tuner = created.data;
	}

	const afterTuner = await liveTvInfo(baseUrl, token);
	let listing = (afterTuner.ListingProviders ?? []).find((entry) => entry.Path === GUIDE_PATH);
	if (!listing) {
		const created = await request(baseUrl, '/LiveTv/ListingProviders', {
			method: 'POST',
			token,
			body: {
				Type: 'xmltv',
				Path: GUIDE_PATH,
				EnableAllTuners: true,
				PreferredLanguage: 'fr'
			}
		});
		if (!created.ok) {
			throw new Error(
				`Live TV : POST /LiveTv/ListingProviders -> HTTP ${created.status}` +
					(created.data?.Message ? ` — ${created.data.Message}` : '')
			);
		}
		listing = created.data;
	}

	const started = Date.now();
	const deadline = started + timeoutMs;
	let lastTrigger = 0;
	let last = { taskState: 'inconnu', channelCount: 0, programCount: 0 };

	while (Date.now() < deadline) {
		const tasks = await request(baseUrl, '/ScheduledTasks', { token });
		const task =
			tasks.ok && Array.isArray(tasks.data)
				? tasks.data.find((entry) => entry.Key === 'RefreshGuide')
				: null;
		const taskState = task?.State ?? 'Absent';

		const channels = await request(baseUrl, '/LiveTv/Channels', { token, query: { userId } });
		const programs = await request(baseUrl, '/LiveTv/Programs', {
			token,
			query: { userId, minEndDate: new Date().toISOString() }
		});
		const channelCount = channels.ok ? (channels.data?.Items?.length ?? 0) : 0;
		const programCount = programs.ok ? (programs.data?.Items?.length ?? 0) : 0;
		last = { taskState, channelCount, programCount };

		if (channelCount >= guide.channelCount && programCount > 0 && taskState === 'Idle') {
			const elapsedMs = Date.now() - started;
			log(`Live TV prête en ${elapsedMs} ms : ${channelCount} chaînes, ${programCount} programmes`);
			const channelItems = channels.data.Items;
			const programItems = programs.data.Items;
			const seriesProgram = programItems.find((entry) => entry.IsSeries === true);
			return {
				tunerHostId: tuner?.Id ?? null,
				listingProviderId: listing?.Id ?? null,
				tunerHostType: tuner?.Type ?? 'm3u',
				listingProviderType: listing?.Type ?? 'xmltv',
				channelCount,
				programCount,
				channelIds: channelItems.map((entry) => entry.Id),
				programIds: programItems.map((entry) => entry.Id),
				seriesProgramId: seriesProgram?.Id ?? null,
				windowStartUtc: guide.windowStart.toISOString(),
				windowEndUtc: guide.windowEnd.toISOString(),
				refreshMs: elapsedMs
			};
		}

		if (taskState === 'Idle' && Date.now() - lastTrigger > 2_000) {
			// Adding a tuner/listing already queues this task; starting it again
			// while it runs answers 4xx, which is safe to ignore.
			await request(baseUrl, '/ScheduledTasks/Running/RefreshGuide', { method: 'POST', token });
			lastTrigger = Date.now();
		}
		await sleep(500);
	}

	throw new Error(
		`Live TV : la découverte n'a pas abouti après ${timeoutMs} ms ` +
			`(dernier état mesuré : ${JSON.stringify(last)}) — voir les logs du conteneur jellyfin`
	);
}

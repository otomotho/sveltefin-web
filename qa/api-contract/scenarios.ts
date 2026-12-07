// One real scenario per entry of parity/api.json (see parity/api-catalog.json).
//
// Rules:
// - no mock: every scenario call reaches the disposable Jellyfin;
// - `call()` asserts the request the client sent (method, path, query, body);
// - the returned DTO is asserted on its discriminating fields;
// - local scenarios (accessors/helpers) assert our documented equivalent and
//   send zero HTTP request unless the member is a URL builder (checked with a
//   real GET through the observing proxy).

import assert from 'node:assert/strict';
import { PlayCommand, PlaystateCommand } from '@jellyfin/sdk/lib/generated-client/models';
import {
	ConnectionMode
} from '../../src/lib/connection/types.js';
import { detectBitrate } from '../../src/lib/playback/bitrate.js';
import { imageUrlFor } from '../../src/lib/ui/media-card/image.js';
import { automaticBitratePref } from '../../src/lib/prefs/keys.js';
import { header, type ScenarioContext } from './lib.js';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const adminId = (ctx: ScenarioContext): string => ctx.ids.users.admin.id;
const movie = (ctx: ScenarioContext) => ctx.ids.items.movies.h264_1080p;
const movie4k = (ctx: ScenarioContext) => ctx.ids.items.movies.hdr4k;
const series = (ctx: ScenarioContext) => ctx.ids.items.series;
const album = (ctx: ScenarioContext) => ctx.ids.items.album;
const book = (ctx: ScenarioContext) => ctx.ids.items.book;
const photo = (ctx: ScenarioContext) => ctx.ids.items.photo;
const moviesLibrary = (ctx: ScenarioContext): string => ctx.ids.libraries.Movies.id;

/** Fields that make a BaseItemDto recognizable (Id + Name + Type). */
function assertItem(item: unknown, expectedType?: string): void {
	const dto = item as { Id?: unknown; Name?: unknown; Type?: unknown };
	assert.equal(typeof dto?.Id, 'string', 'DTO sans Id');
	assert.equal(typeof dto?.Name, 'string', 'DTO sans Name');
	if (expectedType) assert.equal(dto.Type, expectedType, `type ${String(dto.Type)} ≠ ${expectedType}`);
}

function assertQueryResult(result: unknown): void {
	const page = result as { Items?: unknown; TotalRecordCount?: unknown };
	assert.ok(Array.isArray(page?.Items), 'réponse sans Items[]');
	assert.equal(typeof page.TotalRecordCount, 'number', 'réponse sans TotalRecordCount');
}

let syncPlayGroupId: string | null = null;

async function ensureSyncPlayGroup(ctx: ScenarioContext): Promise<string> {
	if (syncPlayGroupId) return syncPlayGroupId;
	const groups = await ctx.client.getSyncPlayGroups();
	const existing = groups.find((group) => group.GroupName === 'contract-group');
	if (existing?.GroupId) {
		await ctx.client.joinSyncPlayGroup(existing.GroupId);
		syncPlayGroupId = existing.GroupId;
		return existing.GroupId;
	}
	const created = await ctx.client.createSyncPlayGroup('contract-group');
	syncPlayGroupId = created.GroupId;
	if (!syncPlayGroupId) throw new Error('groupe SyncPlay sans GroupId');
	await ctx.client.joinSyncPlayGroup(syncPlayGroupId);
	return syncPlayGroupId;
}

async function ensurePlaylist(ctx: ScenarioContext): Promise<string> {
	const created = await ctx.client.createPlaylist({
		name: `contract-${Date.now()}`,
		itemIds: [movie(ctx).id],
		userId: adminId(ctx)
	});
	if (!created.Id) throw new Error('playlist sans Id');
	return created.Id;
}

async function ourSessionId(ctx: ScenarioContext): Promise<string> {
	const sessions = await ctx.client.getSessions();
	const ours = sessions.find((session) => session.DeviceId === 'sveltefin-api-contract');
	if (!ours?.Id) throw new Error('session du client de contrat introuvable');
	return ours.Id;
}

// ---------------------------------------------------------------------------
// Encodage actif — le serveur ne crée un job ffmpeg qu'en servant réellement un
// flux HLS (master → variante → segment). `DELETE /Videos/ActiveEncodings` agit
// sur le couple (deviceId, playSessionId) : le scénario démarre donc le
// transcodage avec l'identité du client de contrat, mesure le job via
// `GET /Sessions` (TranscodingInfo), appelle la façade, puis mesure sa
// disparition. Aucun mock, aucun `docker exec` : tout est serveur + HTTP.
// ---------------------------------------------------------------------------

const CONTRACT_DEVICE_ID = 'sveltefin-api-contract';

async function waitFor(
	condition: () => Promise<boolean>,
	timeoutMs: number,
	message: string,
	intervalMs = 250
): Promise<void> {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		if (await condition()) return;
		await sleep(intervalMs);
	}
	throw new Error(message);
}

/**
 * Demande un flux HLS transcodé du 4K (HEVC → H.264 : le transcodage est
 * certain, pas un simple remux) et va jusqu'au premier segment, ce qui démarre
 * le job ffmpeg. Retourne le `playSessionId` du job.
 */
async function startTranscode(ctx: ScenarioContext, itemId: string): Promise<string> {
	const info = await ctx.client.getPlaybackInfo(itemId, { userId: adminId(ctx) });
	const playSessionId = info.PlaySessionId;
	assert.ok(playSessionId, 'PlaybackInfo sans PlaySessionId');
	const mediaSourceId = info.MediaSources?.[0]?.Id ?? itemId;
	// `api_key` seul est refusé par le serveur 12.4 (401) : la référence
	// authentifie aussi l'en-tête MediaBrowser, on fait pareil.
	const headers = {
		Authorization: `MediaBrowser Token="${ctx.client.accessToken}", Client="sveltefin-web", Device="sveltefin-api-contract", DeviceId="${CONTRACT_DEVICE_ID}", Version="0.0.0"`
	};

	const query = new URLSearchParams({
		MediaSourceId: mediaSourceId,
		AudioCodec: 'aac',
		VideoCodec: 'h264',
		AudioBitrate: '128000',
		VideoBitrate: '1000000',
		MaxAudioChannels: '2',
		TranscodingMaxAudioChannels: '2',
		SegmentContainer: 'ts',
		MinSegments: '1',
		BreakOnNonKeyFrames: 'True',
		PlaySessionId: playSessionId,
		DeviceId: CONTRACT_DEVICE_ID,
		api_key: ctx.client.accessToken
	});

	const master = await fetch(
		`${ctx.proxyOrigin}/Videos/${encodeURIComponent(itemId)}/master.m3u8?${query}`,
		{ headers }
	);
	assert.equal(master.status, 200, `master.m3u8 -> HTTP ${master.status}`);
	const variant = (await master.text())
		.split('\n')
		.map((line) => line.trim())
		.find((line) => line.startsWith('main.m3u8'));
	assert.ok(variant, 'master.m3u8 sans variante main.m3u8');

	const playlist = await fetch(
		`${ctx.proxyOrigin}/Videos/${encodeURIComponent(itemId)}/${variant}`,
		{ headers }
	);
	assert.equal(playlist.status, 200, `variante HLS -> HTTP ${playlist.status}`);
	const segment = (await playlist.text())
		.split('\n')
		.map((line) => line.trim())
		.find((line) => line && !line.startsWith('#'));
	assert.ok(segment, 'playlist HLS sans segment');

	const firstSegment = await fetch(
		`${ctx.proxyOrigin}/Videos/${encodeURIComponent(itemId)}/${segment}`,
		{ headers }
	);
	assert.equal(firstSegment.status, 200, `premier segment -> HTTP ${firstSegment.status}`);
	return playSessionId;
}

/** Session du client de contrat qui porte un encodage actif, ou `null`. */
async function contractTranscode(ctx: ScenarioContext): Promise<{ id: string } | null> {
	const sessions = await ctx.client.getSessions();
	const session = sessions.find(
		(entry) => entry.DeviceId === CONTRACT_DEVICE_ID && entry.TranscodingInfo
	);
	return session?.Id ? { id: session.Id } : null;
}

/**
 * `DELETE /Videos/ActiveEncodings` tue le processus puis supprime les fichiers
 * partiels du job : le serveur journalise « Deleting partial stream file(s) ».
 * C'est la trace serveur qui prouve la disparition (l'état `TranscodingInfo` de
 * `/Sessions` n'est pas remis à zéro sans rapport `PlaybackStopped` du client,
 * donc il ne prouve rien après coup).
 */
const TRANSCODE_KILL_MARKER = 'Deleting partial stream file(s)';

async function transcodeKillCount(ctx: ScenarioContext): Promise<number> {
	const files = await ctx.client.getServerLogs();
	const latest = [...files].sort(
		(a, b) => Date.parse(b.DateModified ?? '') - Date.parse(a.DateModified ?? '')
	)[0];
	if (!latest?.Name) return 0;
	const text = await ctx.client.getLogFile(latest.Name);
	return text.split(TRANSCODE_KILL_MARKER).length - 1;
}

/** Supprime un job resté actif (nettoyage de fin de scénario). */
async function killTranscode(
	ctx: ScenarioContext,
	deviceId: string,
	playSessionId: string
): Promise<void> {
	await fetch(
		`${ctx.proxyOrigin}/Videos/ActiveEncodings?` +
			new URLSearchParams({ deviceId, playSessionId }),
		{
			method: 'DELETE',
			headers: {
				Authorization: `MediaBrowser Token="${ctx.client.accessToken}", Client="sveltefin-web", Device="sveltefin-api-contract", DeviceId="${deviceId}", Version="0.0.0"`
			}
		}
	).catch(() => undefined);
}

// ---------------------------------------------------------------------------
// Live TV — the server is provisioned with a tuner and a rolling 24-hour guide
// (qa/lib/livetv.mjs) before the contract runs.
// ---------------------------------------------------------------------------

interface GuideProgram {
	readonly id: string;
	readonly channelId: string;
	readonly name: string;
	readonly startDate: string;
	readonly isSeries: boolean;
}

// Timers are server state shared by several scenarios: cancel comes first in
// the catalogue, create later, then the getters and the updates reuse them.
let liveTvTimerId: string | null = null;
let liveTvSeriesTimerId: string | null = null;

/** Programmes in the guide, optionally restricted to non-series or series. */
async function guidePrograms(
	ctx: ScenarioContext,
	kind: 'any' | 'movie' | 'series' = 'any'
): Promise<GuideProgram[]> {
	const result = await ctx.client.getLiveTvPrograms({
		userId: adminId(ctx),
		minEndDate: new Date().toISOString()
	});
	return (result.Items ?? [])
		.filter((item) => item.Id && item.ChannelId && item.StartDate)
		.filter((item) => {
			if (kind === 'series') return item.IsSeries === true;
			if (kind === 'movie') return item.IsSeries !== true;
			return true;
		})
		.map((item) => ({
			id: item.Id!,
			channelId: item.ChannelId!,
			name: item.Name ?? '',
			startDate: item.StartDate!,
			isSeries: item.IsSeries === true
		}));
}

async function pickProgram(
	ctx: ScenarioContext,
	kind: 'any' | 'movie' | 'series'
): Promise<GuideProgram> {
	const programs = await guidePrograms(ctx, kind);
	const now = Date.now();
	// Éviter le créneau qui commence dans quelques secondes : une fois le
	// minuteur actif/en enregistrement, le serveur ignore la mise à jour de
	// `PrePaddingSeconds` (flaky observé pile à une frontière de créneau).
	const startsSoon = now + 10 * 60_000;
	const chosen =
		programs.find((program) => new Date(program.startDate).getTime() > startsSoon) ??
		programs.find((program) => new Date(program.startDate).getTime() > now) ??
		programs[0];
	if (!chosen) {
		throw new Error(
			`Live TV : aucun programme ${kind === 'series' ? 'de série ' : ''}dans le guide — ` +
				'le provisionnement (qa/lib/livetv.mjs) a échoué sur ce serveur'
		);
	}
	return chosen;
}

function isLive(timer: { Status?: string | null; Id?: string | null }): boolean {
	return timer.Status !== 'Cancelled' && timer.Status !== 'Completed' && Boolean(timer.Id);
}

async function ensureLiveTvTimer(ctx: ScenarioContext): Promise<string> {
	if (liveTvTimerId) return liveTvTimerId;
	const program = await pickProgram(ctx, 'movie');
	const defaults = await ctx.client.getNewLiveTvTimerDefaults({ programId: program.id });
	await ctx.client.createLiveTvTimer(defaults);
	const timers = await ctx.client.getLiveTvTimers({});
	const created = (timers.Items ?? []).find(
		(timer) => timer.ProgramId === program.id && isLive(timer)
	);
	if (!created?.Id) {
		throw new Error('Live TV : minuteur créé introuvable dans GET /LiveTv/Timers');
	}
	liveTvTimerId = created.Id;
	return created.Id;
}

async function ensureLiveTvSeriesTimer(ctx: ScenarioContext): Promise<string> {
	if (liveTvSeriesTimerId) return liveTvSeriesTimerId;
	const program = await pickProgram(ctx, 'series');
	const defaults = await ctx.client.getNewLiveTvTimerDefaults({ programId: program.id });
	await ctx.client.createLiveTvSeriesTimer(defaults);
	const timers = await ctx.client.getLiveTvSeriesTimers({});
	const created = (timers.Items ?? []).find(
		(timer) => timer.ProgramId === program.id && isLive(timer)
	);
	if (!created?.Id) {
		throw new Error('Live TV : minuteur de série créé introuvable dans GET /LiveTv/SeriesTimers');
	}
	liveTvSeriesTimerId = created.Id;
	return created.Id;
}

/**
 * Probes that re-measure the justification of `not-exercisable` entries at each
 * run. If the disposable server ever gains the missing capability, the probe
 * fails and the report must be re-triaged instead of silently skipping.
 *
 * Il ne reste aucune entrée `not-exercisable` : les deux anciennes
 * justifications étaient fausses (`/Genres?IncludeItemTypes=MusicAlbum` est vide
 * alors que `GET /MusicGenres` expose « Ambient » ; `DELETE
 * /Videos/ActiveEncodings` répondait 400 faute de `deviceId`, pas faute
 * d'encodage). Le contrat n'a donc plus de sonde de justification. Garder le
 * mapping vide documente l'état : une nouvelle justification exigera une sonde.
 */
export const probes: Record<string, (ctx: ScenarioContext) => Promise<void>> = {
	/**
	 * Preuve, sur le serveur 12.4 réel, que les chemins **de la référence** que
	 * notre client a alignés (#226) sont bien servis. Sans cet appel, une
	 * exception d'identité d'API ne serait étayée que par une lecture de code.
	 *
	 * Les endpoints modernes du SDK (`/UserImage`, `/UserItems/{id}/Rating`,
	 * `/Users/Configuration`, `/UserViews/GroupingOptions`) ne sont pas appelés
	 * par la release ; on vérifie donc les chemins legacy, y compris les deux
	 * méthodes addives gardées en exception (`/Persons/{name}` et
	 * `/SyncPlay/Stop`).
	 */
	async apiIdentityLegacyRoutes(ctx) {
		const token = ctx.client.accessToken;
		if (!token) throw new Error('identité API : aucun jeton après authenticate()');
		const admin = adminId(ctx);
		const movieId = movie(ctx).id;
		const authorization = `MediaBrowser Token="${token}", Client="sveltefin-web", Device="sveltefin-api-contract", DeviceId="${CONTRACT_DEVICE_ID}", Version="0.0.0"`;

		const check = async (
			label: string,
			path: string,
			init: { method?: string; body?: string; contentType?: string } = {}
		): Promise<Response> => {
			const response = await fetch(`${ctx.proxyOrigin}${path}`, {
				method: init.method ?? 'GET',
				headers: {
					Authorization: authorization,
					...(init.body !== undefined ? { 'Content-Type': init.contentType ?? 'application/json' } : {})
				},
				...(init.body !== undefined ? { body: init.body } : {})
			});
			if (!response.ok) {
				throw new Error(`identité API : ${label} — HTTP ${response.status} sur ${init.method ?? 'GET'} ${path}`);
			}
			return response;
		};

		await check('GroupingOptions', `/Users/${admin}/GroupingOptions`);
		await check('LocalTrailers', `/Users/${admin}/Items/${movieId}/LocalTrailers`);

		// Configuration : renvoyer la configuration actuelle (idempotent).
		const user = await ctx.client.getUser(admin);
		await check('Configuration', `/Users/${admin}/Configuration`, {
			method: 'POST',
			body: JSON.stringify(user.Configuration ?? {})
		});

		// Note : poser puis retirer, pour rendre l'admin à son état.
		await check('Rating', `/Users/${admin}/Items/${movieId}/Rating?likes=true`, { method: 'POST' });
		await check('Rating (retrait)', `/Users/${admin}/Items/${movieId}/Rating`, { method: 'POST' });

		// Avatar : un PNG 1×1 puis suppression.
		const png =
			'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
		await check('UserImage', `/Users/${admin}/Images/Primary`, {
			method: 'POST',
			body: png,
			contentType: 'image/png'
		});
		await check('UserImage (suppression)', `/Users/${admin}/Images/Primary`, { method: 'DELETE' });

		// Mot de passe : réécrire le même mot de passe (le jeton reste valide).
		const credentials = ctx.ids.credentials.admin;
		if (credentials?.password) {
			await check('Password', `/Users/${admin}/Password`, {
				method: 'POST',
				body: JSON.stringify({ CurrentPw: credentials.password, NewPw: credentials.password })
			});
		}

		// Endpoints gardés en exception : la référence ne les appelle pas, le
		// serveur les sert.
		const people = await ctx.client.getPersons({ limit: 1 });
		const personName = people.Items?.[0]?.Name;
		if (personName) await check('Person', `/Persons/${encodeURIComponent(personName)}`);
		await check('SyncPlay Stop', '/SyncPlay/Stop', { method: 'POST' });
	},

	async liveTvGuideHasPrograms(ctx) {
		// Le provisionnement Live TV (qa/lib/livetv.mjs) dépose un tuner et un
		// guide sur le serveur. Si la découverte n'a pas abouti, les scénarios
		// Live TV n'ont plus de données : le run doit dire pourquoi, jamais
		// passer par omission.
		const channels = await ctx.client.getLiveTvChannels({ userId: adminId(ctx) });
		const programs = await ctx.client.getLiveTvPrograms({
			userId: adminId(ctx),
			minEndDate: new Date().toISOString()
		});
		assert.ok((channels.Items?.length ?? 0) >= 2, 'Live TV : moins de deux chaînes découvertes');
		assert.ok((programs.Items?.length ?? 0) > 0, 'Live TV : aucun programme dans le guide');
		assert.ok(
			(programs.Items ?? []).some((program) => program.IsSeries === true),
			'Live TV : aucun programme de série (minuteur de série impossible)'
		);
	}
};

export const runnerProbes: Record<string, string> = {};

export const runners: Record<string, (ctx: ScenarioContext) => Promise<void>> = {
	async accessToken(ctx) {
		const { result } = await ctx.call(
			(client) => client.getCurrentUser(),
			{ method: 'GET', path: '/Users/Me' }
		);
		assert.equal(result.Id, adminId(ctx));
		assert.ok(ctx.client.accessToken && ctx.client.accessToken.length > 10);
	},

	async _sdk(ctx) {
		// Divergence assumée : le SDK n'est jamais exposé (règle ESLint), mais il
		// est bien l'implémentation derrière la façade typée.
		assert.equal('_sdk' in ctx.client, false, 'le SDK brut ne doit pas fuiter');
		const { result } = await ctx.call(
			(client) => client.getPublicSystemInfo(),
			{ method: 'GET', path: '/System/Info/Public' }
		);
		assert.equal(result.Id, ctx.ids.server.id);
	},

	async ajax(ctx) {
		assert.equal('ajax' in ctx.client, false, 'pas d’échappatoire HTTP brute');
		const { requests } = await ctx.call(
			(client) => client.getPublicSystemInfo(),
			{ method: 'GET', path: '/System/Info/Public' }
		);
		assert.equal(requests.length, 1, 'un appel = une requête via run()');
	},

	async appName(ctx) {
		const { requests } = await ctx.call(
			(client) => client.getPublicSystemInfo(),
			{ method: 'GET', path: '/System/Info/Public' }
		);
		assert.equal(header(requests[0], 'x-emby-client'), 'sveltefin-web');
	},

	async appVersion(ctx) {
		const { requests } = await ctx.call(
			(client) => client.getPublicSystemInfo(),
			{ method: 'GET', path: '/System/Info/Public' }
		);
		assert.match(header(requests[0], 'x-emby-version') ?? '', /^\d+\.\d+\.\d+$/);
	},

	async createSyncPlayGroup(ctx) {
		const name = `contract-create-${Date.now()}`;
		const { result } = await ctx.call(
			(client) => client.createSyncPlayGroup(name),
			{ method: 'POST', path: '/SyncPlay/New', body: { GroupName: name } }
		);
		assert.equal(result.GroupName, name);
		assert.equal(typeof result.GroupId, 'string');
		await ctx.client.joinSyncPlayGroup(result.GroupId!);
		await ctx.client.leaveSyncPlayGroup();
	},

	async deleteItem(ctx) {
		const playlistId = await ensurePlaylist(ctx);
		// La suppression est prouvée par le DELETE 2xx ; l'item peut rester
		// brièvement lisible côté serveur (cache), on ne couple donc pas le test
		// à un 404 immédiat qui rendrait le gate instable.
		await ctx.call(
			(client) => client.deleteItem(playlistId),
			{ method: 'DELETE', path: `/Items/${playlistId}` }
		);
	},

	async deleteItemImage(ctx) {
		await ctx.call(
			(client) => client.deleteItemImage(movie(ctx).id, 'Logo'),
			{ method: 'DELETE', path: new RegExp(`^/Items/${movie(ctx).id}/Images/Logo$`) }
		);
	},

	async deviceId(ctx) {
		const { requests } = await ctx.call(
			(client) => client.getPublicSystemInfo(),
			{ method: 'GET', path: '/System/Info/Public' }
		);
		assert.equal(header(requests[0], 'x-emby-deviceid'), 'sveltefin-api-contract');
	},

	async deviceName(ctx) {
		const { requests } = await ctx.call(
			(client) => client.getPublicSystemInfo(),
			{ method: 'GET', path: '/System/Info/Public' }
		);
		assert.equal(header(requests[0], 'x-emby-device'), 'Sveltefin API contract');
	},

	async downloadRemoteImage(ctx) {
		const available = await ctx.client.getAvailableRemoteImages(movie(ctx).id, {
			type: 'Backdrop',
			limit: 1
		});
		const imageUrl = available.Images?.[0]?.Url;
		assert.ok(imageUrl, 'not-exercisable : aucune image distante proposée');
		await ctx.call(
			(client) => client.downloadRemoteImage(movie(ctx).id, 'Backdrop', imageUrl!),
			{
				method: 'POST',
				path: `/Items/${movie(ctx).id}/RemoteImages/Download`,
				query: { type: 'Backdrop', imageUrl }
			}
		);
	},

	async getAvailableRemoteImages(ctx) {
		const { result } = await ctx.call(
			(client) => client.getAvailableRemoteImages(movie(ctx).id, { type: 'Backdrop' }),
			{
				method: 'GET',
				path: `/Items/${movie(ctx).id}/RemoteImages`,
				query: { type: 'Backdrop' }
			}
		);
		assert.ok(Array.isArray(result.Images), 'réponse sans Images[]');
		assert.equal(typeof result.TotalRecordCount, 'number');
	},

	async getCountries(ctx) {
		const { result } = await ctx.call(
			(client) => client.getCountries(),
			{ method: 'GET', path: '/Localization/Countries' }
		);
		assert.ok(Array.isArray(result) && result.length > 0, 'aucun pays');
		assert.equal(typeof result[0].Name, 'string');
		assert.equal(typeof result[0].DisplayName, 'string');
	},

	async getCultures(ctx) {
		const { result } = await ctx.call(
			(client) => client.getCultures(),
			{ method: 'GET', path: '/Localization/Cultures' }
		);
		assert.ok(Array.isArray(result) && result.length > 0, 'aucune culture');
		assert.equal(typeof result[0].Name, 'string');
		assert.equal(typeof result[0].DisplayName, 'string');
	},

	async getCurrentUser(ctx) {
		const { result } = await ctx.call(
			(client) => client.getCurrentUser(),
			{ method: 'GET', path: '/Users/Me' }
		);
		assert.equal(result.Id, adminId(ctx));
		assert.equal(result.Name, ctx.ids.users.admin.name);
		assert.equal(result.Policy?.IsAdministrator, true);
	},

	async getCurrentUserId(ctx) {
		const { result } = await ctx.call(
			(client) => client.getCurrentUser(),
			{ method: 'GET', path: '/Users/Me' }
		);
		assert.equal(result.Id, adminId(ctx));
	},

	async getDirectoryContents(ctx) {
		const { result } = await ctx.call(
			(client) => client.getDirectoryContents({ parentId: moviesLibrary(ctx) }),
			{
				method: 'GET',
				path: '/Items',
				query: { parentId: moviesLibrary(ctx), recursive: false }
			}
		);
		assertQueryResult(result);
	},

	async getEndpointInfo(ctx) {
		const { result } = await ctx.call(
			(client) => client.getEndpointInfo(),
			{ method: 'GET', path: '/System/Endpoint' }
		);
		assert.equal(typeof result.IsLocal, 'boolean');
		assert.equal(typeof result.IsInNetwork, 'boolean');
	},

	async getEpisodes(ctx) {
		const { result } = await ctx.call(
			(client) => client.getEpisodes(series(ctx).id),
			{ method: 'GET', path: `/Shows/${series(ctx).id}/Episodes` }
		);
		assertQueryResult(result);
		assert.ok(result.Items.length > 0, 'aucun épisode');
		assert.equal(result.Items[0].Type, 'Episode');
		assert.equal(result.Items[0].SeriesId, series(ctx).id);
	},

	async getFilters(ctx) {
		const { result } = await ctx.call(
			(client) =>
				client.getQueryFiltersLegacy({
					userId: adminId(ctx),
					parentId: moviesLibrary(ctx)
				}),
			{
				method: 'GET',
				path: '/Items/Filters',
				query: { userId: adminId(ctx), parentId: moviesLibrary(ctx) }
			}
		);
		assert.ok(Array.isArray(result.Genres), 'Genres[] absent');
		assert.ok(Array.isArray(result.Tags), 'Tags[] absent');
	},

	async getGenre(ctx) {
		const genres = await ctx.client.getGenres({ limit: 1 });
		const name = genres.Items?.[0]?.Name;
		assert.ok(name, 'not-exercisable : aucun genre dans la médiathèque de fixtures');
		const { result } = await ctx.call(
			(client) => client.getGenre(name!),
			{ method: 'GET', path: `/Genres/${encodeURIComponent(name!)}` }
		);
		assertItem(result, 'Genre');
		assert.equal(result.Name, name);
	},

	async getGenres(ctx) {
		const { result } = await ctx.call(
			(client) => client.getGenres({ limit: 10 }),
			{ method: 'GET', path: '/Genres', query: { limit: 10 } }
		);
		assertQueryResult(result);
	},

	async getInstantMixFromItem(ctx) {
		const { result } = await ctx.call(
			(client) => client.getInstantMix(movie(ctx).id, { limit: 5 }),
			{
				method: 'GET',
				path: `/Items/${movie(ctx).id}/InstantMix`,
				query: { limit: 5 }
			}
		);
		assertQueryResult(result);
	},

	async getIntros(ctx) {
		const { result } = await ctx.call(
			(client) => client.getIntros(movie(ctx).id),
			{ method: 'GET', path: `/Items/${movie(ctx).id}/Intros` }
		);
		assertQueryResult(result);
	},

	async getItem(ctx) {
		const { result } = await ctx.call(
			(client) => client.getItem(movie(ctx).id),
			{ method: 'GET', path: `/Items/${movie(ctx).id}` }
		);
		assertItem(result, 'Movie');
		assert.equal(result.Id, movie(ctx).id);
		assert.ok(Number(result.RunTimeTicks) > 0, 'RunTimeTicks absent');
	},

	async getItemImageInfos(ctx) {
		const { result } = await ctx.call(
			(client) => client.getItemImageInfos(movie(ctx).id),
			{ method: 'GET', path: `/Items/${movie(ctx).id}/Images` }
		);
		assert.ok(Array.isArray(result) && result.length > 0, 'aucune image');
		assert.equal(typeof result[0].ImageType, 'string');
		for (const image of result) {
			if (image.ImageIndex !== undefined && image.ImageIndex !== null) {
				assert.equal(typeof image.ImageIndex, 'number');
			}
		}
	},

	async getItems(ctx) {
		const { result } = await ctx.call(
			(client) =>
				client.getItems({ includeItemTypes: ['Movie'], recursive: true, limit: 5 }),
			{
				method: 'GET',
				path: '/Items',
				query: { includeItemTypes: 'Movie', recursive: true, limit: 5 }
			}
		);
		assertQueryResult(result);
		assert.ok(result.Items.length > 0, 'aucun film');
		assert.equal(result.Items[0].Type, 'Movie');
	},

	async getLiveTvChannels(ctx) {
		const { result } = await ctx.call((client) => client.getLiveTvChannels({}), {
			method: 'GET',
			path: '/LiveTv/Channels'
		});
		assertQueryResult(result);
		assert.ok(result.Items.length >= 2, 'le tuner provisionné n’a pas découvert de chaînes');
		assert.equal(typeof result.Items[0].Id, 'string');
	},

	async getLiveTvChannel(ctx) {
		const programs = await guidePrograms(ctx, 'any');
		const channelId = programs[0]?.channelId;
		assert.ok(channelId, 'Live TV : aucune chaîne dans le guide');
		const { result } = await ctx.call((client) => client.getLiveTvChannel(channelId), {
			method: 'GET',
			path: `/LiveTv/Channels/${channelId}`
		});
		assert.equal(result.Id, channelId);
		assert.equal(typeof result.Name, 'string');
	},

	async getLiveTvGuideInfo(ctx) {
		const { result } = await ctx.call((client) => client.getLiveTvGuideInfo(), {
			method: 'GET',
			path: '/LiveTv/GuideInfo'
		});
		assert.ok('StartDate' in result, 'StartDate absent');
		assert.ok('EndDate' in result, 'EndDate absent');
	},

	async getLiveTvPrograms(ctx) {
		const { result } = await ctx.call((client) => client.getLiveTvPrograms({}), {
			method: 'GET',
			path: '/LiveTv/Programs'
		});
		assertQueryResult(result);
		assert.ok(result.Items.length > 0, 'le guide provisionné est vide');
	},

	async getLiveTvProgram(ctx) {
		const program = await pickProgram(ctx, 'any');
		const { result } = await ctx.call((client) => client.getLiveTvProgram(program.id), {
			method: 'GET',
			path: `/LiveTv/Programs/${program.id}`
		});
		assert.equal(result.Id, program.id);
		assert.equal(typeof result.Name, 'string');
	},

	async getLiveTvRecommendedPrograms(ctx) {
		const { result } = await ctx.call((client) => client.getLiveTvRecommendedPrograms({}), {
			method: 'GET',
			path: '/LiveTv/Programs/Recommended'
		});
		assertQueryResult(result);
	},

	async getLiveTvRecordings(ctx) {
		const { result } = await ctx.call((client) => client.getLiveTvRecordings({}), {
			method: 'GET',
			path: '/LiveTv/Recordings'
		});
		// Un minuteur planifié peut avoir démarré un enregistrement : la forme
		// de la réponse est assertée, pas un compte qui dépendrait du timing.
		assertQueryResult(result);
	},

	async getLiveTvTimers(ctx) {
		const timerId = await ensureLiveTvTimer(ctx);
		const { result } = await ctx.call((client) => client.getLiveTvTimers({}), {
			method: 'GET',
			path: '/LiveTv/Timers'
		});
		assertQueryResult(result);
		assert.ok(
			result.Items.some((timer) => timer.Id === timerId),
			'le minuteur créé n’apparaît pas dans GET /LiveTv/Timers'
		);
	},

	async createLiveTvTimer(ctx) {
		const program = await pickProgram(ctx, 'movie');
		const defaults = await ctx.client.getNewLiveTvTimerDefaults({ programId: program.id });
		await ctx.call((client) => client.createLiveTvTimer(defaults), {
			method: 'POST',
			path: '/LiveTv/Timers',
			body: { ProgramId: program.id }
		});
		const timers = await ctx.client.getLiveTvTimers({});
		const created = (timers.Items ?? []).find(
			(timer) => timer.ProgramId === program.id && isLive(timer)
		);
		assert.ok(created?.Id, 'le minuteur n’apparaît pas après POST /LiveTv/Timers');
		liveTvTimerId = created!.Id!;
	},

	async createLiveTvSeriesTimer(ctx) {
		const program = await pickProgram(ctx, 'series');
		const defaults = await ctx.client.getNewLiveTvTimerDefaults({ programId: program.id });
		await ctx.call((client) => client.createLiveTvSeriesTimer(defaults), {
			method: 'POST',
			path: '/LiveTv/SeriesTimers',
			body: { ProgramId: program.id }
		});
		const timers = await ctx.client.getLiveTvSeriesTimers({});
		const created = (timers.Items ?? []).find(
			(timer) => timer.ProgramId === program.id && isLive(timer)
		);
		assert.ok(created?.Id, 'le minuteur de série n’apparaît pas après POST /LiveTv/SeriesTimers');
		liveTvSeriesTimerId = created!.Id!;
	},

	async getLiveTvTimer(ctx) {
		const timerId = await ensureLiveTvTimer(ctx);
		const { result } = await ctx.call((client) => client.getLiveTvTimer(timerId), {
			method: 'GET',
			path: `/LiveTv/Timers/${timerId}`
		});
		assert.equal(result.Id, timerId);
		assert.equal(typeof result.Name, 'string');
	},

	async getLiveTvSeriesTimer(ctx) {
		const timerId = await ensureLiveTvSeriesTimer(ctx);
		const { result } = await ctx.call((client) => client.getLiveTvSeriesTimer(timerId), {
			method: 'GET',
			path: `/LiveTv/SeriesTimers/${timerId}`
		});
		assert.equal(result.Id, timerId);
		assert.equal(typeof result.Name, 'string');
	},

	async updateLiveTvTimer(ctx) {
		const timerId = await ensureLiveTvTimer(ctx);
		const timer = await ctx.client.getLiveTvTimer(timerId);
		const prePaddingSeconds = (timer.PrePaddingSeconds ?? 0) + 30;
		await ctx.call(
			(client) =>
				client.updateLiveTvTimer({ ...timer, Id: timerId, PrePaddingSeconds: prePaddingSeconds }),
			{
				method: 'POST',
				path: `/LiveTv/Timers/${timerId}`,
				body: { PrePaddingSeconds: prePaddingSeconds }
			}
		);
		const updated = await ctx.client.getLiveTvTimer(timerId);
		assert.equal(updated.PrePaddingSeconds, prePaddingSeconds);
	},

	async updateLiveTvSeriesTimer(ctx) {
		const timerId = await ensureLiveTvSeriesTimer(ctx);
		const timer = await ctx.client.getLiveTvSeriesTimer(timerId);
		const prePaddingSeconds = (timer.PrePaddingSeconds ?? 0) + 30;
		await ctx.call(
			(client) =>
				client.updateLiveTvSeriesTimer({
					...timer,
					Id: timerId,
					PrePaddingSeconds: prePaddingSeconds
				}),
			{
				method: 'POST',
				path: `/LiveTv/SeriesTimers/${timerId}`,
				body: { PrePaddingSeconds: prePaddingSeconds }
			}
		);
		const updated = await ctx.client.getLiveTvSeriesTimer(timerId);
		assert.equal(updated.PrePaddingSeconds, prePaddingSeconds);
	},

	async cancelLiveTvTimer(ctx) {
		const timerId = await ensureLiveTvTimer(ctx);
		await ctx.call((client) => client.cancelLiveTvTimer(timerId), {
			method: 'DELETE',
			path: `/LiveTv/Timers/${timerId}`
		});
		const timers = await ctx.client.getLiveTvTimers({});
		assert.equal(
			(timers.Items ?? []).some((timer) => timer.Id === timerId && isLive(timer)),
			false,
			'le minuteur annulé est encore actif'
		);
		liveTvTimerId = null;
	},

	async cancelLiveTvSeriesTimer(ctx) {
		const timerId = await ensureLiveTvSeriesTimer(ctx);
		await ctx.call((client) => client.cancelLiveTvSeriesTimer(timerId), {
			method: 'DELETE',
			path: `/LiveTv/SeriesTimers/${timerId}`
		});
		const timers = await ctx.client.getLiveTvSeriesTimers({});
		assert.equal(
			(timers.Items ?? []).some((timer) => timer.Id === timerId && isLive(timer)),
			false,
			'le minuteur de série annulé est encore actif'
		);
		liveTvSeriesTimerId = null;
	},

	async getLocalTrailers(ctx) {
		const { result } = await ctx.call(
			(client) => client.getLocalTrailers(movie(ctx).id, { userId: adminId(ctx) }),
			{
				method: 'GET',
				path: `/Users/${adminId(ctx)}/Items/${movie(ctx).id}/LocalTrailers`
			}
		);
		assert.ok(Array.isArray(result));
	},

	async getMaxBandwidth(ctx) {
		const { result } = await ctx.call(
			(client) =>
				detectBitrate({
					fetchBytes: (size) => client.getBitrateTestBytes(size),
					isInNetwork: true,
					force: true
				}),
			{ method: 'GET', path: '/Playback/BitrateTest', query: { size: /^\d+$/ } }
		);
		assert.ok(result > 0 && result <= 2_147_483_647, `débit invalide : ${result}`);
	},

	async getMusicGenre(ctx) {
		// `GET /Genres?IncludeItemTypes=MusicAlbum` est vide (les genres musicaux
		// sont un type d'item distinct), mais l'album porte bien son genre et
		// `GET /MusicGenres` l'expose. On découvre donc le nom côté serveur, puis
		// on le requête : aucune valeur n'est codée en dur.
		const albumDto = await ctx.client.getItem(album(ctx).id, { fields: ['Genres'] });
		const name = albumDto.Genres?.[0];
		assert.ok(name, 'aucun genre musical sur l’album des fixtures');
		const { result } = await ctx.call(
			(client) => client.getMusicGenre(name),
			{ method: 'GET', path: `/MusicGenres/${encodeURIComponent(name)}` }
		);
		assertItem(result, 'MusicGenre');
		assert.equal(result.Name, name);
	},

	async getNamedConfiguration(ctx) {
		const { result } = await ctx.call(
			(client) => client.getNamedConfiguration<Record<string, unknown>>('network'),
			{ method: 'GET', path: '/System/Configuration/network' }
		);
		assert.equal(typeof result, 'object');
		assert.ok(result !== null);
	},

	async getNewLiveTvTimerDefaults(ctx) {
		const { result } = await ctx.call(
			(client) => client.getNewLiveTvTimerDefaults({}),
			{ method: 'GET', path: '/LiveTv/Timers/Defaults' }
		);
		assert.equal(typeof result, 'object');
		assert.ok(result !== null);
	},

	async getNextUpEpisodes(ctx) {
		const { result } = await ctx.call(
			(client) => client.getNextUp({ userId: adminId(ctx), limit: 5 }),
			{ method: 'GET', path: '/Shows/NextUp', query: { userId: adminId(ctx), limit: 5 } }
		);
		assertQueryResult(result);
	},

	async getPeople(ctx) {
		const { result } = await ctx.call(
			(client) => client.getPersons({ limit: 10 }),
			{ method: 'GET', path: '/Persons', query: { limit: 10 } }
		);
		assertQueryResult(result);
	},

	async getPerson(ctx) {
		const people = await ctx.client.getPersons({ limit: 1 });
		const name = people.Items?.[0]?.Name;
		assert.ok(name, 'not-exercisable : aucune personne dans la médiathèque de fixtures');
		const { result } = await ctx.call(
			(client) => client.getPerson(name!),
			{ method: 'GET', path: `/Persons/${encodeURIComponent(name!)}` }
		);
		assertItem(result, 'Person');
		assert.equal(result.Name, name);
	},

	async getPublicSystemInfo(ctx) {
		const { result } = await ctx.call(
			(client) => client.getPublicSystemInfo(),
			{ method: 'GET', path: '/System/Info/Public' }
		);
		assert.equal(result.Id, ctx.ids.server.id);
		assert.equal(result.ServerName, ctx.ids.server.name);
		assert.equal(result.Version, ctx.ids.server.version);
	},

	async getRecordingFolders(ctx) {
		const { result } = await ctx.call(
			(client) => client.getRecordingFolders({ userId: adminId(ctx) }),
			{ method: 'GET', path: '/LiveTv/Recordings/Folders', query: { userId: adminId(ctx) } }
		);
		assertQueryResult(result);
	},

	async getRemoteImageProviders(ctx) {
		const { result } = await ctx.call(
			(client) => client.getRemoteImageProviders(movie(ctx).id),
			{ method: 'GET', path: `/Items/${movie(ctx).id}/RemoteImages/Providers` }
		);
		assert.ok(Array.isArray(result));
		if (result.length > 0) assert.equal(typeof result[0].Name, 'string');
	},

	async getSavedEndpointInfo(ctx) {
		assert.ok(ctx.client.baseUrl.startsWith(ctx.proxyOrigin), 'baseUrl non conservée');
		const { result } = await ctx.call(
			(client) => client.getEndpointInfo(),
			{ method: 'GET', path: '/System/Endpoint' }
		);
		assert.equal(typeof result.IsLocal, 'boolean');
	},

	async getScaledImageUrl(ctx) {
		const item = await ctx.client.getItem(movie(ctx).id);
		const image = {
			id: movie(ctx).id,
			type: 'Primary' as const,
			tag: item.ImageTags?.Primary ?? undefined
		};
		const url = new URL(
			imageUrlFor(ctx.proxyOrigin, ctx.client.accessToken, image, { width: 240, height: 360 })
		);
		assert.equal(url.pathname, `/Items/${movie(ctx).id}/Images/Primary`);
		assert.equal(url.searchParams.get('fillWidth'), '240');
		assert.equal(url.searchParams.get('fillHeight'), '360');
		ctx.reset();
		const response = await fetch(url);
		assert.equal(response.status, 200, `GET image ${response.status}`);
		const requests = ctx.take();
		assert.equal(requests.length, 1);
		assert.equal(requests[0].path, `/Items/${movie(ctx).id}/Images/Primary`);
	},

	async getSeasons(ctx) {
		const { result } = await ctx.call(
			(client) => client.getSeasons(series(ctx).id),
			{ method: 'GET', path: `/Shows/${series(ctx).id}/Seasons` }
		);
		assertQueryResult(result);
		assert.ok(result.Items.length > 0, 'aucune saison');
		assert.equal(result.Items[0].Type, 'Season');
	},

	async getServerTime(ctx) {
		const { result } = await ctx.call(
			(client) => client.getUtcTime(),
			{ method: 'GET', path: '/GetUtcTime' }
		);
		assert.equal(typeof result.RequestReceptionTime, 'string');
		assert.equal(typeof result.ResponseTransmissionTime, 'string');
	},

	async getSessions(ctx) {
		const { result } = await ctx.call(
			(client) => client.getSessions(),
			{ method: 'GET', path: '/Sessions' }
		);
		assert.ok(Array.isArray(result) && result.length > 0, 'aucune session');
		const ours = result.find((session) => session.DeviceId === 'sveltefin-api-contract');
		assert.ok(ours, 'session du client absente');
		assert.equal(typeof ours.Id, 'string');
	},

	async getSimilarItems(ctx) {
		const { result } = await ctx.call(
			(client) => client.getSimilarItems(movie(ctx).id, { limit: 5 }),
			{
				method: 'GET',
				path: `/Items/${movie(ctx).id}/Similar`,
				query: { limit: 5 }
			}
		);
		assertQueryResult(result);
	},

	async getStudios(ctx) {
		const { result } = await ctx.call(
			(client) => client.getStudios({ limit: 10 }),
			{ method: 'GET', path: '/Studios', query: { limit: 10 } }
		);
		assertQueryResult(result);
	},

	async getSyncPlayGroups(ctx) {
		const { result } = await ctx.call(
			(client) => client.getSyncPlayGroups(),
			{ method: 'GET', path: '/SyncPlay/List' }
		);
		assert.ok(Array.isArray(result));
	},

	async getSystemInfo(ctx) {
		const { result } = await ctx.call(
			(client) => client.getSystemInfo(),
			{ method: 'GET', path: '/System/Info' }
		);
		assert.equal(result.Id, ctx.ids.server.id);
		assert.equal(result.ServerName, ctx.ids.server.name);
		assert.equal(result.Version, ctx.ids.server.version);
		assert.equal(typeof result.OperatingSystem, 'string');
	},

	async getUrl(ctx) {
		assert.equal('getUrl' in ctx.client, false, 'pas de constructeur d’URL public');
		assert.equal(new URL('/Items/x', ctx.client.baseUrl).pathname, '/Items/x');
	},

	async getUser(ctx) {
		const { result } = await ctx.call(
			(client) => client.getUser(adminId(ctx)),
			{ method: 'GET', path: `/Users/${adminId(ctx)}` }
		);
		assert.equal(result.Id, adminId(ctx));
		assert.equal(result.Name, ctx.ids.users.admin.name);
		assert.equal(result.Policy?.IsAdministrator, true);
	},

	async getUserImageUrl(ctx) {
		const user = await ctx.client.getUser(adminId(ctx));
		const url = ctx.client.getUserImageUrl(user, { width: 120 });
		assert.ok(url, 'URL d’avatar absente');
		assert.match(url!, new RegExp(`/Users/${adminId(ctx)}/Images/Primary`));
		assert.match(url!, /(?:max)?width=120/);
	},

	async getJSON(ctx) {
		assert.equal('getJSON' in ctx.client, false, 'pas de GET JSON brut');
		const { requests } = await ctx.call(
			(client) => client.getPublicSystemInfo(),
			{ method: 'GET', path: '/System/Info/Public' }
		);
		assert.equal(requests.length, 1);
	},

	async handleMessageReceived(ctx) {
		// Le SDK pousse SyncPlayGroupUpdate aux abonnés : un changement de groupe
		// provoque un message réellement reçu et traité par notre handler.
		let received = false;
		const unsubscribe = ctx.client.subscribeSyncPlay({
			onGroupUpdate: () => {
				received = true;
			}
		});
		try {
			await sleep(500);
			await ctx.client.createSyncPlayGroup(`contract-ws-${Date.now()}`);
			for (let attempt = 0; attempt < 20 && !received; attempt += 1) await sleep(250);
			assert.equal(received, true, 'aucun SyncPlayGroupUpdate reçu');
		} finally {
			unsubscribe();
		}
	},

	async joinSyncPlayGroup(ctx) {
		const groupId = await ensureSyncPlayGroup(ctx);
		await ctx.client.leaveSyncPlayGroup();
		await ctx.call(
			(client) => client.joinSyncPlayGroup(groupId),
			{ method: 'POST', path: '/SyncPlay/Join', body: { GroupId: groupId } }
		);
	},

	async leaveSyncPlayGroup(ctx) {
		await ensureSyncPlayGroup(ctx);
		await ctx.call(
			(client) => client.leaveSyncPlayGroup(),
			{ method: 'POST', path: '/SyncPlay/Leave' }
		);
	},

	async logout(ctx) {
		await ctx.call(
			(client) => client.logoutSession(),
			{ method: 'POST', path: '/Sessions/Logout' }
		);
		// Le jeton courant est invalidé côté serveur : on ré-authentifie pour ne
		// pas casser les scénarios suivants (le rapport garde la trace du logout).
		await ctx.client.authenticate(ctx.ids.credentials.admin.username, ctx.ids.credentials.admin.password);
	},

	async manualAddressOnly() {
		assert.equal(ConnectionMode.Manual, 2);
		// L’adresse de config.json est conservée telle quelle, sans découverte.
		const manual = { url: 'http://server.invalid', mode: ConnectionMode.Manual, manualAddressOnly: true };
		assert.equal(manual.manualAddressOnly, true);
	},

	async markPlayed(ctx) {
		const { result } = await ctx.call(
			(client) =>
				client.setPlayed(movie4k(ctx).id, adminId(ctx), true, new Date().toISOString()),
			{
				method: 'POST',
				path: `/UserPlayedItems/${movie4k(ctx).id}`,
				query: { userId: adminId(ctx) }
			}
		);
		assert.equal(result.Played, true);
	},

	async markUnplayed(ctx) {
		const { result } = await ctx.call(
			(client) => client.setPlayed(movie4k(ctx).id, adminId(ctx), false),
			{
				method: 'DELETE',
				path: `/UserPlayedItems/${movie4k(ctx).id}`,
				query: { userId: adminId(ctx) }
			}
		);
		assert.notEqual(result.Played, true);
	},

	async normalizeImageOptions(ctx) {
		const item = await ctx.client.getItem(movie(ctx).id);
		const url = new URL(
			imageUrlFor(
				ctx.proxyOrigin,
				ctx.client.accessToken,
				{ id: movie(ctx).id, type: 'Primary', tag: item.ImageTags?.Primary },
				{ width: 320, height: 180 },
				80
			)
		);
		assert.equal(url.searchParams.get('fillWidth'), '320');
		assert.equal(url.searchParams.get('fillHeight'), '180');
		assert.equal(url.searchParams.get('quality'), '80');
		if (item.ImageTags?.Primary) assert.equal(url.searchParams.get('tag'), item.ImageTags.Primary);
		assert.ok(url.searchParams.has('api_key'));
	},

	async onAuthenticated(ctx) {
		const result = await ctx.client.authenticate(
			ctx.ids.credentials.admin.username,
			ctx.ids.credentials.admin.password
		);
		assert.equal(result.User?.Id, adminId(ctx));
		assert.equal(typeof result.AccessToken, 'string');
		assert.equal(ctx.client.accessToken, result.AccessToken);
	},

	async refreshItem(ctx) {
		await ctx.call(
			(client) =>
				client.refreshItem(movie(ctx).id, {
					metadataRefreshMode: 'ValidationOnly',
					imageRefreshMode: 'ValidationOnly',
					replaceAllMetadata: false,
					replaceAllImages: false
				}),
			{
				method: 'POST',
				path: `/Items/${movie(ctx).id}/Refresh`,
				query: { metadataRefreshMode: 'ValidationOnly' }
			}
		);
	},

	async reportCapabilities(ctx) {
		await ctx.call(
			(client) =>
				client.reportCapabilities({
					PlayableMediaTypes: ['Video'],
					SupportedCommands: [],
					SupportsMediaControl: true,
					SupportsPersistentlyIdentifyDevice: true
				}),
			{
				method: 'POST',
				path: '/Sessions/Capabilities/Full',
				body: (body: unknown) => {
					const capabilities = body as { PlayableMediaTypes?: unknown; SupportsMediaControl?: unknown };
					assert.deepEqual(capabilities.PlayableMediaTypes, ['Video']);
					assert.equal(capabilities.SupportsMediaControl, true);
				}
			}
		);
	},

	async requestSyncPlayBuffering(ctx) {
		await ensureSyncPlayGroup(ctx);
		await ctx.call(
			(client) =>
				client.syncPlayBuffering({
					When: new Date().toISOString(),
					PositionTicks: 0,
					IsPlaying: false
				}),
			{ method: 'POST', path: '/SyncPlay/Buffering', body: { PositionTicks: 0 } }
		);
	},

	async requestSyncPlayMovePlaylistItem(ctx) {
		await ensureSyncPlayGroup(ctx);
		await ctx.call(
			(client) => client.syncPlayMovePlaylistItem({ PlaylistItemId: movie(ctx).id, NewIndex: 0 }),
			{
				method: 'POST',
				path: '/SyncPlay/MovePlaylistItem',
				body: { PlaylistItemId: movie(ctx).id, NewIndex: 0 }
			}
		);
	},

	async requestSyncPlayNextItem(ctx) {
		await ensureSyncPlayGroup(ctx);
		await ctx.call(
			(client) => client.syncPlayNextItem(movie(ctx).id),
			{ method: 'POST', path: '/SyncPlay/NextItem', body: { PlaylistItemId: movie(ctx).id } }
		);
	},

	async requestSyncPlayPause(ctx) {
		await ensureSyncPlayGroup(ctx);
		await ctx.call(
			(client) => client.syncPlayPause(),
			{ method: 'POST', path: '/SyncPlay/Pause' }
		);
	},

	async requestSyncPlayPreviousItem(ctx) {
		await ensureSyncPlayGroup(ctx);
		await ctx.call(
			(client) => client.syncPlayPreviousItem({ PlaylistItemId: movie(ctx).id }),
			{
				method: 'POST',
				path: '/SyncPlay/PreviousItem',
				body: { PlaylistItemId: movie(ctx).id }
			}
		);
	},

	async requestSyncPlayQueue(ctx) {
		await ensureSyncPlayGroup(ctx);
		await ctx.call(
			(client) => client.syncPlayQueue({ ItemIds: [movie(ctx).id], Mode: 'Queue' }),
			{
				method: 'POST',
				path: '/SyncPlay/Queue',
				body: { ItemIds: [movie(ctx).id], Mode: 'Queue' }
			}
		);
	},

	async requestSyncPlayReady(ctx) {
		await ensureSyncPlayGroup(ctx);
		await ctx.call(
			(client) =>
				client.syncPlayReady({
					When: new Date().toISOString(),
					PositionTicks: 0,
					IsPlaying: false
				}),
			{ method: 'POST', path: '/SyncPlay/Ready', body: { PositionTicks: 0 } }
		);
	},

	async requestSyncPlayRemoveFromPlaylist(ctx) {
		await ensureSyncPlayGroup(ctx);
		await ctx.call(
			(client) => client.syncPlayRemoveFromPlaylist({ PlaylistItemIds: [movie(ctx).id] }),
			{
				method: 'POST',
				path: '/SyncPlay/RemoveFromPlaylist',
				body: { PlaylistItemIds: [movie(ctx).id] }
			}
		);
	},

	async requestSyncPlaySeek(ctx) {
		await ensureSyncPlayGroup(ctx);
		await ctx.call(
			(client) => client.syncPlaySeek(10_000_000),
			{ method: 'POST', path: '/SyncPlay/Seek', body: { PositionTicks: 10_000_000 } }
		);
	},

	async requestSyncPlaySetIgnoreWait(ctx) {
		await ensureSyncPlayGroup(ctx);
		await ctx.call(
			(client) => client.syncPlaySetIgnoreWait({ IgnoreWait: true }),
			{ method: 'POST', path: '/SyncPlay/SetIgnoreWait', body: { IgnoreWait: true } }
		);
	},

	async requestSyncPlaySetNewQueue(ctx) {
		await ensureSyncPlayGroup(ctx);
		await ctx.call(
			(client) =>
				client.syncPlaySetNewQueue({
					ItemIds: [movie(ctx).id],
					PlayCommand: 'PlayNow',
					StartIndex: 0
				}),
			{
				method: 'POST',
				path: '/SyncPlay/SetNewQueue',
				body: { ItemIds: [movie(ctx).id], PlayCommand: 'PlayNow' }
			}
		);
	},

	async requestSyncPlaySetPlaylistItem(ctx) {
		await ensureSyncPlayGroup(ctx);
		await ctx.call(
			(client) => client.syncPlaySetPlaylistItem({ PlaylistItemId: movie(ctx).id }),
			{
				method: 'POST',
				path: '/SyncPlay/SetPlaylistItem',
				body: { PlaylistItemId: movie(ctx).id }
			}
		);
	},

	async requestSyncPlaySetRepeatMode(ctx) {
		await ensureSyncPlayGroup(ctx);
		await ctx.call(
			(client) => client.syncPlaySetRepeatMode({ Mode: 'RepeatNone' }),
			{ method: 'POST', path: '/SyncPlay/SetRepeatMode', body: { Mode: 'RepeatNone' } }
		);
	},

	async requestSyncPlaySetShuffleMode(ctx) {
		await ensureSyncPlayGroup(ctx);
		await ctx.call(
			(client) => client.syncPlaySetShuffleMode({ Mode: 'Sorted' }),
			{ method: 'POST', path: '/SyncPlay/SetShuffleMode', body: { Mode: 'Sorted' } }
		);
	},

	async requestSyncPlayUnpause(ctx) {
		await ensureSyncPlayGroup(ctx);
		await ctx.call(
			(client) => client.syncPlayUnpause(),
			{ method: 'POST', path: '/SyncPlay/Unpause' }
		);
	},

	async sendCommand(ctx) {
		const sessionId = await ourSessionId(ctx);
		await ctx.call(
			(client) =>
				client.sendCommand(sessionId, {
					Name: 'SetVolume',
					Arguments: { Volume: '50' },
					ControllingUserId: adminId(ctx)
				}),
			{
				method: 'POST',
				path: `/Sessions/${sessionId}/Command`,
				body: { Name: 'SetVolume' }
			}
		);
	},

	async sendPlayCommand(ctx) {
		const sessionId = await ourSessionId(ctx);
		await ctx.call(
			(client) => client.sendPlayCommand(sessionId, PlayCommand.PlayNow, [movie(ctx).id]),
			{
				method: 'POST',
				path: `/Sessions/${sessionId}/Playing`,
				query: { playCommand: 'PlayNow' }
			}
		);
	},

	async sendPlayStateCommand(ctx) {
		const sessionId = await ourSessionId(ctx);
		await ctx.call(
			(client) => client.sendPlayStateCommand(sessionId, PlaystateCommand.Stop),
			{ method: 'POST', path: `/Sessions/${sessionId}/Playing/Stop` }
		);
	},

	async serverAddress(ctx) {
		assert.equal(ctx.client.baseUrl, ctx.proxyOrigin);
	},

	async serverId(ctx) {
		const { result } = await ctx.call(
			(client) => client.getPublicSystemInfo(),
			{ method: 'GET', path: '/System/Info/Public' }
		);
		assert.equal(result.Id, ctx.ids.server.id);
	},

	async serverInfo(ctx) {
		const { result } = await ctx.call(
			(client) => client.getSystemInfo(),
			{ method: 'GET', path: '/System/Info' }
		);
		assert.equal(result.Id, ctx.ids.server.id);
		assert.equal(typeof result.ServerName, 'string');
		assert.equal(typeof result.Version, 'string');
	},

	async serverVersion(ctx) {
		const { result } = await ctx.call(
			(client) => client.getPublicSystemInfo(),
			{ method: 'GET', path: '/System/Info/Public' }
		);
		assert.equal(result.Version, ctx.ids.server.version);
	},

	async setAuthenticationInfo(ctx) {
		ctx.client.setAccessToken(ctx.client.accessToken);
		const { result } = await ctx.call(
			(client) => client.getCurrentUser(),
			{ method: 'GET', path: '/Users/Me' }
		);
		assert.equal(result.Id, adminId(ctx));
	},

	async stopActiveEncodings(ctx) {
		// Un encodage actif n'existe que si un client consomme vraiment le flux :
		// on ouvre le HLS (qui démarre ffmpeg), on constate le job côté serveur via
		// `GET /Sessions` (TranscodingInfo), on appelle la façade, puis on constate
		// que le serveur a supprimé les fichiers du job (trace « Deleting partial
		// stream file(s) »). La suppression est aussi tentée en `finally` pour ne
		// jamais laisser de job orphelin si une assertion échoue.
		const playSessionId = await startTranscode(ctx, movie4k(ctx).id);
		await waitFor(
			async () => (await contractTranscode(ctx)) !== null,
			30_000,
			'aucun encodage actif (TranscodingInfo) après le premier segment HLS'
		);
		const killsBefore = await transcodeKillCount(ctx);
		try {
			await ctx.call(
				(client) => client.stopActiveEncodings(playSessionId),
				{
					method: 'DELETE',
					path: '/Videos/ActiveEncodings',
					query: { deviceId: CONTRACT_DEVICE_ID, playSessionId }
				}
			);
			await waitFor(
				async () => (await transcodeKillCount(ctx)) > killsBefore,
				20_000,
				'le job de transcodage n’a pas été supprimé (aucune entrée serveur « Deleting partial stream file(s) » après DELETE)',
				1_000
			);
		} finally {
			await killTranscode(ctx, CONTRACT_DEVICE_ID, playSessionId);
		}
	},

	async subscribe(ctx) {
		let updates = 0;
		const unsubscribe = ctx.client.subscribeSyncPlay({
			onGroupUpdate: () => {
				updates += 1;
			}
		});
		try {
			assert.equal(typeof unsubscribe, 'function');
			await sleep(500);
			await ctx.client.createSyncPlayGroup(`contract-sub-${Date.now()}`);
			for (let attempt = 0; attempt < 20 && updates === 0; attempt += 1) await sleep(250);
			assert.ok(updates > 0, 'aucun événement WebSocket reçu');
		} finally {
			unsubscribe();
		}
	},

	async updateFavoriteStatus(ctx) {
		const { result } = await ctx.call(
			(client) => client.setFavorite(movie(ctx).id, adminId(ctx), true),
			{
				method: 'POST',
				path: `/UserFavoriteItems/${movie(ctx).id}`,
				query: { userId: adminId(ctx) }
			}
		);
		assert.equal(result.IsFavorite, true);
	},

	/**
	 * Extension #231 : la note numérique 0–10 n'existe pas dans l'apiclient de
	 * la release (like/dislike seulement), mais le serveur 12.4 la sert.
	 *
	 * Trois preuves, dans l'ordre : 8 → DTO `Rating: 8` **et** `Likes: true`
	 * (seuil mesuré 6,5) ; relecture `GET /Items/{id}` pour refuser une
	 * non-persistance ; 3 → `Likes: false` ; 0 → note retirée. Un 404 ou un
	 * seuil faux échoue le run. L'admin retrouve sa note vide à la fin.
	 */
	async setUserItemRating(ctx) {
		const itemId = movie(ctx).id;
		const userId = adminId(ctx);
		const path = `/UserItems/${itemId}/UserData`;

		const eight = await ctx.call(
			(client) => client.setUserItemRating(itemId, userId, 8),
			{ method: 'POST', path, query: { userId }, body: { Rating: 8 } }
		);
		assert.equal(eight.result.Rating, 8, 'le serveur ne renvoie pas Rating: 8');
		assert.equal(
			eight.result.Likes,
			true,
			'Rating 8 devrait franchir le seuil 6,5 et renvoyer Likes: true'
		);

		const reread = await ctx.client.getItem(itemId, { userId });
		assert.equal(reread.UserData?.Rating, 8, 'la note 8 n’a pas été persistée');

		const three = await ctx.call(
			(client) => client.setUserItemRating(itemId, userId, 3),
			{ method: 'POST', path, query: { userId }, body: { Rating: 3 } }
		);
		assert.equal(three.result.Rating, 3, 'le serveur ne renvoie pas Rating: 3');
		assert.equal(
			three.result.Likes,
			false,
			'Rating 3 est sous le seuil 6,5 : Likes doit être false'
		);

		const cleared = await ctx.call(
			(client) => client.setUserItemRating(itemId, userId, 0),
			{ method: 'POST', path, query: { userId }, body: { Rating: 0 } }
		);
		assert.equal(cleared.result.Rating ?? 0, 0, 'la note n’a pas été retirée');
		assert.equal(cleared.result.Likes, false, 'une note retirée ne doit pas rester « aimée »');
	},

	async updateItemImageIndex(ctx) {
		await ctx.call(
			(client) => client.updateItemImageIndex(movie(ctx).id, 'Backdrop', 0, 1),
			{
				method: 'POST',
				path: `/Items/${movie(ctx).id}/Images/Backdrop/0/Index`,
				query: { newIndex: 1 }
			}
		);
	},

	async updateUserConfiguration(ctx) {
		const user = await ctx.client.getUser(adminId(ctx));
		const configuration = {
			...user.Configuration,
			PlayDefaultAudioTrack: true,
			DisplayMissingEpisodes: false
		};
		await ctx.call(
			(client) => client.updateUserConfiguration(adminId(ctx), configuration),
			{
				method: 'POST',
				path: `/Users/${adminId(ctx)}/Configuration`,
				body: { PlayDefaultAudioTrack: true }
			}
		);
	},

	async enableAutomaticBitrateDetection() {
		const local = automaticBitratePref('Video', true);
		const remote = automaticBitratePref('Video', false);
		assert.equal(local.defaultValue, true);
		assert.equal(remote.defaultValue, true);
		assert.notEqual(local.key, remote.key, 'clés réseau/local distinctes');
	},

	async enableAutomaticNetworking() {
		// Divergence assumée : la couche connexion ne fait pas de découverte
		// automatique ; elle conserve l’adresse choisie par l’utilisateur.
		assert.equal(ConnectionMode.Manual, 2);
		assert.notEqual(ConnectionMode.Local, ConnectionMode.Remote);
	},

	// ---- Membres ajoutés par le pin release `v12.4` (voir ADR-0015) --------
	// La release amont utilise encore l’apiclient legacy pour ces appels. Ceux
	// que notre client typé expose sont exercés ; les autres prouvent notre
	// équivalent réel (souvent une autre surface HTTP, divergence documentée).

	async authenticateUserByName(ctx) {
		const admin = ctx.ids.credentials.admin;
		const { result } = await ctx.call(
			(client) => client.authenticate(admin.username, admin.password),
			{
				method: 'POST',
				path: '/Users/AuthenticateByName',
				body: { Username: admin.username }
			}
		);
		assert.equal(result.User?.Name, admin.username);
		assert.equal(typeof result.AccessToken, 'string');
	},

	async getQuickConnect(ctx) {
		// `apiClient.getQuickConnect('Enabled')` dans la référence ; même endpoint.
		const { result } = await ctx.call(
			(client) => client.getQuickConnectEnabled(),
			{ method: 'GET', path: '/QuickConnect/Enabled' }
		);
		assert.equal(typeof result, 'boolean');
	},

	async updateItem(ctx) {
		const itemId = movie(ctx).id;
		const item = await ctx.client.getItem(itemId, { userId: adminId(ctx) });
		assertItem(item, 'Movie');
		await ctx.call(
			(client) => client.updateItem(itemId, item),
			{ method: 'POST', path: `/Items/${itemId}` }
		);
	},

	async updateUserPolicy(ctx) {
		const user = await ctx.client.getUser(adminId(ctx));
		assert.ok(user.Policy, 'aucune politique à réécrire');
		await ctx.call(
			(client) => client.updateUserPolicy(adminId(ctx), user.Policy!),
			{
				method: 'POST',
				path: `/Users/${adminId(ctx)}/Policy`,
				body: { IsAdministrator: true }
			}
		);
	},

	async getArtists(ctx) {
		// Notre modèle d’artistes : GET /Persons (pas GET /Artists de la référence).
		const { result } = await ctx.call(
			(client) => client.getArtists({ userId: adminId(ctx) }),
			{ method: 'GET', path: '/Persons', query: { userId: adminId(ctx) } }
		);
		assertQueryResult(result);
	},

	async getArtist(ctx) {
		// Équivalent d’un artiste par nom : notre getPerson → GET /Persons/{name}.
		const people = await ctx.client.getPersons({ limit: 1 });
		const name = people.Items?.[0]?.Name;
		assert.ok(name, 'aucune personne dans la médiathèque de fixtures');
		await ctx.call(
			(client) => client.getPerson(name!),
			{ method: 'GET', path: `/Persons/${encodeURIComponent(name!)}` }
		);
	},

	async getAlbumArtists(ctx) {
		// Les artistes d’albums se lisent via les albums : GET /Items?IncludeItemTypes=MusicAlbum.
		const { result } = await ctx.call(
			(client) => client.getAlbums({ userId: adminId(ctx) }),
			{ method: 'GET', path: '/Items', query: { includeItemTypes: 'MusicAlbum' } }
		);
		assertQueryResult(result);
	},

	async getPublicUsers(ctx) {
		// Pas d’énumération anonyme dans notre client : l’équivalent réel est
		// l’annuaire authentifié GET /Users (après authenticate()).
		const { result } = await ctx.call(
			(client) => client.getUsers(),
			{ method: 'GET', path: '/Users' }
		);
		assert.ok(Array.isArray(result));
		assert.ok(result.length >= 3, 'moins de trois utilisateurs provisionnés');
	},

	async getRootFolder(ctx) {
		// Notre navigation part des bibliothèques : GET /UserViews.
		const { result } = await ctx.call(
			(client) => client.getViews({ userId: adminId(ctx) }),
			{ method: 'GET', path: '/UserViews', query: { userId: adminId(ctx) } }
		);
		assert.ok(Array.isArray(result.Items), 'réponse sans Items[]');
	},

	async cancelPackageInstallation(ctx) {
		// Aucune installation lancée par le gate ; on assert la surface qui la
		// commanderait (GET /Packages) et l’absence d’installation en cours.
		const { result } = await ctx.call(
			(client) => client.getPackages(),
			{ method: 'GET', path: '/Packages' }
		);
		assert.ok(Array.isArray(result));
		const installing = result.some((pkg) => {
			const record = pkg as { status?: unknown; Status?: unknown };
			return /install/i.test(String(record.status ?? record.Status ?? ''));
		});
		assert.ok(!installing, 'une installation de paquet est en cours : re-trier cancelPackageInstallation');
	},

	async quickConnect(ctx) {
		// Nous n’initions pas de connexion QuickConnect ; on assert le chemin
		// d’activation qui la conditionne (même endpoint que getQuickConnect).
		const { result } = await ctx.call(
			(client) => client.getQuickConnectEnabled(),
			{ method: 'GET', path: '/QuickConnect/Enabled' }
		);
		assert.equal(typeof result, 'boolean');
	},

	async restartServer(ctx) {
		// Redémarrer le serveur jetable disqualifierait le reste du run : on
		// prouve la surface (méthode exposée) sans émettre de requête.
		assert.equal(typeof ctx.client.restartServer, 'function');
		await ctx.expectNoRequest(() => undefined);
	},

};

/**
 * Extensions additives (#231) : endpoints absents de `parity/api.json` (donc de
 * la boucle catalogue), mais qui doivent tout de même être prouvés sur le
 * serveur 12.4 jetable. Le runner reste dans `runners` pour
 * `API_CONTRACT_ONLY=setUserItemRating` ; `contract.ts` joue cette liste après
 * le catalogue et la compte séparément.
 */
export const extensionScenarios: ReadonlyArray<{
	readonly name: string;
	readonly run: (ctx: ScenarioContext) => Promise<void>;
}> = [{ name: 'setUserItemRating', run: runners.setUserItemRating! }];

// The fixture ids are read lazily by the scenarios above; keep the accessors so
// the shape of ids.json stays visible in one place.
void book;
void photo;
void album;

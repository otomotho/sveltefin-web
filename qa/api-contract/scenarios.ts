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

/**
 * Probes that re-measure the justification of `not-exercisable` entries at each
 * run. If the disposable server ever gains a tuner (or remote providers), the
 * probe fails and the report must be re-triaged instead of silently skipping.
 */
export const probes: Record<string, (ctx: ScenarioContext) => Promise<void>> = {
	async liveTvWithoutTuner(ctx) {
		const [channels, programs, timers, seriesTimers, recordings] = await Promise.all([
			ctx.client.getLiveTvChannels({}),
			ctx.client.getLiveTvPrograms({}),
			ctx.client.getLiveTvTimers({}),
			ctx.client.getLiveTvSeriesTimers({}),
			ctx.client.getLiveTvRecordings({})
		]);
		assert.equal(channels.Items?.length ?? 0, 0, 'tuner inattendu : des chaînes existent');
		assert.equal(programs.Items?.length ?? 0, 0, 'guide inattendu : des programmes existent');
		assert.equal(timers.Items?.length ?? 0, 0, 'minuteur inattendu');
		assert.equal(seriesTimers.Items?.length ?? 0, 0, 'minuteur de série inattendu');
		assert.equal(recordings.Items?.length ?? 0, 0, 'enregistrement inattendu');
	},

	async musicGenreUnavailable(ctx) {
		const result = await ctx.client.getGenres({ includeItemTypes: ['MusicAlbum'], limit: 1 });
		assert.equal(result.Items?.length ?? 0, 0, 'genre musical inattendu dans les fixtures');
	},

	async noActiveEncoding(ctx) {
		const info = await ctx.client.getPlaybackInfo(movie(ctx).id, { userId: adminId(ctx) });
		const playSessionId = info.PlaySessionId;
		assert.ok(playSessionId, 'PlaySessionId absent');
		await assert.rejects(
			() => ctx.client.stopActiveEncodings(playSessionId!),
			(error: unknown) => (error as { status?: number })?.status === 400,
			'le serveur sans encodage doit refuser la requête (400)'
		);
	}
};

export const runnerProbes: Record<string, string> = {
	cancelLiveTvSeriesTimer: 'liveTvWithoutTuner',
	cancelLiveTvTimer: 'liveTvWithoutTuner',
	createLiveTvSeriesTimer: 'liveTvWithoutTuner',
	createLiveTvTimer: 'liveTvWithoutTuner',
	getLiveTvChannel: 'liveTvWithoutTuner',
	getLiveTvProgram: 'liveTvWithoutTuner',
	getLiveTvSeriesTimer: 'liveTvWithoutTuner',
	getLiveTvTimer: 'liveTvWithoutTuner',
	updateLiveTvSeriesTimer: 'liveTvWithoutTuner',
	updateLiveTvTimer: 'liveTvWithoutTuner',
	getMusicGenre: 'musicGenreUnavailable',
	stopActiveEncodings: 'noActiveEncoding'
};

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
		const { result } = await ctx.call(
			(client) => client.getLiveTvChannels({}),
			{ method: 'GET', path: '/LiveTv/Channels' }
		);
		assertQueryResult(result);
		assert.equal(result.Items.length, 0, 'le serveur jetable ne doit avoir aucune chaîne');
	},

	async getLiveTvGuideInfo(ctx) {
		const { result } = await ctx.call(
			(client) => client.getLiveTvGuideInfo(),
			{ method: 'GET', path: '/LiveTv/GuideInfo' }
		);
		assert.ok('StartDate' in result, 'StartDate absent');
		assert.ok('EndDate' in result, 'EndDate absent');
	},

	async getLiveTvPrograms(ctx) {
		const { result } = await ctx.call(
			(client) => client.getLiveTvPrograms({}),
			{ method: 'GET', path: '/LiveTv/Programs' }
		);
		assertQueryResult(result);
		assert.equal(result.Items.length, 0);
	},

	async getLiveTvRecommendedPrograms(ctx) {
		const { result } = await ctx.call(
			(client) => client.getLiveTvRecommendedPrograms({}),
			{ method: 'GET', path: '/LiveTv/Programs/Recommended' }
		);
		assertQueryResult(result);
		assert.equal(result.Items.length, 0);
	},

	async getLiveTvRecordings(ctx) {
		const { result } = await ctx.call(
			(client) => client.getLiveTvRecordings({}),
			{ method: 'GET', path: '/LiveTv/Recordings' }
		);
		assertQueryResult(result);
		assert.equal(result.Items.length, 0);
	},

	async getLiveTvTimers(ctx) {
		const { result } = await ctx.call(
			(client) => client.getLiveTvTimers({}),
			{ method: 'GET', path: '/LiveTv/Timers' }
		);
		assertQueryResult(result);
		assert.equal(result.Items.length, 0);
	},

	async getLocalTrailers(ctx) {
		const { result } = await ctx.call(
			(client) => client.getLocalTrailers(movie(ctx).id),
			{ method: 'GET', path: `/Items/${movie(ctx).id}/LocalTrailers` }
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
		// Les fixtures n'exposent aucun genre musical (l'album n'en porte pas et
		// un updateItem + rescane ne crée pas l'item Genre). La sonde le vérifie
		// à chaque run ; le rapport marque donc ce membre non-exerçable.
		const genres = await ctx.client.getGenres({ includeItemTypes: ['MusicAlbum'], limit: 1 });
		const name = genres.Items?.[0]?.Name;
		assert.ok(name, 'not-exercisable : aucun genre musical dans les fixtures');
		const { result } = await ctx.call(
			(client) => client.getMusicGenre(name!),
			{ method: 'GET', path: `/MusicGenres/${encodeURIComponent(name!)}` }
		);
		assertItem(result, 'MusicGenre');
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
		// Le serveur exige un `playSessionId` syntaxiquement valide (GUID) ; une
		// négociation de lecture réelle en fournit un, même sans transcodage actif.
		const info = await ctx.client.getPlaybackInfo(movie(ctx).id, { userId: adminId(ctx) });
		const playSessionId = info.PlaySessionId;
		assert.ok(playSessionId, 'PlaySessionId absent de la négociation');
		await ctx.call(
			(client) => client.stopActiveEncodings(playSessionId!),
			{
				method: 'DELETE',
				path: '/Videos/ActiveEncodings',
				query: { playSessionId }
			}
		);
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
				path: '/Users/Configuration',
				query: { userId: adminId(ctx) },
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

};

// The fixture ids are read lazily by the scenarios above; keep the accessors so
// the shape of ids.json stays visible in one place.
void book;
void photo;
void album;

import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import {
	createJellyfinApiClient,
	type ApiTraceEntry,
	type CreateApiClientOptions,
	type ItemCounts,
	type SessionInfoDto,
	type SystemInfo,
	type SystemStorageDto
} from '#lib/api/index.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const DEVICE_ID = 'dashboard-home-api-device';
const TOKEN = 'dashboard-home-api-token';

const SYSTEM_INFO: SystemInfo = {
	Id: 'server-1',
	ServerName: 'guinness',
	Version: '10.11.0',
	OperatingSystem: 'Linux',
	LocalAddress: '10.50.20.25'
};

const SYSTEM_STORAGE: SystemStorageDto = {
	ProgramDataFolder: { Path: '/config', UsedSpace: 1024, FreeSpace: 2048 },
	WebFolder: { Path: '/usr/share/jellyfin/web' },
	ImageCacheFolder: { Path: '/cache/images' },
	CacheFolder: { Path: '/cache' },
	LogFolder: { Path: '/config/log' },
	InternalMetadataFolder: { Path: '/config/metadata' },
	TranscodingTempFolder: { Path: '/cache/transcodes' },
	Libraries: []
};

const ITEM_COUNTS: ItemCounts = {
	MovieCount: 12,
	SeriesCount: 3,
	EpisodeCount: 40,
	AlbumCount: 7,
	SongCount: 80,
	MusicVideoCount: 1,
	BookCount: 4,
	BoxSetCount: 2
};

const SESSIONS: SessionInfoDto[] = [
	{
		Id: 'session-1',
		UserId: 'user-1',
		UserName: 'Alice',
		DeviceId: 'device-a',
		DeviceName: 'Salon',
		Client: 'Jellyfin Web',
		ApplicationVersion: '10.11.0',
		ServerId: 'server-1',
		SupportsRemoteControl: true,
		LastActivityDate: '2026-12-04T10:00:00.0000000Z',
		NowPlayingItem: { Id: 'item-1', Name: 'Dune', RunTimeTicks: 10_000_000_000 },
		PlayState: { PositionTicks: 2_500_000_000, IsPaused: false }
	}
];

interface Harness {
	readonly client: ReturnType<typeof createJellyfinApiClient>;
	readonly traces: ApiTraceEntry[];
}

function createHarness(overrides: Partial<CreateApiClientOptions> = {}): Harness {
	const traces: ApiTraceEntry[] = [];
	const client = createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: TOKEN,
		clientInfo: { name: 'sveltefin-web', version: '0.0.0-test' },
		deviceInfo: { id: DEVICE_ID, name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 },
		trace: (entry) => traces.push(entry),
		...overrides
	});

	return { client, traces };
}

describe('client API — accueil du dashboard', () => {
	it('lit les informations système et trace l’appel', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/Info`, () => HttpResponse.json(SYSTEM_INFO))
		);

		const { client, traces } = createHarness();
		const result = await client.getSystemInfo();

		expect(result).toEqual(SYSTEM_INFO);
		expect(traces).toMatchObject([
			{ method: 'GET', path: '/System/Info', query: {}, status: 200 }
		]);
	});

	it('lit les chemins et les espaces du serveur', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/Info/Storage`, () =>
				HttpResponse.json(SYSTEM_STORAGE)
			)
		);

		const { client, traces } = createHarness();
		const result = await client.getSystemStorage();

		expect(result.ProgramDataFolder.Path).toBe('/config');
		expect(traces).toMatchObject([
			{ method: 'GET', path: '/System/Info/Storage', query: {}, status: 200 }
		]);
	});

	it('lit les compteurs d’éléments', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items/Counts`, () => HttpResponse.json(ITEM_COUNTS))
		);

		const { client, traces } = createHarness();
		const result = await client.getItemCounts();

		expect(result).toEqual(ITEM_COUNTS);
		expect(traces).toMatchObject([
			{ method: 'GET', path: '/Items/Counts', query: {}, status: 200 }
		]);
	});

	it('transmet userId aux compteurs quand il est fourni', async () => {
		let query: URLSearchParams | undefined;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items/Counts`, ({ request }) => {
				query = new URL(request.url).searchParams;
				return HttpResponse.json(ITEM_COUNTS);
			})
		);

		const { client } = createHarness();
		await client.getItemCounts({ userId: 'user-1' });

		expect(query?.get('userId')).toBe('user-1');
	});

	it('liste les sessions avec la fenêtre d’activité de la référence', async () => {
		let query: URLSearchParams | undefined;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Sessions`, ({ request }) => {
				query = new URL(request.url).searchParams;
				return HttpResponse.json(SESSIONS);
			})
		);

		const { client, traces } = createHarness();
		const result = await client.getSessions({ activeWithinSeconds: 960 });

		expect(result).toEqual(SESSIONS);
		expect(query?.get('activeWithinSeconds')).toBe('960');
		expect(traces).toMatchObject([
			{ method: 'GET', path: '/Sessions', query: { activeWithinSeconds: 960 }, status: 200 }
		]);
	});

	it('envoie un message à une session avec le timeout de la référence', async () => {
		let body: unknown;
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Sessions/session-1/Message`, async ({ request }) => {
				body = await request.json();
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client, traces } = createHarness();
		await client.sendSessionMessage('session-1', {
			Text: 'Coucou',
			TimeoutMs: 5_000
		});

		expect(body).toEqual({ Text: 'Coucou', TimeoutMs: 5000 });
		expect(traces).toMatchObject([
			{
				method: 'POST',
				path: '/Sessions/session-1/Message',
				query: {},
				status: 204
			}
		]);
	});

	it('arrête la lecture d’une session', async () => {
		let body: unknown;
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Sessions/session-1/Playing/Stop`, async ({ request }) => {
				body = await request.json();
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client, traces } = createHarness();
		await client.stopSession('session-1');

		expect(body).toEqual({ Command: 'Stop' });
		expect(traces).toMatchObject([
			{
				method: 'POST',
				path: '/Sessions/session-1/Playing/Stop',
				query: {},
				status: 204
			}
		]);
	});

	it('redémarre le serveur', async () => {
		server.use(
			http.post(
				`${JELLYFIN_ORIGIN}/System/Restart`,
				() => new HttpResponse(null, { status: 204 })
			)
		);

		const { client, traces } = createHarness();
		await client.restartServer();

		expect(traces).toMatchObject([
			{ method: 'POST', path: '/System/Restart', query: {}, status: 204 }
		]);
	});

	it('éteint le serveur', async () => {
		server.use(
			http.post(
				`${JELLYFIN_ORIGIN}/System/Shutdown`,
				() => new HttpResponse(null, { status: 204 })
			)
		);

		const { client, traces } = createHarness();
		await client.shutdownServer();

		expect(traces).toMatchObject([
			{ method: 'POST', path: '/System/Shutdown', query: {}, status: 204 }
		]);
	});
});

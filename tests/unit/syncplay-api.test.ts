import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import { createJellyfinApiClient, type ApiTraceEntry } from '#lib/api/index.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

function createHarness(): {
	client: ReturnType<typeof createJellyfinApiClient>;
	traces: ApiTraceEntry[];
} {
	const traces: ApiTraceEntry[] = [];
	const client = createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'syncplay-token',
		deviceInfo: { id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 },
		trace: (entry) => traces.push(entry)
	});

	return { client, traces };
}

const GROUP = {
	GroupId: 'group-1',
	GroupName: 'Salon',
	State: 'Playing' as const,
	Participants: ['Thomas', 'Alice'],
	LastUpdatedAt: '2026-12-03T10:00:00.000Z'
};

describe('couche API — SyncPlay (ajouts additifs)', () => {
	it('liste les groupes : GET /SyncPlay/List', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/SyncPlay/List`, () => HttpResponse.json([GROUP]))
		);

		const { client, traces } = createHarness();
		const groups = await client.getSyncPlayGroups();

		expect(groups).toEqual([GROUP]);
		expect(traces).toEqual([
			expect.objectContaining({ method: 'GET', path: '/SyncPlay/List', status: 200 })
		]);
	});

	it('lit un groupe : GET /SyncPlay/{id}', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/SyncPlay/:id`, ({ params }) =>
				HttpResponse.json({ ...GROUP, GroupId: String(params.id) })
			)
		);

		const { client, traces } = createHarness();
		const group = await client.getSyncPlayGroup('group-42');

		expect(group.GroupId).toBe('group-42');
		expect(traces[0]).toMatchObject({ method: 'GET', path: '/SyncPlay/group-42' });
	});

	it('crée un groupe : POST /SyncPlay/New avec { GroupName }', async () => {
		let body: unknown;
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/SyncPlay/New`, async ({ request }) => {
				body = await request.json();
				return HttpResponse.json(GROUP);
			})
		);

		const { client, traces } = createHarness();
		const group = await client.createSyncPlayGroup('Salon');

		expect(body).toEqual({ GroupName: 'Salon' });
		expect(group.GroupId).toBe('group-1');
		expect(traces[0]).toMatchObject({ method: 'POST', path: '/SyncPlay/New' });
	});

	it('rejoint un groupe : POST /SyncPlay/Join avec { GroupId }', async () => {
		let body: unknown;
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/SyncPlay/Join`, async ({ request }) => {
				body = await request.json();
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client, traces } = createHarness();
		await client.joinSyncPlayGroup('group-1');

		expect(body).toEqual({ GroupId: 'group-1' });
		expect(traces[0]).toMatchObject({ method: 'POST', path: '/SyncPlay/Join', status: 204 });
	});

	it('quitte le groupe : POST /SyncPlay/Leave', async () => {
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/SyncPlay/Leave`, () => new HttpResponse(null, { status: 204 }))
		);

		const { client, traces } = createHarness();
		await client.leaveSyncPlayGroup();

		expect(traces[0]).toMatchObject({ method: 'POST', path: '/SyncPlay/Leave' });
	});

	it('envoie un ping d’horloge : POST /SyncPlay/Ping avec { Ping }', async () => {
		let body: unknown;
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/SyncPlay/Ping`, async ({ request }) => {
				body = await request.json();
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client, traces } = createHarness();
		await client.syncPlayPing(35);

		expect(body).toEqual({ Ping: 35 });
		expect(traces[0]).toMatchObject({ method: 'POST', path: '/SyncPlay/Ping' });
	});

	it('signale l’état prêt : POST /SyncPlay/Ready avec le DTO complet', async () => {
		let body: unknown;
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/SyncPlay/Ready`, async ({ request }) => {
				body = await request.json();
				return new HttpResponse(null, { status: 204 });
			})
		);

		const dto = {
			When: '2026-12-03T10:00:00.000Z',
			PositionTicks: 10_000_000,
			IsPlaying: true,
			PlaylistItemId: 'item-1'
		};

		const { client, traces } = createHarness();
		await client.syncPlayReady(dto);

		expect(body).toEqual(dto);
		expect(traces[0]).toMatchObject({ method: 'POST', path: '/SyncPlay/Ready' });
	});

	it('émet les commandes de lecture : Pause, Unpause, Seek, Next, Stop', async () => {
		const received: Array<{ path: string; body: unknown }> = [];
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/SyncPlay/Pause`, async ({ request }) => {
				received.push({ path: new URL(request.url).pathname, body: await request.text() });
				return new HttpResponse(null, { status: 204 });
			}),
			http.post(`${JELLYFIN_ORIGIN}/SyncPlay/Unpause`, async ({ request }) => {
				received.push({ path: new URL(request.url).pathname, body: await request.text() });
				return new HttpResponse(null, { status: 204 });
			}),
			http.post(`${JELLYFIN_ORIGIN}/SyncPlay/Seek`, async ({ request }) => {
				received.push({ path: new URL(request.url).pathname, body: await request.json() });
				return new HttpResponse(null, { status: 204 });
			}),
			http.post(`${JELLYFIN_ORIGIN}/SyncPlay/NextItem`, async ({ request }) => {
				received.push({ path: new URL(request.url).pathname, body: await request.json() });
				return new HttpResponse(null, { status: 204 });
			}),
			http.post(`${JELLYFIN_ORIGIN}/SyncPlay/Stop`, async ({ request }) => {
				received.push({ path: new URL(request.url).pathname, body: await request.text() });
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client, traces } = createHarness();
		await client.syncPlayPause();
		await client.syncPlayUnpause();
		await client.syncPlaySeek(123_456_789);
		await client.syncPlayNextItem('playlist-item-1');
		await client.syncPlayStop();

		expect(received).toEqual([
			{ path: '/SyncPlay/Pause', body: '' },
			{ path: '/SyncPlay/Unpause', body: '' },
			{ path: '/SyncPlay/Seek', body: { PositionTicks: 123_456_789 } },
			{ path: '/SyncPlay/NextItem', body: { PlaylistItemId: 'playlist-item-1' } },
			{ path: '/SyncPlay/Stop', body: '' }
		]);
		expect(traces.map((entry) => entry.path)).toEqual([
			'/SyncPlay/Pause',
			'/SyncPlay/Unpause',
			'/SyncPlay/Seek',
			'/SyncPlay/NextItem',
			'/SyncPlay/Stop'
		]);
	});

	it('lit l’heure serveur : GET /GetUtcTime', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/GetUtcTime`, () =>
				HttpResponse.json({
					RequestReceptionTime: '2026-12-03T10:00:00.000Z',
					ResponseTransmissionTime: '2026-12-03T10:00:00.010Z'
				})
			)
		);

		const { client, traces } = createHarness();
		const response = await client.getUtcTime();

		expect(response.RequestReceptionTime).toBe('2026-12-03T10:00:00.000Z');
		expect(traces[0]).toMatchObject({ method: 'GET', path: '/GetUtcTime' });
	});
});

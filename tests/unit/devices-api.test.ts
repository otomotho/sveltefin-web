import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import {
	createJellyfinApiClient,
	type ApiTraceEntry,
	type CreateApiClientOptions,
	type DeviceInfoDtoQueryResult
} from '#lib/api/index.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const DEVICE_ID = 'devices-api-device';
const TOKEN = 'devices-api-token';

const RESULT: DeviceInfoDtoQueryResult = {
	Items: [
		{
			Id: 'device-1',
			Name: 'Chrome',
			CustomName: 'Salon',
			AppName: 'Jellyfin Web',
			AppVersion: '10.11.0',
			LastUserName: 'Alice',
			LastUserId: 'user-1',
			DateLastActivity: '2026-12-03T10:00:00.0000000Z'
		}
	],
	TotalRecordCount: 1,
	StartIndex: 0
};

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

describe('client API — appareils', () => {
	it('liste les appareils et trace l’appel', async () => {
		let query: URLSearchParams | undefined;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Devices`, ({ request }) => {
				query = new URL(request.url).searchParams;
				return HttpResponse.json(RESULT);
			})
		);

		const { client, traces } = createHarness();
		const result = await client.getDevices();

		expect(result).toEqual(RESULT);
		expect(query?.get('userId')).toBeNull();
		expect(traces).toMatchObject([
			{ method: 'GET', path: '/Devices', query: {}, status: 200 }
		]);
	});

	it('transmet userId quand il est fourni', async () => {
		let query: URLSearchParams | undefined;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Devices`, ({ request }) => {
				query = new URL(request.url).searchParams;
				return HttpResponse.json(RESULT);
			})
		);

		const { client } = createHarness();
		await client.getDevices({ userId: 'user-1' });

		expect(query?.get('userId')).toBe('user-1');
	});

	it('renomme un appareil via POST /Devices/Options', async () => {
		let query: URLSearchParams | undefined;
		let body: unknown;
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Devices/Options`, async ({ request }) => {
				query = new URL(request.url).searchParams;
				body = await request.json();
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client, traces } = createHarness();
		await client.updateDevice('device-1', { CustomName: 'Salon' });

		expect(query?.get('id')).toBe('device-1');
		expect(body).toEqual({ CustomName: 'Salon' });
		expect(traces).toMatchObject([
			{
				method: 'POST',
				path: '/Devices/Options',
				query: { id: 'device-1' },
				status: 204
			}
		]);
	});

	it('supprime un ou plusieurs appareils via DELETE /Devices', async () => {
		let ids: string[] = [];
		server.use(
			http.delete(`${JELLYFIN_ORIGIN}/Devices`, ({ request }) => {
				ids = new URL(request.url).searchParams.getAll('id');
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client, traces } = createHarness();
		await client.deleteDevice(['device-1', 'device-2']);

		expect(ids).toEqual(['device-1', 'device-2']);
		expect(traces).toMatchObject([
			{
				method: 'DELETE',
				path: '/Devices',
				query: { id: ['device-1', 'device-2'] },
				status: 204
			}
		]);
	});
});

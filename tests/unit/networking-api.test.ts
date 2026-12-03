import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import {
	createJellyfinApiClient,
	type ApiTraceEntry,
	type NetworkConfiguration
} from '../../src/lib/api/index.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const DEVICE_ID = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';

const CONFIGURATION: NetworkConfiguration = {
	BaseUrl: '/jellyfin',
	EnableHttps: true,
	RequireHttps: true,
	CertificatePath: '/etc/ssl/jellyfin.pfx',
	CertificatePassword: 'secret',
	InternalHttpPort: 8096,
	InternalHttpsPort: 8920,
	PublicHttpPort: 8096,
	PublicHttpsPort: 8920,
	AutoDiscovery: true,
	EnableIPv4: true,
	EnableIPv6: false,
	EnableRemoteAccess: true,
	LocalNetworkSubnets: ['192.168.1.0/24'],
	LocalNetworkAddresses: [],
	KnownProxies: ['192.168.1.2'],
	RemoteIPFilter: [],
	IsRemoteIPFilterBlacklist: false,
	PublishedServerUriBySubnet: ['all=https://media.example.com']
};

function createHarness() {
	const traces: ApiTraceEntry[] = [];
	const client = createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'network-token',
		clientInfo: { name: 'sveltefin-web', version: '0.0.0-test' },
		deviceInfo: { id: DEVICE_ID, name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 },
		trace: (entry) => traces.push(entry)
	});

	return { client, traces };
}

describe('client API — configuration réseau', () => {
	it('lit /System/Configuration/network et trace l’appel', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/Configuration/network`, () =>
				HttpResponse.json(CONFIGURATION)
			)
		);

		const { client, traces } = createHarness();
		const configuration = await client.getNetworkConfiguration();

		expect(configuration).toEqual(CONFIGURATION);
		expect(traces).toEqual([
			expect.objectContaining({
				method: 'GET',
				path: '/System/Configuration/network',
				query: {},
				status: 200
			})
		]);
	});

	it('écrit la configuration complète sur /System/Configuration/network', async () => {
		let received: unknown;
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/System/Configuration/network`, async ({ request }) => {
				received = await request.json();
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client, traces } = createHarness();
		const updated: NetworkConfiguration = { ...CONFIGURATION, InternalHttpPort: 8097 };
		await client.updateNetworkConfiguration(updated);

		expect(received).toEqual(updated);
		expect(traces).toEqual([
			expect.objectContaining({
				method: 'POST',
				path: '/System/Configuration/network',
				query: {},
				status: 204
			})
		]);
	});

	it('remonte une erreur discriminée quand l’écriture échoue', async () => {
		server.use(
			http.post(
				`${JELLYFIN_ORIGIN}/System/Configuration/network`,
				() => new HttpResponse(null, { status: 500 })
			)
		);

		const { client } = createHarness();

		await expect(client.updateNetworkConfiguration(CONFIGURATION)).rejects.toMatchObject({
			kind: 'server',
			status: 500,
			path: '/System/Configuration/network'
		});
	});
});

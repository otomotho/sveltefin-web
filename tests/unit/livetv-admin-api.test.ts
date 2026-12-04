import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import {
	createJellyfinApiClient,
	type ApiTraceEntry,
	type CreateApiClientOptions
} from '#lib/api/index.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const DEVICE_ID = 'livetv-admin-api-device';
const TOKEN = 'livetv-admin-api-token';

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

describe('client API — TV en direct (administration)', () => {
	it('liste les types de tuner', async () => {
		const types = [
			{ Name: 'M3U', Id: 'm3u' },
			{ Name: 'HDHomeRun', Id: 'hdhomerun' }
		];
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/LiveTv/TunerHosts/Types`, () => HttpResponse.json(types))
		);

		const { client, traces } = createHarness();
		expect(await client.getTunerHostTypes()).toEqual(types);
		expect(traces).toMatchObject([
			{ method: 'GET', path: '/LiveTv/TunerHosts/Types', query: {}, status: 200 }
		]);
	});

	it('ajoute un tuner via POST /LiveTv/TunerHosts', async () => {
		let body: Record<string, unknown> = {};
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/LiveTv/TunerHosts`, async ({ request }) => {
				body = (await request.json()) as Record<string, unknown>;
				return HttpResponse.json(body);
			})
		);

		const { client, traces } = createHarness();
		const tuner = {
			Type: 'm3u',
			Url: 'http://example.test/list.m3u',
			FriendlyName: 'Salon',
			TunerCount: 2
		};
		await client.addTunerHost(tuner);

		expect(body).toEqual(tuner);
		expect(traces).toMatchObject([
			{ method: 'POST', path: '/LiveTv/TunerHosts', query: {}, status: 200 }
		]);
	});

	it('supprime un tuner via DELETE /LiveTv/TunerHosts', async () => {
		let ids: string[] = [];
		server.use(
			http.delete(`${JELLYFIN_ORIGIN}/LiveTv/TunerHosts`, ({ request }) => {
				ids = new URL(request.url).searchParams.getAll('id');
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client, traces } = createHarness();
		await client.deleteTunerHost('tuner-1');

		expect(ids).toEqual(['tuner-1']);
		expect(traces).toMatchObject([
			{ method: 'DELETE', path: '/LiveTv/TunerHosts', query: { id: 'tuner-1' }, status: 204 }
		]);
	});

	it('détecte les nouveaux tuners', async () => {
		let query: URLSearchParams | undefined;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/LiveTv/Tuners/Discover`, ({ request }) => {
				query = new URL(request.url).searchParams;
				return HttpResponse.json([{ Type: 'hdhomerun', Url: 'http://10.0.0.2' }]);
			})
		);

		const { client, traces } = createHarness();
		const found = await client.discoverTuners(true);

		expect(found).toHaveLength(1);
		expect(query?.get('newDevicesOnly')).toBe('true');
		expect(traces).toMatchObject([
			{
				method: 'GET',
				path: '/LiveTv/Tuners/Discover',
				query: { newDevicesOnly: 'true' },
				status: 200
			}
		]);
	});

	it('ajoute un fournisseur de guide avec les drapeaux de validation', async () => {
		let query: URLSearchParams | undefined;
		let body: Record<string, unknown> = {};
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/LiveTv/ListingProviders`, async ({ request }) => {
				query = new URL(request.url).searchParams;
				body = (await request.json()) as Record<string, unknown>;
				return HttpResponse.json(body);
			})
		);

		const { client, traces } = createHarness();
		const provider = { Type: 'xmltv', Path: '/media/guide.xml' };
		await client.addListingProvider(provider, { validateListings: true });

		expect(query?.get('validateListings')).toBe('true');
		expect(query?.get('validateLogin')).toBeNull();
		expect(body).toEqual(provider);
		expect(traces).toMatchObject([
			{
				method: 'POST',
				path: '/LiveTv/ListingProviders',
				query: { validateListings: 'true' },
				status: 200
			}
		]);
	});

	it('valide la connexion Schedules Direct sans valider les programmes', async () => {
		let query: URLSearchParams | undefined;
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/LiveTv/ListingProviders`, ({ request }) => {
				query = new URL(request.url).searchParams;
				return HttpResponse.json({ Id: 'provider-1', Type: 'SchedulesDirect' });
			})
		);

		const { client } = createHarness();
		const result = await client.addListingProvider(
			{ Type: 'SchedulesDirect', Username: 'alice', Password: 'secret' },
			{ validateLogin: true }
		);

		expect(query?.get('validateLogin')).toBe('true');
		expect(query?.get('validateListings')).toBeNull();
		expect(result.Id).toBe('provider-1');
	});

	it('supprime un fournisseur de guide', async () => {
		let ids: string[] = [];
		server.use(
			http.delete(`${JELLYFIN_ORIGIN}/LiveTv/ListingProviders`, ({ request }) => {
				ids = new URL(request.url).searchParams.getAll('id');
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client, traces } = createHarness();
		await client.deleteListingProvider('provider-1');

		expect(ids).toEqual(['provider-1']);
		expect(traces).toMatchObject([
			{
				method: 'DELETE',
				path: '/LiveTv/ListingProviders',
				query: { id: 'provider-1' },
				status: 204
			}
		]);
	});

	it('lit le fournisseur de guide par défaut', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/LiveTv/ListingProviders/Default`, () =>
				HttpResponse.json({ Type: 'xmltv', Path: '/media/default.xml' })
			)
		);

		const { client, traces } = createHarness();
		const provider = await client.getDefaultListingProvider();

		expect(provider.Path).toBe('/media/default.xml');
		expect(traces).toMatchObject([
			{ method: 'GET', path: '/LiveTv/ListingProviders/Default', query: {}, status: 200 }
		]);
	});

	it('décode les pays Schedules Direct renvoyés en JSON', async () => {
		const countries = {
			Europe: [{ fullName: 'Belgique', shortName: 'BE' }],
			NorthAmerica: [{ fullName: 'Canada', shortName: 'CA' }]
		};
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/LiveTv/ListingProviders/SchedulesDirect/Countries`, () =>
				HttpResponse.json(countries)
			)
		);

		const { client } = createHarness();
		expect(await client.getSchedulesDirectCountries()).toEqual(countries);
	});

	it('lit les programmations disponibles', async () => {
		let query: URLSearchParams | undefined;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/LiveTv/ListingProviders/Lineups`, ({ request }) => {
				query = new URL(request.url).searchParams;
				return HttpResponse.json([{ Id: 'lineup-1', Name: 'Télédistribution' }]);
			})
		);

		const { client, traces } = createHarness();
		const lineups = await client.getLineups({
			id: 'provider-1',
			location: '1000',
			country: 'BE'
		});

		expect(lineups).toHaveLength(1);
		expect(query?.get('id')).toBe('provider-1');
		expect(query?.get('location')).toBe('1000');
		expect(query?.get('country')).toBe('BE');
		expect(traces).toMatchObject([
			{
				method: 'GET',
				path: '/LiveTv/ListingProviders/Lineups',
				query: { id: 'provider-1', location: '1000', country: 'BE' },
				status: 200
			}
		]);
	});

	it('lit les options de mappage des chaînes', async () => {
		let query: URLSearchParams | undefined;
		const options = {
			TunerChannels: [{ Id: 'tuner-ch-1', Name: 'La Une' }],
			ProviderChannels: [{ Id: 'provider-ch-1', Name: 'La Une HD' }],
			ProviderName: 'XMLTV'
		};
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/LiveTv/ChannelMappingOptions`, ({ request }) => {
				query = new URL(request.url).searchParams;
				return HttpResponse.json(options);
			})
		);

		const { client, traces } = createHarness();
		const result = await client.getChannelMappingOptions('provider-1');

		expect(result).toEqual(options);
		expect(query?.get('providerId')).toBe('provider-1');
		expect(traces).toMatchObject([
			{
				method: 'GET',
				path: '/LiveTv/ChannelMappingOptions',
				query: { providerId: 'provider-1' },
				status: 200
			}
		]);
	});

	it('écrit un mappage de chaîne', async () => {
		let body: Record<string, unknown> = {};
		const mapped = {
			Id: 'tuner-ch-1',
			Name: 'La Une',
			ProviderChannelId: 'provider-ch-1',
			ProviderChannelName: 'La Une HD'
		};
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/LiveTv/ChannelMappings`, async ({ request }) => {
				body = (await request.json()) as Record<string, unknown>;
				return HttpResponse.json(mapped);
			})
		);

		const { client, traces } = createHarness();
		const result = await client.setChannelMapping({
			ProviderId: 'provider-1',
			TunerChannelId: 'tuner-ch-1',
			ProviderChannelId: 'provider-ch-1'
		});

		expect(result).toEqual(mapped);
		expect(body).toEqual({
			ProviderId: 'provider-1',
			TunerChannelId: 'tuner-ch-1',
			ProviderChannelId: 'provider-ch-1'
		});
		expect(traces).toMatchObject([
			{ method: 'POST', path: '/LiveTv/ChannelMappings', query: {}, status: 200 }
		]);
	});
});

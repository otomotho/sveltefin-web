import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import {
	createJellyfinApiClient,
	type ApiTraceEntry,
	type CreateApiClientOptions
} from '#lib/api/index.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const DEVICE_ID = 'wizard-device-id';
const TOKEN = 'wizard-token';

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

const CONFIG = {
	ServerName: '',
	UICulture: 'en-US',
	PreferredMetadataLanguage: 'en',
	MetadataCountryCode: 'US'
};

describe('client API — assistant de premier lancement', () => {
	it('lit et écrit /Startup/Configuration avec le même pipeline', async () => {
		let posted: unknown;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Startup/Configuration`, () => HttpResponse.json(CONFIG)),
			http.post(`${JELLYFIN_ORIGIN}/Startup/Configuration`, async ({ request }) => {
				posted = await request.json();
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client, traces } = createHarness();
		const configuration = await client.getStartupConfiguration();
		expect(configuration).toEqual(CONFIG);

		await client.updateStartupConfiguration({
			ServerName: 'Maison',
			UICulture: 'fr',
			PreferredMetadataLanguage: 'fr',
			MetadataCountryCode: 'BE'
		});

		expect(posted).toEqual({
			ServerName: 'Maison',
			UICulture: 'fr',
			PreferredMetadataLanguage: 'fr',
			MetadataCountryCode: 'BE'
		});
		expect(traces).toMatchObject([
			{ method: 'GET', path: '/Startup/Configuration', status: 200 },
			{ method: 'POST', path: '/Startup/Configuration', status: 204 }
		]);
	});

	it('lit le premier utilisateur et enregistre le compte administrateur', async () => {
		let posted: unknown;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Startup/User`, () => HttpResponse.json({ Name: 'root' })),
			http.post(`${JELLYFIN_ORIGIN}/Startup/User`, async ({ request }) => {
				posted = await request.json();
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client, traces } = createHarness();
		expect(await client.getStartupUser()).toEqual({ Name: 'root' });

		await client.updateStartupUser({ Name: 'thomas', Password: 'secret' });

		expect(posted).toEqual({ Name: 'thomas', Password: 'secret' });
		expect(traces).toMatchObject([
			{ method: 'GET', path: '/Startup/User', status: 200 },
			{ method: 'POST', path: '/Startup/User', status: 204 }
		]);
		// Le mot de passe ne doit jamais entrer dans la trace.
		expect(JSON.stringify(traces)).not.toContain('secret');
	});

	it('enregistre l’accès distant et termine l’assistant', async () => {
		const bodies: unknown[] = [];
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Startup/RemoteAccess`, async ({ request }) => {
				bodies.push(await request.json());
				return new HttpResponse(null, { status: 204 });
			}),
			http.post(`${JELLYFIN_ORIGIN}/Startup/Complete`, () => new HttpResponse(null, { status: 204 }))
		);

		const { client, traces } = createHarness();
		await client.setStartupRemoteAccess(false);
		await client.completeStartup();

		expect(bodies).toEqual([{ EnableRemoteAccess: false }]);
		expect(traces).toMatchObject([
			{ method: 'POST', path: '/Startup/RemoteAccess', status: 204 },
			{ method: 'POST', path: '/Startup/Complete', status: 204 }
		]);
	});

	it('lit les langues, cultures et pays de /Localization', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Localization/Options`, () =>
				HttpResponse.json([
					{ Name: 'English', Value: 'en-US' },
					{ Name: 'français', Value: 'fr' }
				])
			),
			http.get(`${JELLYFIN_ORIGIN}/Localization/Cultures`, () =>
				HttpResponse.json([
					{ DisplayName: 'English', TwoLetterISOLanguageName: 'en' },
					{ DisplayName: 'French', TwoLetterISOLanguageName: 'fr' }
				])
			),
			http.get(`${JELLYFIN_ORIGIN}/Localization/Countries`, () =>
				HttpResponse.json([
					{ DisplayName: 'Belgium', TwoLetterISORegionName: 'BE' },
					{ DisplayName: 'France', TwoLetterISORegionName: 'FR' }
				])
			)
		);

		const { client } = createHarness();
		expect((await client.getLocalizationOptions()).map((entry) => entry.Value)).toEqual([
			'en-US',
			'fr'
		]);
		expect((await client.getCultures()).map((entry) => entry.TwoLetterISOLanguageName)).toEqual([
			'en',
			'fr'
		]);
		expect((await client.getCountries()).map((entry) => entry.TwoLetterISORegionName)).toEqual([
			'BE',
			'FR'
		]);
	});

	it('liste et ajoute une médiathèque via /Library/VirtualFolders', async () => {
		let query: URLSearchParams | undefined;
		let body: unknown;
		let folders: unknown[] = [];

		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Library/VirtualFolders`, () =>
				HttpResponse.json(folders)
			),
			http.post(`${JELLYFIN_ORIGIN}/Library/VirtualFolders`, async ({ request }) => {
				const url = new URL(request.url);
				query = url.searchParams;
				body = await request.json();
				folders = [
					{
						Name: 'Films',
						CollectionType: 'movies',
						Locations: ['/media/Movies'],
						ItemId: 'library-id'
					}
				];
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client, traces } = createHarness();
		expect(await client.getVirtualFolders()).toEqual([]);

		await client.addVirtualFolder({
			name: 'Films',
			collectionType: 'movies',
			paths: ['/media/Movies'],
			refreshLibrary: true,
			options: { PreferredMetadataLanguage: 'fr' }
		});

		expect(query?.get('name')).toBe('Films');
		expect(query?.get('collectionType')).toBe('movies');
		expect(query?.getAll('paths')).toEqual(['/media/Movies']);
		expect(query?.get('refreshLibrary')).toBe('true');
		expect(body).toEqual({ LibraryOptions: { PreferredMetadataLanguage: 'fr' } });
		expect((await client.getVirtualFolders())[0]?.Name).toBe('Films');

		expect(traces).toMatchObject([
			{ method: 'GET', path: '/Library/VirtualFolders', status: 200 },
			{ method: 'POST', path: '/Library/VirtualFolders', status: 204 },
			{ method: 'GET', path: '/Library/VirtualFolders', status: 200 }
		]);
	});

	it('est appelable sans jeton (assistant non authentifié)', async () => {
		let authorization: string | null = null;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Startup/Configuration`, ({ request }) => {
				authorization = request.headers.get('authorization');
				return HttpResponse.json(CONFIG);
			})
		);

		const { client } = createHarness({ accessToken: undefined });
		expect((await client.getStartupConfiguration()).UICulture).toBe('en-US');

		// Le SDK présente le client mais sans jeton : accepté par le serveur pendant le wizard.
		expect(authorization ?? '').toContain('MediaBrowser');
		expect(authorization ?? '').toContain('Token=""');
	});
});

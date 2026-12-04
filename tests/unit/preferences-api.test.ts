import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import {
	createJellyfinApiClient,
	type ApiTraceEntry,
	type DisplayPreferencesDto,
	type UserConfiguration,
	type UserDto
} from '../../src/lib/api/index.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const USER_ID = 'b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5';

interface Harness {
	readonly client: ReturnType<typeof createJellyfinApiClient>;
	readonly traces: ApiTraceEntry[];
}

function createHarness(): Harness {
	const traces: ApiTraceEntry[] = [];
	const client = createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'preferences-token',
		deviceInfo: { id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 },
		trace: (entry) => traces.push(entry)
	});

	return { client, traces };
}

function displayPreferences(customPrefs: Record<string, string> = {}): DisplayPreferencesDto {
	return {
		Id: 'usersettings',
		Client: 'emby',
		SortBy: 'SortName',
		CustomPrefs: customPrefs
	} as DisplayPreferencesDto;
}

describe('client API — préférences utilisateur', () => {
	it('getDisplayPreferences vise /DisplayPreferences/usersettings avec userId et client=emby', async () => {
		let requestedUrl = '';
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/DisplayPreferences/usersettings`, ({ request }) => {
				requestedUrl = request.url;
				return HttpResponse.json(displayPreferences({ skipForwardLength: '30000' }));
			})
		);

		const { client, traces } = createHarness();
		const prefs = await client.getDisplayPreferences(USER_ID);

		const url = new URL(requestedUrl);
		expect(url.pathname).toBe('/DisplayPreferences/usersettings');
		expect(url.searchParams.get('userId')).toBe(USER_ID);
		expect(url.searchParams.get('client')).toBe('emby');
		expect(prefs.CustomPrefs).toEqual({ skipForwardLength: '30000' });
		expect(traces.at(-1)).toMatchObject({
			method: 'GET',
			path: '/DisplayPreferences/usersettings'
		});
	});

	it('updateDisplayPreferences envoie le DTO complet sur le même chemin', async () => {
		let body: unknown;
		let requestedUrl = '';
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/DisplayPreferences/usersettings`, async ({ request }) => {
				requestedUrl = request.url;
				body = await request.json();
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client } = createHarness();
		const dto = displayPreferences({ skipBackLength: '5000' });
		await client.updateDisplayPreferences(USER_ID, dto);

		const url = new URL(requestedUrl);
		expect(url.pathname).toBe('/DisplayPreferences/usersettings');
		expect(url.searchParams.get('userId')).toBe(USER_ID);
		expect(url.searchParams.get('client')).toBe('emby');
		expect(body).toMatchObject({ Id: 'usersettings', CustomPrefs: { skipBackLength: '5000' } });
	});

	it('updateUserConfiguration poste la configuration sur /Users/Configuration?userId=…', async () => {
		let body: unknown;
		let requestedUrl = '';
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Users/Configuration`, async ({ request }) => {
				requestedUrl = request.url;
				body = await request.json();
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client } = createHarness();
		const configuration: UserConfiguration = {
			AudioLanguagePreference: 'fre',
			SubtitleMode: 'Smart',
			OrderedViews: ['a', 'b']
		};
		await client.updateUserConfiguration(USER_ID, configuration);

		const url = new URL(requestedUrl);
		expect(url.pathname).toBe('/Users/Configuration');
		expect(url.searchParams.get('userId')).toBe(USER_ID);
		expect(body).toMatchObject(configuration);
	});

	it('getGroupingOptions appelle /UserViews/GroupingOptions?userId=…', async () => {
		let requestedUrl = '';
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/UserViews/GroupingOptions`, ({ request }) => {
				requestedUrl = request.url;
				return HttpResponse.json([{ Id: 'boxsets', Name: 'Collections' }]);
			})
		);

		const { client } = createHarness();
		const options = await client.getGroupingOptions(USER_ID);

		const url = new URL(requestedUrl);
		expect(url.pathname).toBe('/UserViews/GroupingOptions');
		expect(url.searchParams.get('userId')).toBe(USER_ID);
		expect(options).toEqual([{ Id: 'boxsets', Name: 'Collections' }]);
	});

	it('getEndpointInfo appelle /System/Endpoint', async () => {
		let path = '';
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/Endpoint`, ({ request }) => {
				path = new URL(request.url).pathname;
				return HttpResponse.json({ IsInNetwork: true });
			})
		);

		const { client } = createHarness();
		const info = await client.getEndpointInfo();

		expect(path).toBe('/System/Endpoint');
		expect(info.IsInNetwork).toBe(true);
	});

	it('getQuickConnectEnabled appelle /QuickConnect/Enabled', async () => {
		let path = '';
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/QuickConnect/Enabled`, ({ request }) => {
				path = new URL(request.url).pathname;
				return HttpResponse.json(true);
			})
		);

		const { client } = createHarness();
		expect(await client.getQuickConnectEnabled()).toBe(true);
		expect(path).toBe('/QuickConnect/Enabled');
	});

	it('le client expose getUser pour relire la configuration avant écriture', () => {
		const { client } = createHarness();
		expect(typeof client.getUser).toBe('function');
		expect(client.getUser(USER_ID)).toBeInstanceOf(Promise);
	});
});

const _typedUser: UserDto = { Id: USER_ID, Name: 'Camille' };
void _typedUser;

import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import { createJellyfinApiClient } from '#lib/api/index.js';
import { PluginsStore } from '#lib/dashboard/plugins/store.svelte.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const PLUGIN_ID = 'a629c0dafac54c7e931a7174223f14c8';
const DEVICE = { id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', name: 'Bun test' };

function client() {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'token',
		deviceInfo: DEVICE,
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

interface State {
	plugins: Array<Record<string, unknown>>;
	packages: Array<Record<string, unknown>>;
	repositories: Array<Record<string, unknown>>;
	pluginRequests: string[];
}

function serve(state: State): void {
	server.use(
		http.get(`${JELLYFIN_ORIGIN}/Plugins`, () => HttpResponse.json(state.plugins)),
		http.get(`${JELLYFIN_ORIGIN}/Packages`, () => HttpResponse.json(state.packages)),
		http.get(`${JELLYFIN_ORIGIN}/Plugins/ConfigurationPages`, () =>
			HttpResponse.json([{ Name: 'AudioDbPage', PluginId: PLUGIN_ID }])
		),
		http.get(`${JELLYFIN_ORIGIN}/Repositories`, () => HttpResponse.json(state.repositories)),
		http.post(`${JELLYFIN_ORIGIN}/Repositories`, async ({ request }) => {
			state.repositories = (await request.json()) as Array<Record<string, unknown>>;
			return new HttpResponse(null, { status: 204 });
		}),
		http.post(`${JELLYFIN_ORIGIN}/Packages/Installed/:name`, ({ request }) => {
			state.pluginRequests.push(`install ${new URL(request.url).search}`);
			return new HttpResponse(null, { status: 204 });
		}),
		http.delete(`${JELLYFIN_ORIGIN}/Plugins/:pluginId/:version`, ({ request }) => {
			state.pluginRequests.push(`uninstall ${new URL(request.url).pathname}`);
			return new HttpResponse(null, { status: 204 });
		}),
		http.post(`${JELLYFIN_ORIGIN}/Plugins/:pluginId/:version/:action`, ({ request }) => {
			state.pluginRequests.push(`action ${new URL(request.url).pathname}`);
			return new HttpResponse(null, { status: 204 });
		})
	);
}

function initialState(): State {
	return {
		plugins: [
			{
				Id: PLUGIN_ID,
				Name: 'AudioDb',
				Version: '1.0.0.0',
				Status: 'Active',
				CanUninstall: true
			}
		],
		packages: [
			{
				name: 'AudioDb',
				guid: PLUGIN_ID,
				category: 'Music',
				versions: [
					{ version: '1.0.1.0', repositoryUrl: 'https://repo.jellyfin.org/files/plugins/a' }
				]
			}
		],
		repositories: [
			{
				Name: 'Jellyfin Stable',
				Url: 'https://repo.jellyfin.org/files/plugins/manifest.json',
				Enabled: true
			}
		],
		pluginRequests: []
	};
}

describe('store des plugins', () => {
	it('charge installés, catalogue et pages de configuration', async () => {
		const state = initialState();
		serve(state);
		const store = new PluginsStore({ client: client() });

		await store.load();

		expect(store.pluginsStatus).toBe('ready');
		expect(store.catalogStatus).toBe('ready');
		expect(store.entries).toHaveLength(1);
		expect(store.entries[0]).toMatchObject({
			name: 'AudioDb',
			installedVersion: '1.0.0.0',
			updateAvailable: true,
			configurationPageName: 'AudioDbPage'
		});
	});

	it('reste utilisable quand le catalogue est hors ligne', async () => {
		const state = initialState();
		serve(state);
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Packages`, () => new HttpResponse(null, { status: 503 }))
		);
		const store = new PluginsStore({ client: client() });

		await store.load();

		expect(store.pluginsStatus).toBe('ready');
		expect(store.catalogStatus).toBe('error');
		expect(store.entries.map((entry) => entry.name)).toEqual(['AudioDb']);
	});

	it('signale l’échec de la liste installée séparément', async () => {
		const state = initialState();
		serve(state);
		server.use(http.get(`${JELLYFIN_ORIGIN}/Plugins`, () => new HttpResponse(null, { status: 500 })));
		const store = new PluginsStore({ client: client() });

		await store.load();

		expect(store.pluginsStatus).toBe('error');
		expect(store.entries).toEqual([]);
	});

	it('installe la dernière version puis recharge l’état', async () => {
		const state = initialState();
		serve(state);
		const store = new PluginsStore({ client: client() });
		await store.load();

		expect(await store.install(store.entries[0])).toBe(true);
		expect(state.pluginRequests).toEqual([
			'install ?assemblyGuid=a629c0dafac54c7e931a7174223f14c8&version=1.0.1.0&repositoryUrl=https%3A%2F%2Frepo.jellyfin.org%2Ffiles%2Fplugins%2Fa'
		]);
	});

	it('désinstalle la version installée', async () => {
		const state = initialState();
		serve(state);
		const store = new PluginsStore({ client: client() });
		await store.load();

		expect(await store.uninstall(store.entries[0])).toBe(true);
		expect(state.pluginRequests).toEqual([`uninstall /Plugins/${PLUGIN_ID}/1.0.0.0`]);
	});

	it('active et désactive un plugin installé', async () => {
		const state = initialState();
		serve(state);
		const store = new PluginsStore({ client: client() });
		await store.load();

		expect(await store.setEnabled(store.entries[0], false)).toBe(true);
		expect(await store.setEnabled(store.entries[0], true)).toBe(true);
		expect(state.pluginRequests).toEqual([
			`action /Plugins/${PLUGIN_ID}/1.0.0.0/Disable`,
			`action /Plugins/${PLUGIN_ID}/1.0.0.0/Enable`
		]);
	});

	it('refuse un dépôt invalide ou dupliqué sans requête réseau', async () => {
		const state = initialState();
		serve(state);
		const store = new PluginsStore({ client: client() });
		await store.load();

		expect(await store.addRepository('Test', 'pas-une-url')).toBe('invalid');
		expect(await store.addRepository('', 'https://example.test/manifest.json')).toBe('missing-name');
		expect(await store.addRepository('Doublon', 'https://repo.jellyfin.org/files/plugins/manifest.json')).toBe(
			'duplicate'
		);
		expect(state.repositories).toHaveLength(1);
	});

	it('ajoute puis supprime un dépôt en envoyant la liste complète', async () => {
		const state = initialState();
		serve(state);
		const store = new PluginsStore({ client: client() });
		await store.load();

		expect(await store.addRepository('Test', 'https://example.test/manifest.json')).toBe('ok');
		expect(state.repositories).toHaveLength(2);

		expect(await store.removeRepository('https://example.test/manifest.json')).toBe(true);
		expect(state.repositories).toHaveLength(1);
		expect(state.repositories[0]).toMatchObject({ Name: 'Jellyfin Stable' });
	});
});

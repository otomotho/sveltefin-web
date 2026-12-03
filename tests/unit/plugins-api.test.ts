import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';
import type { PackageInfo } from '@jellyfin/sdk/lib/generated-client/models/package-info';
import type { PluginInfo } from '@jellyfin/sdk/lib/generated-client/models/plugin-info';
import type { RepositoryInfo } from '@jellyfin/sdk/lib/generated-client/models/repository-info';
import type { ApiRequestError, ApiTraceEntry } from '../../src/lib/api/index.js';
import { createJellyfinApiClient } from '../../src/lib/api/index.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const PLUGIN_ID = 'a629c0dafac54c7e931a7174223f14c8';
const DEVICE = { id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', name: 'Bun test' };

const plugin: PluginInfo = {
	Id: PLUGIN_ID,
	Name: 'AudioDb',
	Version: '1.0.0.0',
	Status: 'Active',
	CanUninstall: true
};

const pkg: PackageInfo = {
	name: 'AudioDb',
	guid: PLUGIN_ID,
	versions: [{ version: '1.0.1.0', repositoryUrl: 'https://repo.jellyfin.org/files/plugins/a' }]
};

const repository: RepositoryInfo = {
	Name: 'Jellyfin Stable',
	Url: 'https://repo.jellyfin.org/files/plugins/manifest.json',
	Enabled: true
};

function createHarness() {
	const traces: ApiTraceEntry[] = [];
	const client = createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'token',
		deviceInfo: DEVICE,
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 },
		trace: (entry) => traces.push(entry)
	});
	return { client, traces };
}

async function captureError(promise: Promise<unknown>): Promise<ApiRequestError> {
	try {
		await promise;
	} catch (caught) {
		return caught as ApiRequestError;
	}
	throw new Error('La requête devait échouer mais elle a réussi.');
}

describe('client API — plugins et paquets', () => {
	it('liste les plugins installés et trace GET /Plugins', async () => {
		server.use(http.get(`${JELLYFIN_ORIGIN}/Plugins`, () => HttpResponse.json([plugin])));

		const { client, traces } = createHarness();
		const plugins = await client.getPlugins();

		expect(plugins).toEqual([plugin]);
		expect(traces).toEqual([
			expect.objectContaining({ method: 'GET', path: '/Plugins', query: {}, status: 200 })
		]);
	});

	it('liste le catalogue et une fiche de paquet', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Packages`, () => HttpResponse.json([pkg])),
			http.get(`${JELLYFIN_ORIGIN}/Packages/:name`, () => HttpResponse.json(pkg))
		);

		const { client } = createHarness();
		expect(await client.getPackages()).toEqual([pkg]);
		expect(await client.getPackageInfo({ name: 'AudioDb', assemblyGuid: PLUGIN_ID })).toEqual(pkg);
	});

	it('installe une version précise avec les paramètres exacts du dépôt', async () => {
		let query: URLSearchParams | undefined;
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Packages/Installed/:name`, ({ request }) => {
				query = new URL(request.url).searchParams;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client, traces } = createHarness();
		await client.installPackage({
			name: 'AudioDb',
			assemblyGuid: PLUGIN_ID,
			version: '1.0.1.0',
			repositoryUrl: 'https://repo.jellyfin.org/files/plugins/a'
		});

		expect(query?.get('assemblyGuid')).toBe(PLUGIN_ID);
		expect(query?.get('version')).toBe('1.0.1.0');
		expect(query?.get('repositoryUrl')).toBe('https://repo.jellyfin.org/files/plugins/a');
		expect(traces[0]).toMatchObject({
			method: 'POST',
			path: '/Packages/Installed/AudioDb',
			status: 204
		});
	});

	it('désinstalle une version donnée', async () => {
		let method: string | undefined;
		server.use(
			http.delete(`${JELLYFIN_ORIGIN}/Plugins/:pluginId/:version`, ({ request }) => {
				method = request.method;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client, traces } = createHarness();
		await client.uninstallPlugin(PLUGIN_ID, '1.0.0.0');

		expect(method).toBe('DELETE');
		expect(traces[0]).toMatchObject({
			method: 'DELETE',
			path: `/Plugins/${PLUGIN_ID}/1.0.0.0`,
			status: 204
		});
	});

	it('active et désactive un plugin', async () => {
		const calls: string[] = [];
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Plugins/:pluginId/:version/Enable`, ({ request }) => {
				calls.push(new URL(request.url).pathname);
				return new HttpResponse(null, { status: 204 });
			}),
			http.post(`${JELLYFIN_ORIGIN}/Plugins/:pluginId/:version/Disable`, ({ request }) => {
				calls.push(new URL(request.url).pathname);
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client } = createHarness();
		await client.enablePlugin(PLUGIN_ID, '1.0.0.0');
		await client.disablePlugin(PLUGIN_ID, '1.0.0.0');

		expect(calls).toEqual([
			`/Plugins/${PLUGIN_ID}/1.0.0.0/Enable`,
			`/Plugins/${PLUGIN_ID}/1.0.0.0/Disable`
		]);
	});

	it('un plugin inconnu produit une erreur `notFound`', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Packages/:name`, () => new HttpResponse(null, { status: 404 }))
		);

		const { client } = createHarness();
		const error = await captureError(client.getPackageInfo({ name: 'Inconnu' }));

		expect(error.kind).toBe('notFound');
		expect(error.status).toBe(404);
	});

	it('lit et remplace les dépôts (POST de la liste complète)', async () => {
		let body: unknown;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Repositories`, () => HttpResponse.json([repository])),
			http.post(`${JELLYFIN_ORIGIN}/Repositories`, async ({ request }) => {
				body = await request.json();
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client, traces } = createHarness();
		expect(await client.getRepositories()).toEqual([repository]);
		await client.setRepositories([repository]);

		expect(body).toEqual([repository]);
		expect(traces[1]).toMatchObject({
			method: 'POST',
			path: '/Repositories',
			query: {},
			status: 204
		});
	});

	it('liste les pages de configuration', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Plugins/ConfigurationPages`, () =>
				HttpResponse.json([{ Name: 'AudioDbPage', PluginId: PLUGIN_ID }])
			)
		);

		const { client, traces } = createHarness();
		const pages = await client.getConfigurationPages();

		expect(pages).toHaveLength(1);
		expect(traces[0].path).toBe('/Plugins/ConfigurationPages');
	});
});

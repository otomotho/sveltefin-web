import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import {
	createJellyfinApiClient,
	type ApiTraceEntry,
	type CreateApiClientOptions
} from '#lib/api/index.js';
import type { ServerConfiguration } from '@jellyfin/sdk/lib/generated-client/models/server-configuration';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const DEVICE_ID = 'libraries-api-device';
const TOKEN = 'libraries-api-token';

const CONFIGURATION: ServerConfiguration = {
	ServerName: 'guinness',
	UICulture: 'fr',
	PreferredMetadataLanguage: 'fr',
	MetadataCountryCode: 'BE',
	DummyChapterDuration: 0,
	ChapterImageResolution: 'MatchSource',
	EnableFolderView: true,
	DisplaySpecialsWithinSeasons: true,
	EnableGroupingMoviesIntoCollections: false,
	EnableGroupingShowsIntoCollections: false,
	EnableExternalContentInSuggestions: true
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

describe('client API — configuration des médiathèques', () => {
	it('lit et écrit la configuration serveur sans perdre les champs inconnus', async () => {
		let posted: unknown;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/Configuration`, () =>
				HttpResponse.json(CONFIGURATION)
			),
			http.post(`${JELLYFIN_ORIGIN}/System/Configuration`, async ({ request }) => {
				posted = await request.json();
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client, traces } = createHarness();
		const configuration = await client.getConfiguration();
		expect(configuration).toEqual(CONFIGURATION);

		await client.updateConfiguration({ ...configuration, DummyChapterDuration: 5 });

		expect(posted).toMatchObject({
			ServerName: 'guinness',
			DummyChapterDuration: 5,
			EnableFolderView: true
		});
		expect(traces).toMatchObject([
			{ method: 'GET', path: '/System/Configuration', status: 200 },
			{ method: 'POST', path: '/System/Configuration', status: 204 }
		]);
	});

	it('lit et écrit une configuration nommée (métadonnées, NFO)', async () => {
		let posted: unknown;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/Configuration/metadata`, () =>
				HttpResponse.json({ UseFileCreationTimeForDateAdded: true })
			),
			http.post(`${JELLYFIN_ORIGIN}/System/Configuration/metadata`, async ({ request }) => {
				posted = await request.json();
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client, traces } = createHarness();
		const named = await client.getNamedConfiguration<Record<string, unknown>>('metadata');
		expect(named).toEqual({ UseFileCreationTimeForDateAdded: true });

		await client.updateNamedConfiguration('metadata', {
			UseFileCreationTimeForDateAdded: false
		});

		expect(posted).toEqual({ UseFileCreationTimeForDateAdded: false });
		expect(traces).toMatchObject([
			{ method: 'GET', path: '/System/Configuration/metadata', status: 200 },
			{ method: 'POST', path: '/System/Configuration/metadata', status: 204 }
		]);
	});

	it('supprime une médiathèque avec refreshLibrary', async () => {
		let query: URLSearchParams | undefined;
		server.use(
			http.delete(`${JELLYFIN_ORIGIN}/Library/VirtualFolders`, ({ request }) => {
				query = new URL(request.url).searchParams;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client, traces } = createHarness();
		await client.removeVirtualFolder({ name: 'Films', refreshLibrary: true });

		expect(query?.get('name')).toBe('Films');
		expect(query?.get('refreshLibrary')).toBe('true');
		expect(traces).toMatchObject([
			{
				method: 'DELETE',
				path: '/Library/VirtualFolders',
				query: { name: 'Films', refreshLibrary: 'true' },
				status: 204
			}
		]);
	});

	it('renomme une médiathèque avec l’ancien et le nouveau nom', async () => {
		let query: URLSearchParams | undefined;
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Library/VirtualFolders/Name`, ({ request }) => {
				query = new URL(request.url).searchParams;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client, traces } = createHarness();
		await client.renameVirtualFolder({
			name: 'Films',
			newName: 'Cinéma',
			refreshLibrary: true
		});

		expect(query?.get('name')).toBe('Films');
		expect(query?.get('newName')).toBe('Cinéma');
		expect(query?.get('refreshLibrary')).toBe('true');
		expect(traces).toMatchObject([
			{ method: 'POST', path: '/Library/VirtualFolders/Name', status: 204 }
		]);
	});

	it('scanne une bibliothèque en mode Default, comme la référence', async () => {
		let query: URLSearchParams | undefined;
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Items/item-1/Refresh`, ({ request }) => {
				query = new URL(request.url).searchParams;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client, traces } = createHarness();
		await client.scanLibrary('item-1');

		expect(query?.get('metadataRefreshMode')).toBe('Default');
		expect(query?.get('imageRefreshMode')).toBe('Default');
		expect(traces).toMatchObject([
			{ method: 'POST', path: '/Items/item-1/Refresh', status: 204 }
		]);
	});

	it('ajoute une médiathèque avec ses chemins et ses options', async () => {
		let query: URLSearchParams | undefined;
		let posted: unknown;
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Library/VirtualFolders`, async ({ request }) => {
				query = new URL(request.url).searchParams;
				posted = await request.json();
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client, traces } = createHarness();
		await client.addVirtualFolder({
			name: 'Films',
			collectionType: 'movies',
			paths: ['/media/films'],
			refreshLibrary: true,
			options: {}
		});

		expect(query?.getAll('paths')).toEqual(['/media/films']);
		expect(query?.get('name')).toBe('Films');
		expect(query?.get('collectionType')).toBe('movies');
		expect(query?.get('refreshLibrary')).toBe('true');
		expect(posted).toEqual({ LibraryOptions: {} });
		expect(traces).toMatchObject([
			{ method: 'POST', path: '/Library/VirtualFolders', status: 204 }
		]);
	});
});

describe('client API — éditeur de médiathèque', () => {
	it('lit les options disponibles pour un type de contenu', async () => {
		let query: URLSearchParams | undefined;
		const result = {
			MetadataSavers: [{ Name: 'Nfo' }],
			MetadataReaders: [{ Name: 'Local' }],
			SubtitleFetchers: [{ Name: 'OpenSubtitles' }],
			LyricFetchers: [],
			MediaSegmentProviders: [],
			TypeOptions: [{ Type: 'Movie', MetadataFetchers: [{ Name: 'Tmdb' }] }]
		};
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Libraries/AvailableOptions`, ({ request }) => {
				query = new URL(request.url).searchParams;
				return HttpResponse.json(result);
			})
		);

		const { client, traces } = createHarness();
		const options = await client.getLibraryOptionsInfo('movies', false);

		expect(options).toEqual(result);
		expect(query?.get('libraryContentType')).toBe('movies');
		expect(query?.get('isNewLibrary')).toBe('false');
		expect(traces).toMatchObject([
			{
				method: 'GET',
				path: '/Libraries/AvailableOptions',
				query: { libraryContentType: 'movies', isNewLibrary: 'false' },
				status: 200
			}
		]);
	});

	it('enregistre les options complètes d’une médiathèque', async () => {
		let posted: unknown;
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Library/VirtualFolders/LibraryOptions`, async ({ request }) => {
				posted = await request.json();
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client, traces } = createHarness();
		await client.updateVirtualFolderOptions({
			itemId: 'folder-1',
			options: { Enabled: true, SeasonZeroDisplayName: 'Spéciaux' }
		});

		expect(posted).toEqual({
			Id: 'folder-1',
			LibraryOptions: { Enabled: true, SeasonZeroDisplayName: 'Spéciaux' }
		});
		expect(traces).toMatchObject([
			{ method: 'POST', path: '/Library/VirtualFolders/LibraryOptions', status: 204 }
		]);
	});

	it('ajoute un chemin média avec refreshLibrary', async () => {
		let query: URLSearchParams | undefined;
		let posted: unknown;
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Library/VirtualFolders/Paths`, async ({ request }) => {
				query = new URL(request.url).searchParams;
				posted = await request.json();
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client, traces } = createHarness();
		await client.addMediaPath({ name: 'Films', path: '/media/films', refreshLibrary: true });

		expect(query?.get('refreshLibrary')).toBe('true');
		expect(posted).toEqual({ Name: 'Films', Path: '/media/films' });
		expect(traces).toMatchObject([
			{
				method: 'POST',
				path: '/Library/VirtualFolders/Paths',
				query: { refreshLibrary: 'true' },
				status: 204
			}
		]);
	});

	it('retire un chemin média avec nom, chemin et refreshLibrary', async () => {
		let query: URLSearchParams | undefined;
		server.use(
			http.delete(`${JELLYFIN_ORIGIN}/Library/VirtualFolders/Paths`, ({ request }) => {
				query = new URL(request.url).searchParams;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client, traces } = createHarness();
		await client.removeMediaPath({ name: 'Films', path: '/media/films', refreshLibrary: false });

		expect(query?.get('name')).toBe('Films');
		expect(query?.get('path')).toBe('/media/films');
		expect(query?.get('refreshLibrary')).toBe('false');
		expect(traces).toMatchObject([
			{ method: 'DELETE', path: '/Library/VirtualFolders/Paths', status: 204 }
		]);
	});

	it('scanne en mode partiel (métadonnées manquantes) et complet', async () => {
		const queries: URLSearchParams[] = [];
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Items/folder-1/Refresh`, ({ request }) => {
				queries.push(new URL(request.url).searchParams);
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client } = createHarness();
		await client.scanLibrary('folder-1', { mode: 'missing' });
		await client.scanLibrary('folder-1', { mode: 'all', replaceAllImages: true });

		expect(queries[0]?.get('metadataRefreshMode')).toBe('FullRefresh');
		expect(queries[0]?.get('imageRefreshMode')).toBe('FullRefresh');
		expect(queries[0]?.get('replaceAllMetadata')).toBe('false');
		expect(queries[0]?.get('replaceAllImages')).toBe('false');

		expect(queries[1]?.get('metadataRefreshMode')).toBe('FullRefresh');
		expect(queries[1]?.get('replaceAllMetadata')).toBe('true');
		expect(queries[1]?.get('replaceAllImages')).toBe('true');
	});
});

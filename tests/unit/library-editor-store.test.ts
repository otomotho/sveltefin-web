import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import {
	createJellyfinApiClient,
	type CollectionTypeOptions,
	type LibraryOptionsResultDto
} from '#lib/api/index.js';
import {
	createLibraryEditorStore,
	type LibraryEditorTimer
} from '#lib/dashboard/libraries/index.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

function makeClient() {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'library-editor-token',
		clientInfo: { name: 'sveltefin-web', version: '0.0.0-test' },
		deviceInfo: { id: 'library-editor-device', name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

interface Folder {
	Name: string;
	CollectionType: CollectionTypeOptions;
	Locations: string[];
	ItemId: string;
	LibraryOptions: Record<string, unknown>;
	RefreshProgress?: number | null;
	RefreshStatus?: string | null;
}

function makeFolder(overrides: Partial<Folder> = {}): Folder {
	return {
		Name: 'Films',
		CollectionType: 'movies',
		Locations: ['/media/films'],
		ItemId: 'folder-1',
		LibraryOptions: {
			Enabled: true,
			SeasonZeroDisplayName: 'Specials',
			AutomaticRefreshIntervalDays: 0,
			PreferredMetadataLanguage: 'fr',
			MetadataCountryCode: 'BE',
			TypeOptions: [{ Type: 'Movie', MetadataFetchers: ['Tmdb'] }]
		},
		RefreshStatus: 'Idle',
		RefreshProgress: null,
		...overrides
	};
}

const AVAILABLE: LibraryOptionsResultDto = {
	MetadataSavers: [{ Name: 'Nfo' }],
	MetadataReaders: [{ Name: 'Local' }],
	SubtitleFetchers: [{ Name: 'OpenSubtitles' }],
	LyricFetchers: [],
	MediaSegmentProviders: [],
	TypeOptions: [
		{
			Type: 'Movie',
			MetadataFetchers: [{ Name: 'Tmdb' }],
			ImageFetchers: [{ Name: 'Tmdb' }],
			SupportedImageTypes: ['Primary']
		}
	]
};

function useLibrariesHandlers(folders: Folder[], available: LibraryOptionsResultDto = AVAILABLE) {
	server.use(
		http.get(`${JELLYFIN_ORIGIN}/Library/VirtualFolders`, () => HttpResponse.json(folders)),
		http.get(`${JELLYFIN_ORIGIN}/Libraries/AvailableOptions`, () =>
			HttpResponse.json(available)
		),
		http.get(`${JELLYFIN_ORIGIN}/Localization/Cultures`, () =>
			HttpResponse.json([{ DisplayName: 'Français', TwoLetterISOLanguageName: 'fr' }])
		),
		http.get(`${JELLYFIN_ORIGIN}/Localization/Countries`, () =>
			HttpResponse.json([{ DisplayName: 'Belgique', TwoLetterISORegionName: 'BE' }])
		)
	);
}

function manualTimer(): LibraryEditorTimer & { fire: () => void; pending: () => boolean } {
	let callback: (() => void) | null = null;
	return {
		set(next) {
			callback = next;
			return 1;
		},
		clear() {
			callback = null;
		},
		fire() {
			const next = callback;
			callback = null;
			next?.();
		},
		pending() {
			return callback !== null;
		}
	};
}

describe('éditeur de médiathèque — chargement', () => {
	it('charge la bibliothèque, ses options, ses capacités et les langues', async () => {
		const folders = [makeFolder()];
		useLibrariesHandlers(folders);

		const store = createLibraryEditorStore({ client: makeClient(), library: makeFolder() });
		expect(store.status).toBe('idle');

		await store.load();

		expect(store.status).toBe('ready');
		expect(store.library?.Name).toBe('Films');
		expect(store.paths).toEqual(['/media/films']);
		expect(store.settings?.seasonZeroDisplayName).toBe('Specials');
		expect(store.available?.TypeOptions?.[0]?.Type).toBe('Movie');
		expect(store.capabilities).toEqual({
			hasMetadataFetchers: true,
			hasImageFetchers: true,
			hasSubtitleFetchers: true
		});
		expect(store.languages).toHaveLength(1);
		expect(store.countries).toHaveLength(1);
	});

	it('passe en erreur si les réglages ne se chargent pas', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Library/VirtualFolders`, () =>
				new HttpResponse(null, { status: 500 })
			)
		);

		const store = createLibraryEditorStore({ client: makeClient(), library: makeFolder() });
		await store.load();

		expect(store.status).toBe('error');
		expect(store.error).not.toBeNull();
	});
});

describe('éditeur de médiathèque — chemins', () => {
	it('refuse un chemin invalide sans appel réseau', async () => {
		let pathCalls = 0;
		const folders = [makeFolder()];
		useLibrariesHandlers(folders);
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Library/VirtualFolders/Paths`, () => {
				pathCalls += 1;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const store = createLibraryEditorStore({ client: makeClient(), library: makeFolder() });
		await store.load();

		expect(await store.addPath('media/films')).toEqual({ ok: false, reason: 'absolute' });
		expect(await store.addPath('/media/films')).toEqual({ ok: false, reason: 'duplicate' });
		expect(await store.addPath('   ')).toEqual({ ok: false, reason: 'empty' });
		expect(pathCalls).toBe(0);
	});

	it('ajoute un chemin valide avec refreshLibrary puis recharge les chemins', async () => {
		const folders = [makeFolder()];
		let query: URLSearchParams | undefined;
		let posted: unknown;
		useLibrariesHandlers(folders);
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Library/VirtualFolders/Paths`, async ({ request }) => {
				query = new URL(request.url).searchParams;
				posted = await request.json();
				folders[0]!.Locations = ['/media/films', '/media/extra'];
				return new HttpResponse(null, { status: 204 });
			})
		);

		const store = createLibraryEditorStore({ client: makeClient(), library: makeFolder() });
		await store.load();

		expect(await store.addPath(' /media/extra ')).toEqual({ ok: true });
		expect(query?.get('refreshLibrary')).toBe('true');
		expect(posted).toEqual({ Name: 'Films', Path: '/media/extra' });
		expect(store.paths).toEqual(['/media/films', '/media/extra']);
	});

	it('retire un chemin avec son nom et le chemin exact', async () => {
		const folders = [makeFolder({ Locations: ['/media/films', '/media/extra'] })];
		let query: URLSearchParams | undefined;
		useLibrariesHandlers(folders);
		server.use(
			http.delete(`${JELLYFIN_ORIGIN}/Library/VirtualFolders/Paths`, ({ request }) => {
				query = new URL(request.url).searchParams;
				folders[0]!.Locations = ['/media/films'];
				return new HttpResponse(null, { status: 204 });
			})
		);

		const store = createLibraryEditorStore({ client: makeClient(), library: makeFolder() });
		await store.load();

		expect(await store.removePath('/media/extra')).toBe(true);
		expect(query?.get('name')).toBe('Films');
		expect(query?.get('path')).toBe('/media/extra');
		expect(store.paths).toEqual(['/media/films']);
	});
});

describe('éditeur de médiathèque — enregistrement', () => {
	it('refuse des réglages invalides avant tout appel réseau', async () => {
		let saves = 0;
		const folders = [makeFolder({ CollectionType: 'tvshows' })];
		useLibrariesHandlers(folders);
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Library/VirtualFolders/LibraryOptions`, () => {
				saves += 1;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const store = createLibraryEditorStore({ client: makeClient(), library: makeFolder() });
		await store.load();

		const result = await store.save({
			...store.settings!,
			seasonZeroDisplayName: '   '
		});

		expect(result).toEqual({
			ok: false,
			fieldErrors: { seasonZeroDisplayName: true }
		});
		expect(saves).toBe(0);
	});

	it('enregistre les options complètes en conservant les champs inconnus', async () => {
		const folders = [makeFolder()];
		let posted: unknown;
		useLibrariesHandlers(folders);
		server.use(
			http.post(
				`${JELLYFIN_ORIGIN}/Library/VirtualFolders/LibraryOptions`,
				async ({ request }) => {
					posted = await request.json();
					return new HttpResponse(null, { status: 204 });
				}
			)
		);

		const store = createLibraryEditorStore({ client: makeClient(), library: makeFolder() });
		await store.load();

		const result = await store.save({
			...store.settings!,
			enableRealtimeMonitor: true,
			seasonZeroDisplayName: ' Spéciaux '
		});

		expect(result).toEqual({ ok: true });
		expect(posted).toMatchObject({
			Id: 'folder-1',
			LibraryOptions: {
				Enabled: true,
				EnableRealtimeMonitor: true,
				SeasonZeroDisplayName: 'Spéciaux',
				TypeOptions: [{ Type: 'Movie', MetadataFetchers: ['Tmdb'] }]
			}
		});
	});
});

describe('éditeur de médiathèque — scan et annulation', () => {
	it('lance un scan partiel et suit la progression jusqu’à Idle', async () => {
		const timer = manualTimer();
		const folders = [makeFolder()];
		let scanQuery: URLSearchParams | undefined;
		useLibrariesHandlers(folders);
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Items/folder-1/Refresh`, ({ request }) => {
				scanQuery = new URL(request.url).searchParams;
				folders[0]!.RefreshStatus = 'Queued';
				folders[0]!.RefreshProgress = 0;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const store = createLibraryEditorStore({
			client: makeClient(),
			library: makeFolder(),
			timer,
			pollMs: 50
		});
		await store.load();

		expect(await store.scan('missing')).toBe(true);
		expect(scanQuery?.get('metadataRefreshMode')).toBe('FullRefresh');
		expect(scanQuery?.get('replaceAllMetadata')).toBe('false');
		expect(store.scanState).toBe('running');
		expect(store.scanProgress).toBe(0);
		expect(timer.pending()).toBe(true);

		folders[0]!.RefreshStatus = 'Active';
		folders[0]!.RefreshProgress = 42;
		timer.fire();
		await Bun.sleep(0);
		expect(store.scanProgress).toBe(42);
		expect(store.scanState).toBe('running');

		folders[0]!.RefreshStatus = 'Idle';
		folders[0]!.RefreshProgress = null;
		timer.fire();
		await Bun.sleep(0);

		expect(store.scanState).toBe('idle');
		expect(store.scanProgress).toBeNull();
		expect(store.lastScanOutcome).toBe('completed');
		expect(timer.pending()).toBe(false);
	});

	it('annule le scan via la tâche RefreshLibrary et revient à un état propre', async () => {
		const timer = manualTimer();
		const folders = [makeFolder({ RefreshStatus: 'Active', RefreshProgress: 30 })];
		let stopped = '';
		useLibrariesHandlers(folders);
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Items/folder-1/Refresh`, () =>
				new HttpResponse(null, { status: 204 })
			),
			http.get(`${JELLYFIN_ORIGIN}/ScheduledTasks`, () =>
				HttpResponse.json([
					{
						Id: 'task-refresh',
						Key: 'RefreshLibrary',
						Name: 'Scan Media Library',
						State: 'Running',
						CurrentProgressPercentage: 30
					}
				])
			),
			http.delete(`${JELLYFIN_ORIGIN}/ScheduledTasks/Running/task-refresh`, () => {
				stopped = 'task-refresh';
				return new HttpResponse(null, { status: 204 });
			})
		);

		const store = createLibraryEditorStore({
			client: makeClient(),
			library: makeFolder(),
			timer,
			pollMs: 50
		});
		await store.load();
		await store.scan('default');

		expect(store.scanState).toBe('running');
		expect(await store.cancelScan()).toBe(true);
		expect(stopped).toBe('task-refresh');
		expect(store.scanState).toBe('cancelling');

		folders[0]!.RefreshStatus = 'Idle';
		folders[0]!.RefreshProgress = null;
		timer.fire();
		await Bun.sleep(0);

		expect(store.scanState).toBe('idle');
		expect(store.scanProgress).toBeNull();
		expect(store.lastScanOutcome).toBe('cancelled');
		expect(timer.pending()).toBe(false);
	});

	it('nettoie le timer à la destruction', async () => {
		const timer = manualTimer();
		const folders = [makeFolder({ RefreshStatus: 'Active', RefreshProgress: 10 })];
		useLibrariesHandlers(folders);
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Items/folder-1/Refresh`, () =>
				new HttpResponse(null, { status: 204 })
			)
		);

		const store = createLibraryEditorStore({
			client: makeClient(),
			library: makeFolder(),
			timer,
			pollMs: 50
		});
		await store.load();
		await store.scan('default');
		expect(timer.pending()).toBe(true);

		store.destroy();
		expect(timer.pending()).toBe(false);
	});
});

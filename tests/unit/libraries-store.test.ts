import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import { createJellyfinApiClient } from '#lib/api/index.js';
import {
	createLibrariesStore,
	validateLibraryDraft
} from '#lib/dashboard/libraries/index.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const TOKEN = 'libraries-store-token';

function makeClient() {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: TOKEN,
		clientInfo: { name: 'sveltefin-web', version: '0.0.0-test' },
		deviceInfo: { id: 'libraries-store-device', name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

const FOLDER = {
	Name: 'Films',
	CollectionType: 'movies',
	Locations: ['/media/films'],
	ItemId: 'folder-1',
	PrimaryImageItemId: null
};

const SERIES = {
	Name: 'Séries',
	CollectionType: 'tvshows',
	Locations: ['/media/series'],
	ItemId: 'folder-2'
};

describe('validation du formulaire d’ajout', () => {
	it('exige un nom et un chemin', () => {
		expect(validateLibraryDraft({ name: '', collectionType: 'movies', path: '' })).toEqual({
			name: true,
			path: true
		});
		expect(validateLibraryDraft({ name: '  ', collectionType: 'movies', path: '/x' })).toEqual({
			name: true
		});
		expect(validateLibraryDraft({ name: 'Films', collectionType: 'movies', path: '  ' })).toEqual({
			path: true
		});
		expect(validateLibraryDraft({ name: 'Films', collectionType: '', path: '/media/films' })).toEqual(
			{}
		);
	});
});

describe('store des médiathèques', () => {
	it('charge la liste puis expose l’état vide', async () => {
		let folders: unknown[] = [];
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Library/VirtualFolders`, () =>
				HttpResponse.json(folders)
			)
		);

		const store = createLibrariesStore({ client: makeClient() });
		expect(store.status).toBe('idle');

		await store.load();
		expect(store.status).toBe('ready');
		expect(store.items).toEqual([]);

		folders = [FOLDER, SERIES];
		await store.load();
		expect(store.items.map((item) => item.Name)).toEqual(['Films', 'Séries']);
	});

	it('passe en erreur quand la liste ne se charge pas', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Library/VirtualFolders`, () =>
				new HttpResponse(null, { status: 500 })
			)
		);

		const store = createLibrariesStore({ client: makeClient() });
		await store.load();

		expect(store.status).toBe('error');
		expect(store.error).not.toBeNull();
	});

	it('refuse un brouillon invalide sans aucun appel réseau', async () => {
		const store = createLibrariesStore({ client: makeClient() });

		const result = await store.add({ name: '', collectionType: 'movies', path: '' });

		expect(result).toEqual({ ok: false, fieldErrors: { name: true, path: true } });
		// `onUnhandledRequest: 'error'` : le moindre appel aurait fait échouer le test.
		expect(store.items).toEqual([]);
	});

	it('ajoute puis recharge la liste', async () => {
		let folders: unknown[] = [FOLDER];
		let query: URLSearchParams | undefined;
		let posted: unknown;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Library/VirtualFolders`, () =>
				HttpResponse.json(folders)
			),
			http.post(`${JELLYFIN_ORIGIN}/Library/VirtualFolders`, async ({ request }) => {
				query = new URL(request.url).searchParams;
				posted = await request.json();
				folders = [FOLDER, SERIES];
				return new HttpResponse(null, { status: 204 });
			})
		);

		const store = createLibrariesStore({ client: makeClient() });
		await store.load();
		const result = await store.add({
			name: '  Séries  ',
			collectionType: 'tvshows',
			path: ' /media/series '
		});

		expect(result).toEqual({ ok: true });
		expect(query?.get('name')).toBe('Séries');
		expect(query?.get('collectionType')).toBe('tvshows');
		expect(query?.getAll('paths')).toEqual(['/media/series']);
		expect(query?.get('refreshLibrary')).toBe('true');
		expect(posted).toEqual({ LibraryOptions: {} });
		expect(store.items.map((item) => item.Name)).toEqual(['Films', 'Séries']);
	});

	it('supprime une médiathèque confirmée puis recharge la liste', async () => {
		let folders = [FOLDER, SERIES];
		let query: URLSearchParams | undefined;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Library/VirtualFolders`, () =>
				HttpResponse.json(folders)
			),
			http.delete(`${JELLYFIN_ORIGIN}/Library/VirtualFolders`, ({ request }) => {
				query = new URL(request.url).searchParams;
				folders = [SERIES];
				return new HttpResponse(null, { status: 204 });
			})
		);

		const store = createLibrariesStore({ client: makeClient() });
		await store.load();
		const removed = await store.remove('Films');

		expect(removed).toBe(true);
		expect(query?.get('name')).toBe('Films');
		expect(query?.get('refreshLibrary')).toBe('true');
		expect(store.items.map((item) => item.Name)).toEqual(['Séries']);
	});

	it('renomme une médiathèque et recharge la liste', async () => {
		let folders = [FOLDER];
		let query: URLSearchParams | undefined;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Library/VirtualFolders`, () =>
				HttpResponse.json(folders)
			),
			http.post(`${JELLYFIN_ORIGIN}/Library/VirtualFolders/Name`, ({ request }) => {
				query = new URL(request.url).searchParams;
				folders = [{ ...FOLDER, Name: 'Cinéma' }];
				return new HttpResponse(null, { status: 204 });
			})
		);

		const store = createLibrariesStore({ client: makeClient() });
		await store.load();

		expect(await store.rename('Films', '   ')).toBe(false);
		expect(query).toBeUndefined();

		expect(await store.rename('Films', ' Cinéma ')).toBe(true);
		expect(query?.get('name')).toBe('Films');
		expect(query?.get('newName')).toBe('Cinéma');
		expect(query?.get('refreshLibrary')).toBe('true');
		expect(store.items[0]?.Name).toBe('Cinéma');
	});

	it('scanne une bibliothèque et expose l’erreur d’action sans perdre la liste', async () => {
		let scanQuery: URLSearchParams | undefined;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Library/VirtualFolders`, () =>
				HttpResponse.json([FOLDER])
			),
			http.post(`${JELLYFIN_ORIGIN}/Items/folder-1/Refresh`, ({ request }) => {
				scanQuery = new URL(request.url).searchParams;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const store = createLibrariesStore({ client: makeClient() });
		await store.load();

		expect(await store.scan('folder-1')).toBe(true);
		expect(scanQuery?.get('metadataRefreshMode')).toBe('Default');
		expect(scanQuery?.get('imageRefreshMode')).toBe('Default');
		expect(store.actionError).toBeNull();

		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Items/folder-1/Refresh`, () =>
				new HttpResponse(null, { status: 500 })
			)
		);
		expect(await store.scan('folder-1')).toBe(false);
		expect(store.actionError).not.toBeNull();
		expect(store.status).toBe('ready');
		expect(store.items).toHaveLength(1);
	});

	it('refuse une action sans client sans tenter d’appel', async () => {
		const store = createLibrariesStore({ client: null });

		await store.load();
		expect(store.status).toBe('error');
		expect(await store.remove('Films')).toBe(false);
	});
});

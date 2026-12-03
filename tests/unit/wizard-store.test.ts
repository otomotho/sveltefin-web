import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import { createJellyfinApiClient } from '#lib/api/index.js';
import {
	WizardError,
	createWizardStore,
	isWizardError
} from '#lib/wizard/index.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const DEVICE_ID = 'wizard-store-device';
const TOKEN = 'wizard-store-token';

function client() {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: TOKEN,
		deviceInfo: { id: DEVICE_ID, name: 'Bun test' },
		retry: { maxRetries: 0, delayMs: 0 },
		timeoutMs: 1_000
	});
}

function serveCore(
	configuration: Record<string, unknown> = {},
	user: Record<string, unknown> = { Name: 'root' }
) {
	return [
		http.get(`${JELLYFIN_ORIGIN}/Startup/Configuration`, () =>
			HttpResponse.json({
				ServerName: '',
				UICulture: 'en-US',
				PreferredMetadataLanguage: 'en',
				MetadataCountryCode: 'US',
				...configuration
			})
		),
		http.get(`${JELLYFIN_ORIGIN}/Startup/User`, () => HttpResponse.json(user))
	];
}

describe('store de l’assistant — reprise et garde', () => {
	it('hydrate un serveur vierge : rien n’est complet, l’étape utilisateur est bloquée', async () => {
		server.use(...serveCore());

		const store = createWizardStore();
		await store.hydrateCore(client());

		expect(store.status).toBe('ready');
		expect(store.data.serverName).toBe('');
		expect(store.data.username).toBe('');
		expect(store.completed).toEqual([]);
		expect(store.canEnter('wizard-user')).toBe(false);
		expect(store.redirectFor('wizard-user')).toBe('wizard-start');
	});

	it('reprend un assistant interrompu depuis /Startup/Configuration et /Startup/User', async () => {
		server.use(
			...serveCore(
				{
					ServerName: 'Maison',
					UICulture: 'fr',
					PreferredMetadataLanguage: 'fr',
					MetadataCountryCode: 'BE'
				},
				{ Name: 'thomas' }
			)
		);

		const store = createWizardStore();
		await store.hydrateCore(client());

		expect(store.data).toMatchObject({
			serverName: 'Maison',
			uiCulture: 'fr',
			username: 'thomas',
			preferredMetadataLanguage: 'fr',
			metadataCountryCode: 'BE'
		});
		expect(store.completed).toContain('wizard-start');
		expect(store.completed).toContain('wizard-user');
		expect(store.canEnter('wizard-library')).toBe(true);
		expect(store.canEnter('wizard-finish')).toBe(false);
		expect(store.redirectFor('wizard-finish')).toBe('wizard-remoteaccess');
	});

	it('ne relit pas le serveur quand l’état est déjà en mémoire (retour arrière)', async () => {
		let requests = 0;
		server.use(
			...serveCore().map((handler) => handler),
			http.get(`${JELLYFIN_ORIGIN}/Startup/Configuration`, () => {
				requests += 1;
				return HttpResponse.json({ ServerName: '', UICulture: 'en-US' });
			}),
			http.get(`${JELLYFIN_ORIGIN}/Startup/User`, () => HttpResponse.json({ Name: 'root' }))
		);

		const store = createWizardStore();
		await store.hydrateCore(client());
		await store.hydrateCore(client());

		expect(requests).toBe(1);
	});
});

describe('store de l’assistant — écritures par étape', () => {
	it('refuse un démarrage sans nom sans appeler le serveur', async () => {
		server.use(...serveCore());
		const store = createWizardStore();
		await store.hydrateCore(client());

		let posts = 0;
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Startup/Configuration`, () => {
				posts += 1;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const failure = await store.saveStart(client()).catch((error) => error);
		expect(isWizardError(failure)).toBe(true);
		expect((failure as WizardError).fields.serverName).toBe('App.WizardServerNameRequired');
		expect(posts).toBe(0);
		expect(store.completed).not.toContain('wizard-start');
	});

	it('enregistre le nom, la langue et les métadonnées dans /Startup/Configuration', async () => {
		server.use(...serveCore());
		const store = createWizardStore();
		await store.hydrateCore(client());

		store.patch({ serverName: 'Maison', uiCulture: 'fr' });

		let posted: unknown;
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Startup/Configuration`, async ({ request }) => {
				posted = await request.json();
				return new HttpResponse(null, { status: 204 });
			})
		);

		await store.saveStart(client());

		expect(posted).toEqual({
			ServerName: 'Maison',
			UICulture: 'fr',
			PreferredMetadataLanguage: 'en',
			MetadataCountryCode: 'US'
		});
		expect(store.completed).toContain('wizard-start');
		expect(store.canEnter('wizard-user')).toBe(true);
	});

	it('conserve les données en mémoire quand une étape échoue', async () => {
		server.use(...serveCore());
		const store = createWizardStore();
		await store.hydrateCore(client());

		store.patch({ serverName: 'Maison', uiCulture: 'fr', username: 'thomas', password: 'secret', passwordConfirm: 'secret' });
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Startup/User`, () =>
				new HttpResponse(null, { status: 500 })
			)
		);

		const failure = await store.saveUser(client()).catch((error) => error);
		expect(isWizardError(failure)).toBe(true);
		expect((failure as WizardError).kind).toBe('request');
		expect(store.data).toMatchObject({ username: 'thomas', password: 'secret' });
		expect(store.completed).not.toContain('wizard-user');
	});

	it('refuse un mot de passe non confirmé sans appeler le serveur', async () => {
		server.use(...serveCore());
		const store = createWizardStore();
		await store.hydrateCore(client());
		store.patch({
			serverName: 'Maison',
			username: 'thomas',
			password: 'secret',
			passwordConfirm: 'autre'
		});

		let posts = 0;
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Startup/User`, () => {
				posts += 1;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const failure = await store.saveUser(client()).catch((error) => error);
		expect((failure as WizardError).fields.passwordConfirm).toBe('PasswordMatchError');
		expect(posts).toBe(0);
	});

	it('ajoute une médiathèque puis recharge la liste depuis le serveur', async () => {
		server.use(...serveCore());
		const store = createWizardStore();
		await store.hydrateCore(client());

		let postedQuery: URLSearchParams | undefined;
		let postedBody: unknown;
		let folders: unknown[] = [];
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Library/VirtualFolders`, () =>
				HttpResponse.json(folders)
			),
			http.post(`${JELLYFIN_ORIGIN}/Library/VirtualFolders`, async ({ request }) => {
				postedQuery = new URL(request.url).searchParams;
				postedBody = await request.json();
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

		store.patch({
			libraryDraft: {
				name: 'Films',
				path: '/media/Movies',
				collectionType: 'movies',
				metadataLanguage: 'fr'
			}
		});

		await store.addLibrary(client());

		expect(postedQuery?.get('name')).toBe('Films');
		expect(postedQuery?.get('collectionType')).toBe('movies');
		expect(postedQuery?.getAll('paths')).toEqual(['/media/Movies']);
		expect(postedBody).toEqual({ LibraryOptions: { PreferredMetadataLanguage: 'fr' } });
		expect(store.libraries.map((library) => library.Name)).toEqual(['Films']);
		expect(store.completed).toContain('wizard-library');
		expect(store.data.libraryDraft.name).toBe('');
	});

	it('marque l’accès distant et la fin comme complétés', async () => {
		server.use(...serveCore());
		const store = createWizardStore();
		await store.hydrateCore(client());

		let remoteBody: unknown;
		let completed = 0;
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Startup/RemoteAccess`, async ({ request }) => {
				remoteBody = await request.json();
				return new HttpResponse(null, { status: 204 });
			}),
			http.post(`${JELLYFIN_ORIGIN}/Startup/Complete`, () => {
				completed += 1;
				return new HttpResponse(null, { status: 204 });
			})
		);

		store.patch({ enableRemoteAccess: false });
		await store.saveRemoteAccess(client());
		expect(remoteBody).toEqual({ EnableRemoteAccess: false });
		expect(store.completed).toContain('wizard-remoteaccess');

		await store.finish(client());
		expect(completed).toBe(1);
		expect(store.completed).toContain('wizard-finish');
	});
});

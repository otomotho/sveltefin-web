import { cleanup, fireEvent, waitFor } from '@testing-library/svelte';
import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import { createJellyfinApiClient } from '#lib/api/index.js';
import { createWizardStore } from '#lib/wizard/index.js';
import FinishPage from '#lib/wizard/FinishPage.svelte';
import LibraryPage from '#lib/wizard/LibraryPage.svelte';
import RemoteAccessPage from '#lib/wizard/RemoteAccessPage.svelte';
import SettingsPage from '#lib/wizard/SettingsPage.svelte';
import StartPage from '#lib/wizard/StartPage.svelte';
import UserPage from '#lib/wizard/UserPage.svelte';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';
import { renderWithProviders } from '../helpers/render';

setupJellyfinApi();

const DEVICE_ID = 'wizard-page-device';
const TOKEN = 'wizard-page-token';

function makeClient() {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: TOKEN,
		deviceInfo: { id: DEVICE_ID, name: 'Bun test' },
		retry: { maxRetries: 0, delayMs: 0 },
		timeoutMs: 1_000
	});
}

function core(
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

function startOptions() {
	return http.get(`${JELLYFIN_ORIGIN}/Localization/Options`, () =>
		HttpResponse.json([
			{ Name: 'English', Value: 'en-US' },
			{ Name: 'français', Value: 'fr' }
		])
	);
}

function libraryOptions() {
	return [
		http.get(`${JELLYFIN_ORIGIN}/Localization/Cultures`, () =>
			HttpResponse.json([
				{ DisplayName: 'English', TwoLetterISOLanguageName: 'en' },
				{ DisplayName: 'French', TwoLetterISOLanguageName: 'fr' }
			])
		),
		http.get(`${JELLYFIN_ORIGIN}/Library/VirtualFolders`, () => HttpResponse.json([]))
	];
}

function settingsOptions() {
	return [
		http.get(`${JELLYFIN_ORIGIN}/Localization/Cultures`, () =>
			HttpResponse.json([
				{ DisplayName: 'English', TwoLetterISOLanguageName: 'en' },
				{ DisplayName: 'French', TwoLetterISOLanguageName: 'fr' }
			])
		),
		http.get(`${JELLYFIN_ORIGIN}/Localization/Countries`, () =>
			HttpResponse.json([
				{ DisplayName: 'Belgium', TwoLetterISORegionName: 'BE' },
				{ DisplayName: 'France', TwoLetterISORegionName: 'FR' },
				{ DisplayName: 'United States', TwoLetterISORegionName: 'US' }
			])
		)
	];
}

interface Navigation {
	readonly hash: string;
	readonly replace: boolean;
}

async function renderPage<C extends Parameters<typeof renderWithProviders>[0]>(
	component: C,
	store = createWizardStore(),
	options: { waitReady?: boolean } = {}
) {
	const navigations: Navigation[] = [];
	const view = await renderWithProviders(component, {
		props: {
			client: makeClient(),
			store,
			navigate: (hash: string, options?: { replace?: boolean }) =>
				navigations.push({ hash, replace: options?.replace ?? false })
		} as never
	});

	if (options.waitReady !== false) {
		await waitFor(() =>
			expect(view.container.querySelector('[data-status="ready"]')).not.toBeNull()
		);
	}

	return { view, store, navigations };
}

describe('assistant — étape démarrage', () => {
	it('affiche le formulaire puis refuse un nom vide sans appel réseau', async () => {
		server.use(...core(), startOptions());

		let posts = 0;
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Startup/Configuration`, () => {
				posts += 1;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { view, navigations } = await renderPage(StartPage);
		await view.findByRole('heading', { name: /bienvenue dans jellyfin/i });

		await fireEvent.click(view.getByRole('button', { name: /suivant/i }));

		const alert = await view.findByRole('alert');
		expect(alert).toHaveTextContent(/saisissez un nom de serveur/i);
		expect(alert).toHaveFocus();
		expect(posts).toBe(0);
		expect(navigations).toEqual([]);
	});

	it('enregistre le nom et la langue puis avance vers l’utilisateur', async () => {
		server.use(...core(), startOptions());

		let posted: Record<string, unknown> | undefined;
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Startup/Configuration`, async ({ request }) => {
				posted = (await request.json()) as Record<string, unknown>;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { view, store, navigations } = await renderPage(StartPage);
		await view.findByRole('heading', { name: /bienvenue dans jellyfin/i });

		await fireEvent.input(view.getByLabelText(/nom du serveur/i), {
			target: { value: 'Maison' }
		});
		await fireEvent.change(view.getByLabelText(/langue d.affichage préférée/i), {
			target: { value: 'fr' }
		});
		await fireEvent.click(view.getByRole('button', { name: /suivant/i }));

		await waitFor(() => expect(navigations).toEqual([{ hash: '#/wizard/user', replace: false }]));
		expect(posted).toMatchObject({ ServerName: 'Maison', UICulture: 'fr' });
		expect(store.data.serverName).toBe('Maison');
	});

	it('garde les valeurs en mémoire quand l’enregistrement échoue', async () => {
		server.use(...core(), startOptions());
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Startup/Configuration`, () =>
				new HttpResponse(null, { status: 500 })
			)
		);

		const { view, store, navigations } = await renderPage(StartPage);
		await view.findByRole('heading', { name: /bienvenue dans jellyfin/i });

		await fireEvent.input(view.getByLabelText(/nom du serveur/i), {
			target: { value: 'Maison' }
		});
		await fireEvent.click(view.getByRole('button', { name: /suivant/i }));

		const alert = await view.findByRole('alert');
		expect(alert).toHaveTextContent(/n’a pas pu être enregistrée/i);
		expect(navigations).toEqual([]);
		expect(store.data.serverName).toBe('Maison');
		expect((view.getByLabelText(/nom du serveur/i) as HTMLInputElement).value).toBe('Maison');
	});
});

describe('assistant — étape utilisateur', () => {
	it('refuse un mot de passe non confirmé', async () => {
		server.use(...core({ ServerName: 'Maison' }, { Name: 'root' }));

		let posts = 0;
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Startup/User`, () => {
				posts += 1;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { view, navigations } = await renderPage(UserPage);
		await view.findByRole('heading', { name: /parlez-nous de vous/i });

		await fireEvent.input(view.getByLabelText(/^nom d.utilisateur$/i), {
			target: { value: 'thomas' }
		});
		await fireEvent.input(view.getByLabelText(/^mot de passe$/i), {
			target: { value: 'secret' }
		});
		await fireEvent.input(view.getByLabelText(/mot de passe \(confirmation\)/i), {
			target: { value: 'autre' }
		});
		await fireEvent.click(view.getByRole('button', { name: /suivant/i }));

		const alert = await view.findByRole('alert');
		expect(alert).toHaveTextContent(/doivent correspondre/i);
		expect(posts).toBe(0);
		expect(navigations).toEqual([]);
	});

	it('crée le compte administrateur puis avance vers les médiathèques', async () => {
		server.use(...core({ ServerName: 'Maison' }, { Name: 'root' }));

		let posted: unknown;
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Startup/User`, async ({ request }) => {
				posted = await request.json();
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { view, navigations } = await renderPage(UserPage);
		await view.findByRole('heading', { name: /parlez-nous de vous/i });

		await fireEvent.input(view.getByLabelText(/^nom d.utilisateur$/i), {
			target: { value: 'thomas' }
		});
		await fireEvent.input(view.getByLabelText(/^mot de passe$/i), {
			target: { value: 'secret' }
		});
		await fireEvent.input(view.getByLabelText(/mot de passe \(confirmation\)/i), {
			target: { value: 'secret' }
		});
		await fireEvent.click(view.getByRole('button', { name: /suivant/i }));

		await waitFor(() =>
			expect(navigations).toEqual([{ hash: '#/wizard/library', replace: false }])
		);
		expect(posted).toEqual({ Name: 'thomas', Password: 'secret' });
	});

	it('revient à l’étape précédente sans perdre la saisie', async () => {
		server.use(...core({ ServerName: 'Maison' }, { Name: 'root' }));

		const store = createWizardStore();
		const first = await renderPage(UserPage, store);
		await first.view.findByRole('heading', { name: /parlez-nous de vous/i });

		await fireEvent.input(first.view.getByLabelText(/^nom d.utilisateur$/i), {
			target: { value: 'thomas' }
		});
		await fireEvent.click(first.view.getByRole('button', { name: /précédent/i }));

		expect(first.navigations).toEqual([{ hash: '#/wizard/start', replace: false }]);
		expect(store.data.username).toBe('thomas');

		cleanup();
		const second = await renderPage(UserPage, store);
		await second.view.findByRole('heading', { name: /parlez-nous de vous/i });
		expect((second.view.getByLabelText(/^nom d.utilisateur$/i) as HTMLInputElement).value).toBe(
			'thomas'
		);
	});
});

describe('assistant — étape médiathèques', () => {
	it('l’étape est facultative : suivant passe aux métadonnées', async () => {
		server.use(...core({ ServerName: 'Maison' }, { Name: 'thomas' }), ...libraryOptions());

		const { view, navigations } = await renderPage(LibraryPage);
		await view.findByRole('heading', { name: /configurer vos médiathèques/i });

		await fireEvent.click(view.getByRole('button', { name: /suivant/i }));

		expect(navigations).toEqual([{ hash: '#/wizard/settings', replace: false }]);
	});

	it('valide puis ajoute une médiathèque et la montre dans la liste', async () => {
		server.use(...core({ ServerName: 'Maison' }, { Name: 'thomas' }));

		let query: URLSearchParams | undefined;
		let body: unknown;
		let folders: unknown[] = [];
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Localization/Cultures`, () =>
				HttpResponse.json([
					{ DisplayName: 'English', TwoLetterISOLanguageName: 'en' },
					{ DisplayName: 'French', TwoLetterISOLanguageName: 'fr' }
				])
			),
			http.get(`${JELLYFIN_ORIGIN}/Library/VirtualFolders`, () =>
				HttpResponse.json(folders)
			),
			http.post(`${JELLYFIN_ORIGIN}/Library/VirtualFolders`, async ({ request }) => {
				query = new URL(request.url).searchParams;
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

		const { view, navigations } = await renderPage(LibraryPage);
		await view.findByRole('heading', { name: /configurer vos médiathèques/i });

		const typeSelect = view.getByLabelText(/^type$/i);
		expect(typeSelect).toHaveDisplayValue('Sélectionner un type');
		expect(typeSelect).toHaveAttribute('aria-invalid', 'true');

		await fireEvent.click(view.getByRole('button', { name: /ajouter une médiathèque/i }));
		const alert = await view.findByRole('alert');
		expect(alert).toHaveTextContent(/saisissez un nom de bibliothèque/i);

		await fireEvent.input(view.getByLabelText(/nom de la bibliothèque/i), {
			target: { value: 'Films' }
		});
		await fireEvent.input(view.getByLabelText(/chemin/i), {
			target: { value: '/media/Movies' }
		});
		await fireEvent.change(typeSelect, { target: { value: 'movies' } });
		expect(typeSelect).not.toHaveAttribute('aria-invalid');
		await fireEvent.change(view.getByLabelText(/langue des métadonnées/i), {
			target: { value: 'fr' }
		});
		await fireEvent.click(view.getByRole('button', { name: /ajouter une médiathèque/i }));

		await waitFor(() => expect(query?.get('name')).toBe('Films'));
		expect(query?.get('collectionType')).toBe('movies');
		expect(query?.getAll('paths')).toEqual(['/media/Movies']);
		expect(body).toEqual({ LibraryOptions: { PreferredMetadataLanguage: 'fr' } });

		await waitFor(() => expect(view.getAllByText('Films').length).toBeGreaterThan(0));
		expect(navigations).toEqual([]);
	});

	it('revient en arrière vers l’utilisateur', async () => {
		server.use(...core({ ServerName: 'Maison' }, { Name: 'thomas' }), ...libraryOptions());

		const { view, navigations } = await renderPage(LibraryPage);
		await view.findByRole('heading', { name: /configurer vos médiathèques/i });

		await fireEvent.click(view.getByRole('button', { name: /précédent/i }));

		expect(navigations).toEqual([{ hash: '#/wizard/user', replace: false }]);
	});
});

describe('assistant — étape métadonnées', () => {
	it('enregistre langue et pays puis avance vers l’accès distant', async () => {
		server.use(...core({ ServerName: 'Maison' }, { Name: 'thomas' }), ...settingsOptions());

		let posted: Record<string, unknown> | undefined;
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Startup/Configuration`, async ({ request }) => {
				posted = (await request.json()) as Record<string, unknown>;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { view, navigations } = await renderPage(SettingsPage);
		await view.findByRole('heading', { name: /langue de métadonnées préférée/i });

		await fireEvent.change(view.getByLabelText(/^langue$/i), { target: { value: 'fr' } });
		await fireEvent.change(view.getByLabelText(/pays\/région/i), { target: { value: 'BE' } });
		await fireEvent.click(view.getByRole('button', { name: /suivant/i }));

		await waitFor(() =>
			expect(navigations).toEqual([{ hash: '#/wizard/remoteaccess', replace: false }])
		);
		expect(posted).toMatchObject({
			ServerName: 'Maison',
			UICulture: 'en-US',
			PreferredMetadataLanguage: 'fr',
			MetadataCountryCode: 'BE'
		});
	});

	it('revient vers les médiathèques', async () => {
		server.use(...core({ ServerName: 'Maison' }, { Name: 'thomas' }), ...settingsOptions());

		const { view, navigations } = await renderPage(SettingsPage);
		await view.findByRole('heading', { name: /langue de métadonnées préférée/i });

		await fireEvent.click(view.getByRole('button', { name: /précédent/i }));

		expect(navigations).toEqual([{ hash: '#/wizard/library', replace: false }]);
	});
});

describe('assistant — accès distant et fin', () => {
	it('enregistre la case d’accès distant et termine le parcours', async () => {
		server.use(
			...core(
				{
					ServerName: 'Maison',
					PreferredMetadataLanguage: 'fr',
					MetadataCountryCode: 'BE'
				},
				{ Name: 'thomas' }
			)
		);

		let remote: unknown;
		let completed = 0;
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Startup/RemoteAccess`, async ({ request }) => {
				remote = await request.json();
				return new HttpResponse(null, { status: 204 });
			}),
			http.post(`${JELLYFIN_ORIGIN}/Startup/Complete`, () => {
				completed += 1;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const store = createWizardStore();
		const remotePage = await renderPage(RemoteAccessPage, store);
		await remotePage.view.findByRole('heading', { name: /configurer l.accès à distance/i });

		await fireEvent.click(remotePage.view.getByLabelText(/autoriser les connexions distantes/i));
		await fireEvent.click(remotePage.view.getByRole('button', { name: /suivant/i }));

		await waitFor(() =>
			expect(remotePage.navigations).toEqual([
				{ hash: '#/wizard/finish', replace: false }
			])
		);
		expect(remote).toEqual({ EnableRemoteAccess: false });

		const finishPage = await renderPage(FinishPage, store);
		await finishPage.view.findByRole('heading', { name: /vous avez terminé/i });
		await fireEvent.click(finishPage.view.getByRole('button', { name: /terminer/i }));

		await waitFor(() =>
			expect(finishPage.navigations).toEqual([{ hash: '#/login', replace: true }])
		);
		expect(completed).toBe(1);
	});

	it('refuse un accès direct à la fin si l’accès distant n’a pas été fait', async () => {
		server.use(
			...core(
				{
					ServerName: 'Maison',
					PreferredMetadataLanguage: 'fr',
					MetadataCountryCode: 'BE'
				},
				{ Name: 'thomas' }
			)
		);

		let completed = 0;
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Startup/Complete`, () => {
				completed += 1;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { view, navigations } = await renderPage(FinishPage, undefined, {
			waitReady: false
		});
		await waitFor(() =>
			expect(navigations).toEqual([{ hash: '#/wizard/remoteaccess', replace: true }])
		);
		expect(completed).toBe(0);
		expect(view.queryByRole('heading', { name: /vous avez terminé/i })).not.toBeInTheDocument();
	});
});

describe('assistant — étapes obligatoires', () => {
	it('redirige un accès direct aux métadonnées vers le démarrage', async () => {
		server.use(...core());

		const { view, navigations } = await renderPage(SettingsPage, undefined, {
			waitReady: false
		});
		await waitFor(() =>
			expect(navigations).toEqual([{ hash: '#/wizard/start', replace: true }])
		);
		expect(view.queryByRole('heading', { name: /langue de métadonnées préférée/i })).toBeNull();
	});

	it('redirige un accès direct aux médiathèques vers l’utilisateur', async () => {
		server.use(...core({ ServerName: 'Maison' }, { Name: 'root' }));

		const { view, navigations } = await renderPage(LibraryPage, undefined, {
			waitReady: false
		});
		await waitFor(() => expect(navigations).toEqual([{ hash: '#/wizard/user', replace: true }]));
		expect(view.queryByRole('heading', { name: /configurer vos médiathèques/i })).toBeNull();
	});
});

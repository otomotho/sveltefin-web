import { fireEvent, waitFor, within } from '@testing-library/svelte';
import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import { createJellyfinApiClient } from '#lib/api/index.js';
import DisplayPanel from '#lib/dashboard/libraries/DisplayPanel.svelte';
import LibrariesPanel from '#lib/dashboard/libraries/LibrariesPanel.svelte';
import MetadataPanel from '#lib/dashboard/libraries/MetadataPanel.svelte';
import NfoPanel from '#lib/dashboard/libraries/NfoPanel.svelte';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';
import { renderWithProviders } from '../helpers/render';

setupJellyfinApi();

function makeClient() {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'libraries-page-token',
		clientInfo: { name: 'sveltefin-web', version: '0.0.0-test' },
		deviceInfo: { id: 'libraries-page-device', name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

const FOLDER = {
	Name: 'Films',
	CollectionType: 'movies',
	Locations: ['/media/films'],
	ItemId: 'folder-1'
};

const SERIES = {
	Name: 'Séries',
	CollectionType: 'tvshows',
	Locations: ['/media/series'],
	ItemId: 'folder-2'
};

const CONFIGURATION = {
	ServerName: 'guinness',
	UICulture: 'fr',
	PreferredMetadataLanguage: 'fr',
	MetadataCountryCode: 'BE',
	DummyChapterDuration: 0,
	ChapterImageResolution: 'MatchSource',
	EnableFolderView: true,
	DisplaySpecialsWithinSeasons: false,
	EnableGroupingMoviesIntoCollections: true,
	EnableGroupingShowsIntoCollections: false,
	EnableExternalContentInSuggestions: true,
	QuickConnectAvailable: true
};

async function renderPanel(component: typeof LibrariesPanel, props: object) {
	return renderWithProviders(component, { props: props as never });
}

describe('liste des médiathèques', () => {
	it('affiche le chargement puis les bibliothèques avec type et chemins', async () => {
		let resolve: (() => void) | undefined;
		const gate = new Promise<void>((done) => {
			resolve = done;
		});

		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Library/VirtualFolders`, async () => {
				await gate;
				return HttpResponse.json([FOLDER, SERIES]);
			})
		);

		const view = await renderPanel(LibrariesPanel, { client: makeClient() });

		expect(view.getByRole('status', { name: 'Chargement…' })).toBeInTheDocument();

		resolve?.();
		await waitFor(() =>
			expect(view.getByRole('heading', { level: 3, name: 'Films' })).toBeInTheDocument()
		);

		const films = view.getByRole('article', { name: 'Films' });
		expect(within(films).getByRole('heading', { name: 'Films' })).toBeInTheDocument();
		expect(within(films).getByText('/media/films')).toBeInTheDocument();
		expect(view.getByRole('heading', { level: 3, name: 'Séries' })).toBeInTheDocument();
	});

	it('affiche l’état vide explicite quand aucune bibliothèque n’existe', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Library/VirtualFolders`, () => HttpResponse.json([]))
		);

		const view = await renderPanel(LibrariesPanel, { client: makeClient() });

		expect(await view.findByText('Aucune médiathèque')).toBeInTheDocument();
		expect(view.getByText('Créez une médiathèque pour commencer à indexer vos médias.')).toBeInTheDocument();
	});

	it('affiche une erreur avec reprise quand le chargement échoue', async () => {
		let attempts = 0;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Library/VirtualFolders`, () => {
				attempts += 1;
				if (attempts === 1) return new HttpResponse(null, { status: 500 });
				return HttpResponse.json([FOLDER]);
			})
		);

		const view = await renderPanel(LibrariesPanel, { client: makeClient() });

		expect(await view.findByText('Échec du chargement des bibliothèques')).toBeInTheDocument();
		await fireEvent.click(view.getByRole('button', { name: 'Réessayer' }));

		await waitFor(() =>
			expect(view.getByRole('heading', { level: 3, name: 'Films' })).toBeInTheDocument()
		);
	});
});

describe('suppression d’une médiathèque', () => {
	it('demande confirmation, puis annule sans appel réseau', async () => {
		let deleted = false;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Library/VirtualFolders`, () =>
				HttpResponse.json([FOLDER])
			),
			http.delete(`${JELLYFIN_ORIGIN}/Library/VirtualFolders`, () => {
				deleted = true;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const view = await renderPanel(LibrariesPanel, { client: makeClient() });
		const card = await view.findByRole('article', { name: 'Films' });

		await fireEvent.click(within(card).getByRole('button', { name: 'Supprimer Films' }));
		expect(
			within(card).getByText('Voulez-vous vraiment supprimer ce dossier multimédia ?')
		).toBeInTheDocument();

		await fireEvent.click(within(card).getByRole('button', { name: 'Annuler' }));

		expect(
			within(card).queryByText('Voulez-vous vraiment supprimer ce dossier multimédia ?')
		).not.toBeInTheDocument();
		expect(deleted).toBe(false);
		expect(view.getByRole('heading', { level: 3, name: 'Films' })).toBeInTheDocument();
	});

	it('supprime après confirmation et retire la carte de la liste', async () => {
		let folders: unknown[] = [FOLDER, SERIES];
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

		const view = await renderPanel(LibrariesPanel, { client: makeClient() });
		const card = await view.findByRole('article', { name: 'Films' });

		await fireEvent.click(within(card).getByRole('button', { name: 'Supprimer Films' }));
		await fireEvent.click(within(card).getByRole('button', { name: 'Confirmer la suppression' }));

		await waitFor(() =>
			expect(view.queryByRole('heading', { level: 3, name: 'Films' })).not.toBeInTheDocument()
		);
		expect(query?.get('name')).toBe('Films');
		expect(query?.get('refreshLibrary')).toBe('true');
		await waitFor(() =>
			expect(view.getByRole('heading', { level: 3, name: 'Séries' })).toBeInTheDocument()
		);
	});
});

describe('ajout d’une médiathèque', () => {
	it('valide le nom et le chemin avant tout appel', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Library/VirtualFolders`, () => HttpResponse.json([]))
		);

		const view = await renderPanel(LibrariesPanel, { client: makeClient() });
		await view.findByText('Aucune médiathèque');

		await fireEvent.click(view.getByRole('button', { name: 'Ajouter une médiathèque' }));
		await fireEvent.click(view.getByRole('button', { name: 'Ajouter' }));

		expect(view.getByText('Le nom de la bibliothèque ne peut pas être vide.')).toBeInTheDocument();
		expect(
			view.getByText(
				"Veuillez ajouter au moins un dossier à cette médiathèque en cliquant sur le bouton '+' de la section 'Dossiers'."
			)
		).toBeInTheDocument();
	});

	it('ajoute une bibliothèque avec nom, type et chemin puis la liste', async () => {
		let folders: unknown[] = [];
		let query: URLSearchParams | undefined;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Library/VirtualFolders`, () =>
				HttpResponse.json(folders)
			),
			http.post(`${JELLYFIN_ORIGIN}/Library/VirtualFolders`, ({ request }) => {
				query = new URL(request.url).searchParams;
				folders = [SERIES];
				return new HttpResponse(null, { status: 204 });
			})
		);

		const view = await renderPanel(LibrariesPanel, { client: makeClient() });
		await view.findByText('Aucune médiathèque');

		await fireEvent.click(view.getByRole('button', { name: 'Ajouter une médiathèque' }));
		await fireEvent.input(view.getByLabelText('Nom'), { target: { value: 'Séries' } });
		await fireEvent.change(view.getByLabelText('Type de contenu'), {
			target: { value: 'tvshows' }
		});
		await fireEvent.input(view.getByLabelText('Dossier'), {
			target: { value: '/media/series' }
		});
		await fireEvent.click(view.getByRole('button', { name: 'Ajouter' }));

		await waitFor(() =>
			expect(view.getByRole('heading', { level: 3, name: 'Séries' })).toBeInTheDocument()
		);
		expect(query?.get('name')).toBe('Séries');
		expect(query?.get('collectionType')).toBe('tvshows');
		expect(query?.getAll('paths')).toEqual(['/media/series']);
		expect(query?.get('refreshLibrary')).toBe('true');
	});
});

describe('réglages d’affichage', () => {
	it('charge, enregistre et réaffiche les valeurs serveur (aller-retour)', async () => {
		let configuration = { ...CONFIGURATION };
		let named = { UseFileCreationTimeForDateAdded: false };
		const posts: { configuration: unknown; named: unknown } = {
			configuration: null,
			named: null
		};

		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/Configuration`, () =>
				HttpResponse.json(configuration)
			),
			http.get(`${JELLYFIN_ORIGIN}/System/Configuration/metadata`, () =>
				HttpResponse.json(named)
			),
			http.post(`${JELLYFIN_ORIGIN}/System/Configuration`, async ({ request }) => {
				configuration = (await request.json()) as typeof CONFIGURATION;
				posts.configuration = configuration;
				return new HttpResponse(null, { status: 204 });
			}),
			http.post(`${JELLYFIN_ORIGIN}/System/Configuration/metadata`, async ({ request }) => {
				named = (await request.json()) as typeof named;
				posts.named = named;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const view = await renderPanel(DisplayPanel, { client: makeClient() });

		const folderView = await view.findByLabelText(
			'Afficher une vue par dossiers pour montrer les dossiers multimédias en intégralité'
		);
		expect(folderView).toBeChecked();

		await fireEvent.click(folderView);
		await fireEvent.change(
			view.getByLabelText("Choix de la date d'ajout pour le nouveau contenu"),
			{ target: { value: 'file' } }
		);
		await fireEvent.click(view.getByRole('button', { name: 'Sauvegarder' }));

		await waitFor(() => expect(posts.named).toEqual({ UseFileCreationTimeForDateAdded: true }));

		expect(posts.configuration).toMatchObject({
			ServerName: 'guinness',
			QuickConnectAvailable: true,
			EnableFolderView: false,
			DisplaySpecialsWithinSeasons: false,
			EnableGroupingMoviesIntoCollections: true,
			EnableGroupingShowsIntoCollections: false,
			EnableExternalContentInSuggestions: true
		});
		expect(Object.keys(posts.configuration as object).sort()).toEqual(
			Object.keys(CONFIGURATION).sort()
		);
		expect(view.getByText('Paramètres enregistrés.')).toBeInTheDocument();
	});

	it('n’expose que les six options de la référence', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/Configuration`, () =>
				HttpResponse.json(CONFIGURATION)
			),
			http.get(`${JELLYFIN_ORIGIN}/System/Configuration/metadata`, () =>
				HttpResponse.json({ UseFileCreationTimeForDateAdded: false })
			)
		);

		const view = await renderPanel(DisplayPanel, { client: makeClient() });
		await view.findByLabelText("Choix de la date d'ajout pour le nouveau contenu");

		expect(view.getAllByRole('checkbox')).toHaveLength(5);
		expect(view.getByRole('combobox')).toBeInTheDocument();
	});

	it('signale une erreur d’enregistrement sans perdre la saisie', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/Configuration`, () =>
				HttpResponse.json(CONFIGURATION)
			),
			http.get(`${JELLYFIN_ORIGIN}/System/Configuration/metadata`, () =>
				HttpResponse.json({})
			),
			http.post(`${JELLYFIN_ORIGIN}/System/Configuration`, () =>
				new HttpResponse(null, { status: 500 })
			)
		);

		const view = await renderPanel(DisplayPanel, { client: makeClient() });
		const folderView = await view.findByLabelText(
			'Afficher une vue par dossiers pour montrer les dossiers multimédias en intégralité'
		);

		await fireEvent.click(folderView);
		await fireEvent.click(view.getByRole('button', { name: 'Sauvegarder' }));

		expect(
			await view.findByText('Les paramètres n’ont pas pu être enregistrés.')
		).toBeInTheDocument();
		expect(folderView).not.toBeChecked();
	});
});

describe('réglages de métadonnées', () => {
	it('refuse une durée invalide avant tout appel', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/Configuration`, () =>
				HttpResponse.json(CONFIGURATION)
			),
			http.get(`${JELLYFIN_ORIGIN}/Localization/Cultures`, () =>
				HttpResponse.json([
					{ DisplayName: 'Français', TwoLetterISOLanguageName: 'fr' },
					{ DisplayName: 'English', TwoLetterISOLanguageName: 'en' }
				])
			),
			http.get(`${JELLYFIN_ORIGIN}/Localization/Countries`, () =>
				HttpResponse.json([{ DisplayName: 'Belgique', TwoLetterISORegionName: 'BE' }])
			)
		);

		const view = await renderPanel(MetadataPanel, { client: makeClient() });
		const interval = await view.findByLabelText('Intervalle');

		await fireEvent.input(interval, { target: { value: '-1' } });
		await fireEvent.click(view.getByRole('button', { name: 'Sauvegarder' }));

		expect(
			view.getByText('Saisissez une durée entière positive (0 pour désactiver).')
		).toBeInTheDocument();
	});

	it('enregistre langue, pays, durée et résolution', async () => {
		let posted: Record<string, unknown> | null = null;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/Configuration`, () =>
				HttpResponse.json(CONFIGURATION)
			),
			http.get(`${JELLYFIN_ORIGIN}/Localization/Cultures`, () =>
				HttpResponse.json([
					{ DisplayName: 'Français', TwoLetterISOLanguageName: 'fr' },
					{ DisplayName: 'English', TwoLetterISOLanguageName: 'en' }
				])
			),
			http.get(`${JELLYFIN_ORIGIN}/Localization/Countries`, () =>
				HttpResponse.json([
					{ DisplayName: 'Belgique', TwoLetterISORegionName: 'BE' },
					{ DisplayName: 'États-Unis', TwoLetterISORegionName: 'US' }
				])
			),
			http.post(`${JELLYFIN_ORIGIN}/System/Configuration`, async ({ request }) => {
				posted = (await request.json()) as Record<string, unknown>;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const view = await renderPanel(MetadataPanel, { client: makeClient() });
		await view.findByLabelText('Intervalle');

		await fireEvent.change(view.getByLabelText('Langue'), { target: { value: 'en' } });
		await fireEvent.change(view.getByLabelText('Pays/Région'), {
			target: { value: 'US' }
		});
		await fireEvent.input(view.getByLabelText('Intervalle'), { target: { value: '7' } });
		await fireEvent.change(view.getByLabelText('Résolution'), {
			target: { value: 'P1080' }
		});
		await fireEvent.click(view.getByRole('button', { name: 'Sauvegarder' }));

		await waitFor(() => expect(posted).not.toBeNull());
		expect(posted).toMatchObject({
			PreferredMetadataLanguage: 'en',
			MetadataCountryCode: 'US',
			DummyChapterDuration: 7,
			ChapterImageResolution: 'P1080',
			ServerName: 'guinness'
		});
	});
});

describe('réglages NFO', () => {
	it('enregistre exactement les options XBMC exposées', async () => {
		let posted: unknown;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/Configuration/xbmcmetadata`, () =>
				HttpResponse.json({
					UserId: 'user-1',
					ReleaseDateFormat: 'yyyy-MM-dd',
					SaveImagePathsInNfo: false,
					EnablePathSubstitution: false,
					EnableExtraThumbsDuplication: false
				})
			),
			http.get(`${JELLYFIN_ORIGIN}/Users`, () =>
				HttpResponse.json([
					{ Id: 'user-1', Name: 'thomas' },
					{ Id: 'user-2', Name: 'guest' }
				])
			),
			http.post(`${JELLYFIN_ORIGIN}/System/Configuration/xbmcmetadata`, async ({ request }) => {
				posted = await request.json();
				return new HttpResponse(null, { status: 204 });
			})
		);

		const view = await renderPanel(NfoPanel, { client: makeClient() });

		const user = await view.findByLabelText(
			'Enregistrer les données de visionnage utilisateur dans les fichiers NFO pour'
		);
		await fireEvent.change(user, { target: { value: '' } });
		await fireEvent.click(
			view.getByLabelText('Enregistrer le chemin des images dans les fichiers NFO')
		);
		await fireEvent.click(view.getByRole('button', { name: 'Sauvegarder' }));

		await waitFor(() => expect(posted).not.toBeUndefined());
		expect(posted).toEqual({
			UserId: '',
			ReleaseDateFormat: 'yyyy-MM-dd',
			SaveImagePathsInNfo: true,
			EnablePathSubstitution: false,
			EnableExtraThumbsDuplication: false
		});
	});
});

describe('éditeur ouvert depuis la liste', () => {
	it('ouvre une médiathèque et referme le dialogue', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Library/VirtualFolders`, () => HttpResponse.json([FOLDER])),
			http.get(`${JELLYFIN_ORIGIN}/Libraries/AvailableOptions`, () =>
				HttpResponse.json({
					MetadataSavers: [],
					MetadataReaders: [],
					SubtitleFetchers: [],
					LyricFetchers: [],
					MediaSegmentProviders: [],
					TypeOptions: [{ Type: 'Movie', MetadataFetchers: [{ Name: 'Tmdb' }] }]
				})
			),
			http.get(`${JELLYFIN_ORIGIN}/Localization/Cultures`, () => HttpResponse.json([])),
			http.get(`${JELLYFIN_ORIGIN}/Localization/Countries`, () => HttpResponse.json([]))
		);

		const view = await renderPanel(LibrariesPanel, { client: makeClient() });
		const card = await view.findByRole('article', { name: 'Films' });

		await fireEvent.click(within(card).getByRole('button', { name: 'Gérer la médiathèque' }));

		expect(await view.findByRole('dialog')).toBeInTheDocument();
		expect(await view.findByText('/media/films')).toBeInTheDocument();

		await fireEvent.click(view.getByRole('button', { name: 'Fermer' }));
		expect(view.queryByRole('dialog')).not.toBeInTheDocument();
	});
});

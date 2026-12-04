import { fireEvent, waitFor } from '@testing-library/svelte';
import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import {
	createJellyfinApiClient,
	type CollectionTypeOptions,
	type LibraryOptionsResultDto
} from '#lib/api/index.js';
import LibraryEditorDialog from '#lib/dashboard/libraries/LibraryEditorDialog.svelte';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';
import { renderWithProviders } from '../helpers/render';

setupJellyfinApi();

function makeClient() {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'library-editor-dialog-token',
		clientInfo: { name: 'sveltefin-web', version: '0.0.0-test' },
		deviceInfo: { id: 'library-editor-dialog-device', name: 'Bun test' },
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
		Locations: ['/media/films', '/media/extra'],
		ItemId: 'folder-1',
		LibraryOptions: {
			Enabled: true,
			EnableRealtimeMonitor: false,
			SeasonZeroDisplayName: 'Specials',
			AutomaticRefreshIntervalDays: 30,
			PreferredMetadataLanguage: 'fr',
			MetadataCountryCode: 'BE',
			EnableEmbeddedTitles: false,
			AllowEmbeddedSubtitles: 'AllowAll',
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

function useHandlers(folders: Folder[], available: LibraryOptionsResultDto = AVAILABLE) {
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

async function renderEditor(folder = makeFolder(), onClose = () => {}) {
	const view = await renderWithProviders(LibraryEditorDialog, {
		props: { client: makeClient(), library: folder, onClose }
	});
	await view.findByRole('heading', { name: /Gérer la médiathèque/ });
	return view;
}

describe('dialog d’édition d’une médiathèque', () => {
	it('affiche la bibliothèque, ses deux chemins et ses réglages', async () => {
		useHandlers([makeFolder()]);

		const view = await renderEditor();

		expect(view.getByRole('dialog')).toBeInTheDocument();
		expect(await view.findByText('/media/films')).toBeInTheDocument();
		expect(view.getByText('/media/extra')).toBeInTheDocument();
		expect(view.getByLabelText('Activer la médiathèque')).toBeChecked();
		expect(await view.findByLabelText('Activer la surveillance en temps réel')).not.toBeChecked();
		const interval = view.getByLabelText(
			'Actualiser automatiquement les métadonnées depuis Internet'
		) as HTMLSelectElement;
		expect(interval.selectedOptions[0]?.textContent?.trim()).toBe('Tous les 30 jours');
		expect(view.getByRole('button', { name: 'Sauvegarder' })).toBeDisabled();
	});

	it('refuse un chemin relatif avant tout appel réseau', async () => {
		let pathCalls = 0;
		useHandlers([makeFolder()]);
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Library/VirtualFolders/Paths`, () => {
				pathCalls += 1;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const view = await renderEditor();
		await fireEvent.input(await view.findByLabelText('Chemin de la médiathèque'), {
			target: { value: 'media/relative' }
		});
		await fireEvent.click(view.getByRole('button', { name: 'Ajouter' }));

		expect(
			await view.findByText('Saisissez un chemin absolu (par exemple /media/films).')
		).toBeInTheDocument();
		expect(pathCalls).toBe(0);
	});

	it('ajoute un chemin valide et met à jour l’arborescence', async () => {
		const folders = [makeFolder()];
		let posted: unknown;
		useHandlers(folders);
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Library/VirtualFolders/Paths`, async ({ request }) => {
				posted = await request.json();
				folders[0]!.Locations = ['/media/films', '/media/extra', '/media/new'];
				return new HttpResponse(null, { status: 204 });
			})
		);

		const view = await renderEditor();
		await fireEvent.input(await view.findByLabelText('Chemin de la médiathèque'), {
			target: { value: '/media/new' }
		});
		await fireEvent.click(view.getByRole('button', { name: 'Ajouter' }));

		await waitFor(() => expect(view.getByText('/media/new')).toBeInTheDocument());
		expect(posted).toEqual({ Name: 'Films', Path: '/media/new' });
	});

	it('enregistre les réglages modifiés côté serveur', async () => {
		let posted: unknown;
		useHandlers([makeFolder()]);
		server.use(
			http.post(
				`${JELLYFIN_ORIGIN}/Library/VirtualFolders/LibraryOptions`,
				async ({ request }) => {
					posted = await request.json();
					return new HttpResponse(null, { status: 204 });
				}
			)
		);

		const view = await renderEditor();
		await fireEvent.click(await view.findByLabelText('Activer la surveillance en temps réel'));
		await fireEvent.click(view.getByRole('button', { name: 'Sauvegarder' }));

		await waitFor(() =>
			expect(posted).toMatchObject({
				Id: 'folder-1',
				LibraryOptions: { EnableRealtimeMonitor: true }
			})
		);
		expect(await view.findByText('Paramètres enregistrés.')).toBeInTheDocument();
	});

	it('affiche les options propres aux séries et à la musique, pas aux livres', async () => {
		const series = makeFolder({ CollectionType: 'tvshows', Name: 'Séries', ItemId: 'folder-2' });
		useHandlers([series]);
		const seriesView = await renderEditor(series);
		expect(
			await seriesView.findByLabelText("Nom d'affichage de la saison spéciale")
		).toBeInTheDocument();

		seriesView.unmount();

		const music = makeFolder({ CollectionType: 'music', Name: 'Musique', ItemId: 'folder-3' });
		useHandlers([music]);
		const musicView = await renderEditor(music);
		expect(await musicView.findByLabelText('Activer l’analyse LUFS')).toBeInTheDocument();
		expect(musicView.queryByLabelText('Nom d’affichage de la saison spéciale')).toBeNull();

		musicView.unmount();

		const books = makeFolder({ CollectionType: 'books', Name: 'Livres', ItemId: 'folder-4' });
		useHandlers([books]);
		const booksView = await renderEditor(books);
		expect(
			booksView.queryByLabelText(
				'Préférer les titres intégrés aux médias plutôt que les noms de fichiers'
			)
		).toBeNull();
	});

	it('lance un scan, affiche la progression puis annule', async () => {
		const folders = [makeFolder()];
		let scanQuery: URLSearchParams | undefined;
		let stopped = false;
		useHandlers(folders);
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Items/folder-1/Refresh`, ({ request }) => {
				scanQuery = new URL(request.url).searchParams;
				folders[0]!.RefreshStatus = 'Active';
				folders[0]!.RefreshProgress = 42;
				return new HttpResponse(null, { status: 204 });
			}),
			http.get(`${JELLYFIN_ORIGIN}/ScheduledTasks`, () =>
				HttpResponse.json([
					{
						Id: 'task-refresh',
						Key: 'RefreshLibrary',
						Name: 'Scan Media Library',
						State: 'Running',
						CurrentProgressPercentage: 42
					}
				])
			),
			http.delete(`${JELLYFIN_ORIGIN}/ScheduledTasks/Running/task-refresh`, () => {
				stopped = true;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const view = await renderEditor();
		await fireEvent.change(await view.findByLabelText('Type d’analyse'), {
			target: { value: 'missing' }
		});
		await fireEvent.click(view.getByRole('button', { name: 'Lancer l’analyse' }));

		expect(await view.findByText('Analyse en cours : 42 %')).toBeInTheDocument();
		expect(scanQuery?.get('metadataRefreshMode')).toBe('FullRefresh');
		expect(scanQuery?.get('replaceAllMetadata')).toBe('false');

		await fireEvent.click(view.getByRole('button', { name: 'Annuler l’analyse' }));
		await waitFor(() => expect(stopped).toBe(true));
	});

	it('ferme le dialogue via le bouton Annuler', async () => {
		useHandlers([makeFolder()]);
		let closed = false;
		const view = await renderEditor(makeFolder(), () => {
			closed = true;
		});

		await fireEvent.click(view.getByRole('button', { name: 'Fermer' }));
		expect(closed).toBe(true);
	});
});

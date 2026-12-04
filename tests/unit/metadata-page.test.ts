import { fireEvent, waitFor, within } from '@testing-library/svelte';
import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import {
	createJellyfinApiClient,
	type BaseItemDto,
	type MetadataEditorInfo
} from '#lib/api/index.js';
import { getI18nStore } from '#lib/i18n/runtime.js';
import MetadataEditPage from '#lib/metadata/MetadataEditPage.svelte';
import { resolveLocation, type MatchedResolution } from '#lib/router/match.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';
import { renderWithProviders } from '../helpers/render';

setupJellyfinApi();

const ITEM_ID = 'metadata-item-1';

function makeClient() {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'metadata-page-token',
		clientInfo: { name: 'sveltefin-web', version: '0.0.0-test' },
		deviceInfo: { id: 'metadata-page-device', name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

function resolution(): MatchedResolution {
	const matched = resolveLocation(`#/metadata?id=${ITEM_ID}`);
	if (matched.kind !== 'route') throw new Error('route metadata non résolue');
	return matched;
}

function movie(overrides: Partial<BaseItemDto> = {}): BaseItemDto {
	return {
		Id: ITEM_ID,
		Name: 'Le Film',
		Type: 'Movie',
		MediaType: 'Video',
		Path: '/media/films/le-film.mkv',
		Genres: ['Drame'],
		Tags: ['noir'],
		Studios: [{ Name: 'Studio A' }],
		ProviderIds: { Imdb: 'tt1234567' },
		DateCreated: '2021-05-04T10:00:00.0000000Z',
		People: [{ Name: 'Actrice', Type: 'Actor', Role: 'Héroïne' }],
		LockedFields: [],
		...overrides
	};
}

const EDITOR_INFO: MetadataEditorInfo = {
	ContentType: 'movies',
	ContentTypeOptions: [{ Name: 'Films', Value: 'movies' }],
	Cultures: [
		{ TwoLetterISOLanguageName: 'fr', DisplayName: 'Français' },
		{ TwoLetterISOLanguageName: 'en', DisplayName: 'English' }
	],
	Countries: [{ TwoLetterISORegionName: 'BE', DisplayName: 'Belgique' }],
	ParentalRatingOptions: [{ Name: '12' }, { Name: '16' }],
	ExternalIdInfos: [{ Key: 'Imdb', Name: 'IMDb', Type: 'Movie' }]
};

interface HandlersOptions {
	readonly item?: () => BaseItemDto;
	readonly info?: MetadataEditorInfo;
	readonly images?: Array<{
		ImageType: string;
		ImageIndex?: number;
		Width?: number;
		Height?: number;
	}>;
	readonly providers?: Array<{ Name: string }>;
}

function installHandlers(options: HandlersOptions = {}) {
	const item = options.item ?? (() => movie());
	const images = options.images ?? [
		{ ImageType: 'Primary', Width: 680, Height: 1000 },
		{ ImageType: 'Backdrop', ImageIndex: 0, Width: 1920, Height: 1080 }
	];

	server.use(
		http.get(`${JELLYFIN_ORIGIN}/Items/${ITEM_ID}`, () => HttpResponse.json(item())),
		http.get(`${JELLYFIN_ORIGIN}/Items/${ITEM_ID}/MetadataEditor`, () =>
			HttpResponse.json(options.info ?? EDITOR_INFO)
		),
		http.get(`${JELLYFIN_ORIGIN}/Items/${ITEM_ID}/Images`, () => HttpResponse.json(images)),
		http.get(`${JELLYFIN_ORIGIN}/Items/${ITEM_ID}/RemoteImages/Providers`, () =>
			HttpResponse.json(options.providers ?? [])
		)
	);
}

async function renderPage(client = makeClient()) {
	return renderWithProviders(MetadataEditPage, {
		props: { resolution: resolution(), client }
	});
}

describe('éditeur de métadonnées — chargement', () => {
	it('affiche le chargement puis l’élément et ses champs', async () => {
		let release: (() => void) | undefined;
		const gate = new Promise<void>((done) => {
			release = done;
		});

		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items/${ITEM_ID}`, async () => {
				await gate;
				return HttpResponse.json(movie());
			}),
			http.get(`${JELLYFIN_ORIGIN}/Items/${ITEM_ID}/MetadataEditor`, () =>
				HttpResponse.json(EDITOR_INFO)
			),
			http.get(`${JELLYFIN_ORIGIN}/Items/${ITEM_ID}/Images`, () => HttpResponse.json([])),
			http.get(`${JELLYFIN_ORIGIN}/Items/${ITEM_ID}/RemoteImages/Providers`, () =>
				HttpResponse.json([])
			)
		);

		const view = await renderPage();

		expect(view.getByRole('status', { name: 'Chargement…' })).toBeInTheDocument();
		release?.();

		expect(await view.findByRole('heading', { level: 1, name: 'Le Film' })).toBeInTheDocument();
		expect(view.getByRole('textbox', { name: 'Titre' })).toHaveValue('Le Film');
		expect(view.getByRole('textbox', { name: 'Synopsis' })).toBeInTheDocument();
		expect(view.getByRole('textbox', { name: /^ID IMDb/i })).toHaveValue('tt1234567');
		expect(view.getByText('Actrice')).toBeInTheDocument();
	});

	it('affiche un état vide explicite sans identifiant', async () => {
		const matched = resolveLocation('#/metadata');
		if (matched.kind !== 'route') throw new Error('route metadata non résolue');

		const view = await renderWithProviders(MetadataEditPage, {
			props: { resolution: matched, client: makeClient() }
		});

		expect(
			view.getByRole('heading', { level: 1, name: 'Aucun élément sélectionné' })
		).toBeInTheDocument();
	});

	it('affiche l’erreur et permet de réessayer', async () => {
		let attempts = 0;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items/${ITEM_ID}`, () => {
				attempts += 1;
				if (attempts === 1) return new HttpResponse(null, { status: 500 });
				return HttpResponse.json(movie());
			}),
			http.get(`${JELLYFIN_ORIGIN}/Items/${ITEM_ID}/MetadataEditor`, () =>
				HttpResponse.json(EDITOR_INFO)
			),
			http.get(`${JELLYFIN_ORIGIN}/Items/${ITEM_ID}/Images`, () => HttpResponse.json([])),
			http.get(`${JELLYFIN_ORIGIN}/Items/${ITEM_ID}/RemoteImages/Providers`, () =>
				HttpResponse.json([])
			)
		);

		const view = await renderPage();

		expect(
			await view.findByText('Impossible de charger les métadonnées de cet élément.')
		).toBeInTheDocument();
		await fireEvent.click(view.getByRole('button', { name: 'Réessayer' }));

		expect(await view.findByRole('heading', { level: 1, name: 'Le Film' })).toBeInTheDocument();
	});

	it('signale un élément verrouillé sans bloquer la sauvegarde explicite', async () => {
		installHandlers({ item: () => movie({ LockData: true }) });

		const view = await renderPage();

		expect(
			await view.findByText(/les métadonnées de cet élément sont verrouillées/i)
		).toBeInTheDocument();
		// Rien n'a changé : la sauvegarde reste désactivée…
		expect(view.getByRole('button', { name: 'Sauvegarder' })).toBeDisabled();
		// …mais une modification explicite la réactive.
		await fireEvent.input(view.getByRole('textbox', { name: 'Titre' }), {
			target: { value: 'Le Film verrouillé' }
		});
		expect(view.getByRole('button', { name: 'Sauvegarder' })).toBeEnabled();
	});

	it('lit la date d’ajout et n’active Sauvegarder qu’après une modification', async () => {
		installHandlers();

		const view = await renderPage();
		await view.findByRole('heading', { level: 1, name: 'Le Film' });

		const save = view.getByRole('button', { name: 'Sauvegarder' });
		expect(view.getByLabelText(/^Date d'ajout/)).toHaveValue('2021-05-04');
		expect(save).toBeDisabled();
		expect(view.getByRole('button', { name: 'Réinitialiser' })).toBeDisabled();

		await fireEvent.input(view.getByRole('textbox', { name: 'Titre' }), {
			target: { value: 'Le Film 2' }
		});

		expect(save).toBeEnabled();
		expect(view.getByRole('button', { name: 'Réinitialiser' })).toBeEnabled();
	});

	it('Réinitialiser vide les champs et les personnes comme la référence', async () => {
		installHandlers();

		const view = await renderPage();
		const title = await view.findByRole('textbox', { name: 'Titre' });
		await fireEvent.input(title, { target: { value: 'Brouillon' } });

		await fireEvent.click(view.getByRole('button', { name: 'Réinitialiser' }));

		expect(title).toHaveValue('');
		expect(view.getByRole('textbox', { name: 'Titre de tri' })).toHaveValue('');
		expect(view.queryByText('Actrice')).not.toBeInTheDocument();
		// Le type de contenu reste affiché (la référence ne le vide pas).
		expect(view.getByRole('combobox', { name: 'Type de contenu' })).toHaveValue('movies');
	});
});

describe('éditeur de métadonnées — sauvegarde', () => {
	it('envoie les champs modifiés puis réaffiche l’état serveur et le succès', async () => {
		let savedName = 'Le Film';
		let posted: Record<string, unknown> | null = null;

		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items/${ITEM_ID}`, () =>
				HttpResponse.json(movie({ Name: savedName }))
			),
			http.get(`${JELLYFIN_ORIGIN}/Items/${ITEM_ID}/MetadataEditor`, () =>
				HttpResponse.json(EDITOR_INFO)
			),
			http.get(`${JELLYFIN_ORIGIN}/Items/${ITEM_ID}/Images`, () => HttpResponse.json([])),
			http.get(`${JELLYFIN_ORIGIN}/Items/${ITEM_ID}/RemoteImages/Providers`, () =>
				HttpResponse.json([])
			),
			http.post(`${JELLYFIN_ORIGIN}/Items/${ITEM_ID}`, async ({ request }) => {
				posted = (await request.json()) as Record<string, unknown>;
				savedName = String(posted.Name);
				return new HttpResponse(null, { status: 204 });
			})
		);

		const view = await renderPage();
		const title = await view.findByRole('textbox', { name: 'Titre' });

		await fireEvent.input(title, { target: { value: 'Nouveau titre' } });
		await fireEvent.click(view.getByRole('button', { name: 'Sauvegarder' }));

		await waitFor(() => expect(view.getByText('Métadonnées enregistrées.')).toBeInTheDocument());
		expect(posted).toMatchObject({ Name: 'Nouveau titre', Overview: '' });
		expect(view.getByRole('textbox', { name: 'Titre' })).toHaveValue('Nouveau titre');
	});

	it('refuse un titre vide sans appel réseau', async () => {
		let posted = false;
		installHandlers();
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Items/${ITEM_ID}`, () => {
				posted = true;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const view = await renderPage();
		const title = await view.findByRole('textbox', { name: 'Titre' });

		await fireEvent.input(title, { target: { value: '   ' } });
		await fireEvent.click(view.getByRole('button', { name: 'Sauvegarder' }));

		expect(await view.findByText('Le titre est obligatoire.')).toBeInTheDocument();
		expect(posted).toBe(false);
	});

	it('après une erreur de sauvegarde, revient à l’état serveur', async () => {
		installHandlers();
		server.use(
			http.post(
				`${JELLYFIN_ORIGIN}/Items/${ITEM_ID}`,
				() => new HttpResponse(null, { status: 500 })
			)
		);

		const view = await renderPage();
		const title = await view.findByRole('textbox', { name: 'Titre' });

		await fireEvent.input(title, { target: { value: 'Modification perdue' } });
		await fireEvent.click(view.getByRole('button', { name: 'Sauvegarder' }));

		expect(await view.findByText(/l’enregistrement a échoué/i)).toBeInTheDocument();
		await waitFor(() =>
			expect(view.getByRole('textbox', { name: 'Titre' })).toHaveValue('Le Film')
		);
	});
});

describe('éditeur de métadonnées — garde des modifications', () => {
	it('demande confirmation avant de quitter une page modifiée', async () => {
		installHandlers();

		const view = await renderPage();
		const title = await view.findByRole('textbox', { name: 'Titre' });
		await fireEvent.input(title, { target: { value: 'Brouillon' } });

		const anchor = document.createElement('a');
		anchor.href = '#/home';
		document.body.append(anchor);
		await fireEvent.click(anchor);

		expect(
			await view.findByRole('dialog', { name: 'Modifications non enregistrées' })
		).toBeInTheDocument();
		expect(
			within(view.getByRole('dialog')).getByRole('button', { name: 'Quitter sans enregistrer' })
		).toBeInTheDocument();

		anchor.remove();
	});
});

describe('éditeur de métadonnées — images', () => {
	it('liste les images existantes et supprime après confirmation', async () => {
		let deletedUrl = '';
		installHandlers();
		server.use(
			http.delete(`${JELLYFIN_ORIGIN}/Items/${ITEM_ID}/Images/:type`, ({ request }) => {
				deletedUrl = new URL(request.url).pathname;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const view = await renderPage();

		const standard = await view.findByTestId('standard-images');
		expect(within(standard).getByText('Principal')).toBeInTheDocument();
		expect(view.getByTestId('backdrop-images')).toBeInTheDocument();

		await fireEvent.click(within(standard).getByRole('button', { name: 'Supprimer cette image' }));
		const removeDialog = view.getByRole('dialog');
		await fireEvent.click(within(removeDialog).getByRole('button', { name: 'Supprimer' }));

		await waitFor(() => expect(deletedUrl).toBe(`/Items/${ITEM_ID}/Images/Primary`));
	});

	it('téléverse une image avec le type choisi', async () => {
		let uploadUrl = '';
		installHandlers();
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Items/${ITEM_ID}/Images/:type`, ({ request }) => {
				uploadUrl = new URL(request.url).pathname;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const view = await renderPage();
		await view.findByRole('heading', { level: 1, name: 'Le Film' });

		const uploadButtons = view.getAllByRole('button', { name: 'Ajouter une image' });
		await fireEvent.click(uploadButtons[0]);

		const dialog = await view.findByRole('dialog', { name: 'Téléverser une image' });
		const input = within(dialog).getByLabelText('Choisir une image') as HTMLInputElement;
		const file = new File(['png'], 'poster.png', { type: 'image/png' });
		await fireEvent.change(input, { target: { files: [file] } });

		const i18n = getI18nStore();
		await fireEvent.click(within(dialog).getByRole('button', { name: i18n.t('Upload') }));

		await waitFor(() => expect(uploadUrl).toBe(`/Items/${ITEM_ID}/Images/Primary`));
	});

	it('recherche et télécharge une image distante', async () => {
		let downloadUrl = '';
		installHandlers({ providers: [{ Name: 'TheMovieDb' }] });
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items/${ITEM_ID}/RemoteImages`, () =>
				HttpResponse.json({
					Images: [
						{
							ProviderName: 'TheMovieDb',
							Url: 'https://image.tmdb.org/poster.jpg',
							ThumbnailUrl: 'https://image.tmdb.org/poster-small.jpg',
							Type: 'Primary',
							Width: 680,
							Height: 1000
						}
					],
					TotalRecordCount: 1,
					Providers: ['TheMovieDb']
				})
			),
			http.post(`${JELLYFIN_ORIGIN}/Items/${ITEM_ID}/RemoteImages/Download`, ({ request }) => {
				downloadUrl = request.url;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const view = await renderPage();
		await view.findByRole('heading', { level: 1, name: 'Le Film' });

		const [searchButton] = view.getAllByRole('button', { name: 'Rechercher' });
		await fireEvent.click(searchButton);

		const dialog = await view.findByRole('dialog', { name: 'Rechercher une image distante' });
		const result = await within(dialog).findByTestId('remote-images');
		await within(result).findByText('TheMovieDb');

		await fireEvent.click(within(dialog).getByRole('button', { name: 'Télécharger cette image' }));

		await waitFor(() => {
			const url = new URL(downloadUrl);
			expect(url.pathname).toBe(`/Items/${ITEM_ID}/RemoteImages/Download`);
			expect(url.searchParams.get('imageUrl')).toBe('https://image.tmdb.org/poster.jpg');
		});
	});
});

describe('éditeur de métadonnées — personnes', () => {
	it('ajoute une personne et l’inclut dans la sauvegarde', async () => {
		let postedPeople: unknown = null;
		installHandlers();
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Items/${ITEM_ID}`, async ({ request }) => {
				const body = (await request.json()) as { People?: unknown };
				postedPeople = body.People;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const view = await renderPage();
		await view.findByRole('heading', { level: 1, name: 'Le Film' });

		const peopleSection = view.getByRole('region', { name: 'Personnes' });
		await fireEvent.click(
			within(peopleSection).getByRole('button', { name: 'Ajouter à Personnes' })
		);

		const dialog = await view.findByRole('dialog', { name: 'Modifier' });
		await fireEvent.input(within(dialog).getByLabelText('Nom'), {
			target: { value: 'Réalisatrice' }
		});
		await fireEvent.click(within(dialog).getByRole('button', { name: 'Sauvegarder' }));

		await waitFor(() =>
			expect(within(peopleSection).getByText('Réalisatrice')).toBeInTheDocument()
		);

		await fireEvent.click(view.getByRole('button', { name: 'Sauvegarder' }));
		await waitFor(() => expect(postedPeople).not.toBeNull());
		expect(postedPeople).toEqual(
			expect.arrayContaining([expect.objectContaining({ Name: 'Réalisatrice' })])
		);
	});
});

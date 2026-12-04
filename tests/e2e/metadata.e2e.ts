import { expect, test, type Page, type Route } from '@playwright/test';
import { mkdirSync } from 'node:fs';

import type { BaseItemDto, MetadataEditorInfo } from '@jellyfin/sdk/lib/generated-client/models';

import { createHtmlValidator, messagesOf } from '../helpers/html';
import { resumeMovie } from '../fixtures/api/home';
import { signInWithFixture } from './session';

// Les images passent par le mock de l'accueil ; le service worker n'a rien à y faire.
test.use({ serviceWorkers: 'block' });

const ITEM_ID = '7a6b5c4d3e2f10908172a3b4c5d6e7f8';
const ORIGIN = process.env.E2E_ORIGIN ?? 'http://127.0.0.1:4173';
const SCREENSHOTS = 'qa/visual/metadata-editor';

mkdirSync(SCREENSHOTS, { recursive: true });

const ITEM: BaseItemDto = {
	...resumeMovie,
	Overview:
		'Un programmeur informatique découvre que la réalité qu’il connaît n’est qu’une simulation nommée la Matrice.',
	OriginalTitle: 'The Matrix',
	OriginalLanguage: 'en',
	ForcedSortName: 'Matrix, The',
	CommunityRating: 8.7,
	CriticRating: 83,
	OfficialRating: '12',
	Genres: ['Action', 'Science-Fiction'],
	Tags: ['cyberpunk', 'classique'],
	Studios: [{ Name: 'Warner Bros.' }],
	Taglines: ['Bienvenue dans le désert du réel.'],
	ProviderIds: { Imdb: 'tt0133093', Tmdb: '603' },
	DateCreated: '2021-05-04T10:00:00.0000000Z',
	LockedFields: [],
	People: [
		{ Name: 'Lana Wachowski', Type: 'Director', Role: null },
		{ Name: 'Keanu Reeves', Type: 'Actor', Role: 'Neo' }
	]
};

const EDITOR_INFO: MetadataEditorInfo = {
	ContentType: 'movies',
	ContentTypeOptions: [{ Name: 'Films', Value: 'movies' }],
	Cultures: [
		{ TwoLetterISOLanguageName: 'fr', DisplayName: 'Français' },
		{ TwoLetterISOLanguageName: 'en', DisplayName: 'English' }
	],
	Countries: [{ TwoLetterISORegionName: 'BE', DisplayName: 'Belgique' }],
	ParentalRatingOptions: [{ Name: '12' }, { Name: '16' }],
	ExternalIdInfos: [
		{ Key: 'Imdb', Name: 'IMDb', Type: 'Movie' },
		{ Key: 'Tmdb', Name: 'TheMovieDb', Type: 'Movie' }
	]
};

const IMAGES = [
	{ ImageType: 'Primary', ImageIndex: 0, Width: 680, Height: 1000 },
	{ ImageType: 'Logo', ImageIndex: 0, Width: 800, Height: 310 },
	{ ImageType: 'Backdrop', ImageIndex: 0, Width: 1920, Height: 1080 },
	{ ImageType: 'Backdrop', ImageIndex: 1, Width: 1920, Height: 1080 }
];

interface MetadataState {
	item: BaseItemDto;
	failSave: boolean;
	update: Record<string, unknown> | null;
	downloadUrl: string;
	applied: Record<string, unknown> | null;
}

function json(route: Route, body: unknown, status = 200): Promise<void> {
	return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
}

/**
 * Routes de l'éditeur de métadonnées.
 *
 * À enregistrer **après** `signInWithFixture` : nos réponses pour l'upload et la
 * suppression d'images doivent primer sur le mock générique `**\/Images/**` de
 * l'accueil ; les requêtes binaires d'images lui sont rendues par `fallback()`.
 */
async function mockMetadataRoutes(page: Page): Promise<MetadataState> {
	const state: MetadataState = {
		item: { ...ITEM },
		failSave: false,
		update: null,
		downloadUrl: '',
		applied: null
	};

	await page.route(
		(url) => url.pathname.startsWith('/Items'),
		async (route) => {
			const request = route.request();
			const url = new URL(request.url());
			const path = url.pathname;
			const method = request.method();

			if (path === '/Items/RemoteSearch/Movie' && method === 'POST') {
				return json(route, [
					{
						Name: 'The Matrix',
						ProductionYear: 1999,
						SearchProviderName: 'TheMovieDb',
						ImageUrl: `${ORIGIN}/Items/${ITEM_ID}/Images/Primary?identify=1`
					}
				]);
			}

			if (path === `/Items/RemoteSearch/Apply/${ITEM_ID}` && method === 'POST') {
				state.applied = request.postDataJSON() as Record<string, unknown>;
				return route.fulfill({ status: 204, body: '' });
			}

			if (path === `/Items/${ITEM_ID}/MetadataEditor`) return json(route, EDITOR_INFO);
			if (path === `/Items/${ITEM_ID}/Images` && method === 'GET') return json(route, IMAGES);
			if (path === `/Items/${ITEM_ID}/Images` && method === 'POST') {
				return route.fulfill({ status: 204, body: '' });
			}
			if (path.startsWith(`/Items/${ITEM_ID}/Images/`) && method === 'DELETE') {
				return route.fulfill({ status: 204, body: '' });
			}
			if (path.startsWith(`/Items/${ITEM_ID}/Images/`) && method === 'POST') {
				return route.fulfill({ status: 204, body: '' });
			}
			if (path === `/Items/${ITEM_ID}/RemoteImages/Providers`) {
				return json(route, [{ Name: 'TheMovieDb', SupportedImages: [] }]);
			}
			if (path === `/Items/${ITEM_ID}/RemoteImages` && method === 'GET') {
				return json(route, {
					Images: [
						{
							ProviderName: 'TheMovieDb',
							Url: 'https://image.tmdb.org/t/p/original/matrix.jpg',
							ThumbnailUrl: `${ORIGIN}/Items/${ITEM_ID}/Images/Primary?remote=1`,
							Type: 'Primary',
							Width: 680,
							Height: 1000,
							Language: 'en'
						}
					],
					TotalRecordCount: 1,
					Providers: ['TheMovieDb']
				});
			}
			if (path === `/Items/${ITEM_ID}/RemoteImages/Download`) {
				state.downloadUrl = request.url();
				return route.fulfill({ status: 204, body: '' });
			}
			if (path === `/Items/${ITEM_ID}/Refresh`) {
				return route.fulfill({ status: 204, body: '' });
			}
			if (path === `/Items/${ITEM_ID}/ContentType`) {
				return route.fulfill({ status: 204, body: '' });
			}

			if (path === `/Items/${ITEM_ID}` && method === 'GET') {
				return json(route, state.item);
			}

			if (path === `/Items/${ITEM_ID}` && method === 'POST') {
				if (state.failSave) return route.fulfill({ status: 500, body: '' });
				state.update = request.postDataJSON() as Record<string, unknown>;
				state.item = { ...state.item, ...state.update };
				return route.fulfill({ status: 204, body: '' });
			}

			// Requête binaire d'image : laisse le mock de l'accueil la servir.
			if (path.startsWith(`/Items/${ITEM_ID}/Images/`)) return route.fallback();

			return route.fallback();
		}
	);

	return state;
}

test.beforeEach(async ({ page }) => {
	// Session d'abord : les routes de l'éditeur, enregistrées après, priment sur
	// le mock générique des images.
	await signInWithFixture(page);
});

async function openEditor(page: Page): Promise<MetadataState> {
	const state = await mockMetadataRoutes(page);
	await page.goto(`/web/#/metadata?id=${ITEM_ID}`);
	await expect(page.getByRole('heading', { level: 1, name: 'The Matrix' })).toBeVisible();
	return state;
}

function watchConsole(page: Page) {
	const consoleErrors: string[] = [];
	const pageErrors: string[] = [];

	page.on('console', (message) => {
		if (message.type() === 'error') consoleErrors.push(message.text());
	});
	page.on('pageerror', (error) => pageErrors.push(error.message));

	return { consoleErrors, pageErrors };
}

test('affiche les champs, les listes et les images de l’élément', async ({ page }) => {
	const { consoleErrors, pageErrors } = watchConsole(page);
	await openEditor(page);

	await expect(page.getByRole('textbox', { name: 'Titre', exact: true })).toHaveValue('The Matrix');
	await expect(page.getByRole('textbox', { name: 'Synopsis' })).toHaveValue(/simulation/);
	await expect(page.getByRole('textbox', { name: /^ID IMDb/i })).toHaveValue('tt0133093');
	await expect(page.getByText('Science-Fiction')).toBeVisible();
	await expect(page.getByText('Keanu Reeves')).toBeVisible();
	await expect(page.getByTestId('standard-images').getByRole('img')).toHaveCount(2);
	await expect(page.getByTestId('backdrop-images').getByRole('img')).toHaveCount(2);

	expect(consoleErrors).toEqual([]);
	expect(pageErrors).toEqual([]);
});

test('lit la date d’ajout et n’active Sauvegarder qu’après une modification', async ({ page }) => {
	await openEditor(page);

	const save = page.getByRole('button', { name: 'Sauvegarder' });
	await expect(page.getByLabel("Date d'ajout")).toHaveValue('2021-05-04');
	await expect(save).toBeDisabled();
	await expect(page.getByRole('button', { name: 'Réinitialiser' })).toBeDisabled();

	await page.getByRole('textbox', { name: 'Titre', exact: true }).fill('The Matrix 2');

	await expect(save).toBeEnabled();
	await expect(page.getByRole('button', { name: 'Réinitialiser' })).toBeEnabled();
});

test('enregistre les métadonnées et affiche le succès', async ({ page }) => {
	const state = await openEditor(page);

	const title = page.getByRole('textbox', { name: 'Titre', exact: true });
	await title.fill('The Matrix — édition');
	await page.getByRole('button', { name: 'Sauvegarder' }).click();

	await expect(page.getByText('Métadonnées enregistrées.')).toBeVisible();
	expect(state.update).toMatchObject({ Name: 'The Matrix — édition' });
	await expect(title).toHaveValue('The Matrix — édition');
});

test('refuse la sauvegarde d’un titre vide', async ({ page }) => {
	const state = await openEditor(page);

	await page.getByRole('textbox', { name: 'Titre', exact: true }).fill('   ');
	await page.getByRole('button', { name: 'Sauvegarder' }).click();

	await expect(page.getByText('Le titre est obligatoire.')).toBeVisible();
	expect(state.update).toBeNull();
});

test('revient à l’état serveur après une erreur de sauvegarde', async ({ page }) => {
	const state = await openEditor(page);
	state.failSave = true;

	const title = page.getByRole('textbox', { name: 'Titre', exact: true });
	await title.fill('Modification perdue');
	await page.getByRole('button', { name: 'Sauvegarder' }).click();

	await expect(page.getByText(/l’enregistrement a échoué/i)).toBeVisible();
	await expect(title).toHaveValue('The Matrix');
});

test('demande confirmation avant de quitter une page modifiée', async ({ page }) => {
	await openEditor(page);

	await page.getByRole('textbox', { name: 'Titre', exact: true }).fill('Brouillon');
	await page
		.getByRole('link', { name: /accueil/i })
		.first()
		.click();

	await expect(page.getByRole('dialog', { name: 'Modifications non enregistrées' })).toBeVisible();
	await page.getByRole('button', { name: 'Annuler' }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'The Matrix' })).toBeVisible();
});

test('téléverse puis supprime une image', async ({ page }) => {
	let uploaded = '';
	let deleted = '';

	page.on('request', (request) => {
		const path = new URL(request.url()).pathname;
		if (request.method() === 'POST' && path.startsWith(`/Items/${ITEM_ID}/Images/`)) {
			uploaded = path;
		}
		if (request.method() === 'DELETE') deleted = path;
	});

	await openEditor(page);

	await page.getByRole('button', { name: 'Ajouter une image' }).first().click();
	const uploadDialog = page.getByRole('dialog', { name: 'Téléverser une image' });
	await uploadDialog
		.getByLabel('Choisir une image')
		.setInputFiles('qa/fixtures/artwork/e2e/the-matrix.png');
	await uploadDialog.getByRole('button', { name: 'Téléverser' }).click();

	await expect.poll(() => uploaded).toBe(`/Items/${ITEM_ID}/Images/Primary`);

	await page
		.getByTestId('standard-images')
		.getByRole('button', { name: 'Supprimer cette image' })
		.last()
		.click();
	const confirm = page.getByRole('dialog', { name: 'Supprimer' });
	await confirm.getByRole('button', { name: 'Supprimer' }).click();

	await expect.poll(() => deleted).toBe(`/Items/${ITEM_ID}/Images/Logo/0`);
});

test('télécharge une image distante', async ({ page }) => {
	const state = await openEditor(page);

	await page.getByRole('button', { name: 'Rechercher' }).first().click();
	const dialog = page.getByRole('dialog', { name: 'Rechercher une image distante' });
	await expect(dialog.getByTestId('remote-images').getByText('TheMovieDb')).toBeVisible();

	await dialog.getByRole('button', { name: 'Télécharger cette image' }).click();

	await expect.poll(() => state.downloadUrl).toContain('/RemoteImages/Download');
	expect(decodeURIComponent(state.downloadUrl)).toContain(
		'imageUrl=https://image.tmdb.org/t/p/original/matrix.jpg'
	);
});

test('identifie l’élément depuis le menu Plus', async ({ page }) => {
	const state = await openEditor(page);

	await page.getByRole('button', { name: 'Autres actions' }).click();
	await page.getByRole('menuitem', { name: 'Identifier' }).click();

	const dialog = page.getByRole('dialog', { name: 'Identifier' });
	await dialog.getByLabel('Nom').fill('The Matrix');
	await dialog.getByRole('button', { name: 'Rechercher' }).click();

	const results = dialog.getByTestId('identify-results');
	await expect(results.getByText('TheMovieDb')).toBeVisible();
	await results
		.getByRole('button', { name: /The Matrix/ })
		.first()
		.click();
	await dialog.getByRole('button', { name: 'OK' }).click();

	await expect.poll(() => state.applied).not.toBeNull();
	expect(state.applied).toMatchObject({ Name: 'The Matrix', SearchProviderName: 'TheMovieDb' });
});

test('le DOM rendu de l’éditeur passe html-validate', async ({ page }) => {
	await openEditor(page);

	const report = await createHtmlValidator({ frameworkShell: true }).validateString(
		await page.content()
	);

	expect(messagesOf(report)).toEqual([]);
	expect(report.valid).toBe(true);
});

test.describe('captures visuelles', () => {
	for (const viewport of [
		{ width: 390, height: 844, label: '390x844' },
		{ width: 1440, height: 900, label: '1440x900' }
	] as const) {
		test(`formulaire rempli — ${viewport.label}`, async ({ page }) => {
			await page.setViewportSize(viewport);
			await openEditor(page);
			await page.screenshot({
				path: `${SCREENSHOTS}/formulaire-${viewport.label}.png`
			});
		});

		test(`section images — ${viewport.label}`, async ({ page }) => {
			await page.setViewportSize(viewport);
			await openEditor(page);

			await page.getByRole('heading', { level: 2, name: 'Images' }).scrollIntoViewIfNeeded();
			await page.screenshot({ path: `${SCREENSHOTS}/images-${viewport.label}.png` });
		});

		test(`erreur de sauvegarde — ${viewport.label}`, async ({ page }) => {
			await page.setViewportSize(viewport);
			const state = await openEditor(page);
			state.failSave = true;

			// Une modification active Sauvegarder (désactivé à l'ouverture).
			await page.getByRole('textbox', { name: 'Titre', exact: true }).fill('The Matrix 2');
			await page.getByRole('button', { name: 'Sauvegarder' }).click();
			await expect(page.getByText(/l’enregistrement a échoué/i)).toBeVisible();
			await page.screenshot({ path: `${SCREENSHOTS}/erreur-${viewport.label}.png` });
		});
	}

	test('focus clavier — 1440x900', async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await openEditor(page);

		await page.getByRole('textbox', { name: 'Titre', exact: true }).focus();
		await page.screenshot({ path: `${SCREENSHOTS}/focus-clavier-1440x900.png` });
	});
});

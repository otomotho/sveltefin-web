import { expect, test, type Page, type Route } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

import { DEMO_SERVER_ID, DEMO_USER_ID, userResponse } from '../fixtures/api';
import { createHtmlValidator, messagesOf } from '../helpers/html';
import { signInWithFixture } from './session';

const SCREENSHOTS = join('qa', 'visual', 'libraries');
const ORIGIN = process.env.E2E_ORIGIN ?? 'http://127.0.0.1:4173';

interface Folder {
	Name: string;
	CollectionType: string;
	Locations: string[];
	ItemId: string;
	PrimaryImageItemId: string | null;
}

interface ServerConfiguration {
	ServerName: string;
	UICulture: string;
	PreferredMetadataLanguage: string;
	MetadataCountryCode: string;
	DummyChapterDuration: number;
	ChapterImageResolution: string;
	EnableFolderView: boolean;
	DisplaySpecialsWithinSeasons: boolean;
	EnableGroupingMoviesIntoCollections: boolean;
	EnableGroupingShowsIntoCollections: boolean;
	EnableExternalContentInSuggestions: boolean;
	QuickConnectAvailable: boolean;
}

/**
 * Serveur Jellyfin en mémoire pour les écrans de médiathèques.
 *
 * L'ajout écrit réellement dans cet état, le scan est enregistré, et les vues
 * de l'utilisateur sont dérivées des mêmes dossiers : la bibliothèque ajoutée
 * côté admin apparaît côté utilisateur, sans serveur QA externe. Le scan réel
 * (indexation disque) n'est pas simulé : sa durée dépasse le budget Playwright,
 * et le contrat POST /Items/{id}/Refresh est couvert par les tests unitaires.
 */
async function mockLibraries(page: Page, origin = ORIGIN): Promise<void> {
	const folders: Folder[] = [
		{
			Name: 'Films',
			CollectionType: 'movies',
			Locations: ['/media/films'],
			ItemId: 'folder-films',
			PrimaryImageItemId: null
		},
		{
			Name: 'Séries',
			CollectionType: 'tvshows',
			Locations: ['/media/series'],
			ItemId: 'folder-series',
			PrimaryImageItemId: null
		}
	];

	const configuration: ServerConfiguration = {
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

	let metadata: Record<string, unknown> = {
		UseFileCreationTimeForDateAdded: false
	};
	let nfo: Record<string, unknown> = {
		UserId: '',
		ReleaseDateFormat: 'yyyy-MM-dd',
		SaveImagePathsInNfo: false,
		EnablePathSubstitution: false,
		EnableExtraThumbsDuplication: false
	};
	function viewsResponse() {
		return {
			Items: folders.map((folder) => ({
				Name: folder.Name,
				ServerId: DEMO_SERVER_ID,
				Id: folder.ItemId,
				SortName: folder.Name,
				IsFolder: true,
				Type: 'CollectionFolder',
				CollectionType: folder.CollectionType,
				UserData: {
					PlaybackPositionTicks: 0,
					PlayCount: 0,
					IsFavorite: false,
					Played: false,
					Key: folder.ItemId
				},
				ImageTags: {},
				BackdropImageTags: []
			})),
			TotalRecordCount: folders.length,
			StartIndex: 0
		};
	}

	function parseBody(request: { postData(): string | null }): Record<string, unknown> {
		return JSON.parse(request.postData() ?? '{}') as Record<string, unknown>;
	}

	function json(route: Route, body: unknown, status = 200): Promise<void> {
		return route.fulfill({
			status,
			contentType: 'application/json',
			body: JSON.stringify(body)
		});
	}

	await page.route(`${origin}/Library/VirtualFolders**`, async (route) => {
		const request = route.request();

		if (request.method() === 'GET') return json(route, folders);

		if (request.method() === 'DELETE') {
			const url = new URL(request.url());
			const index = folders.findIndex((folder) => folder.Name === url.searchParams.get('name'));
			if (index >= 0) folders.splice(index, 1);
			return route.fulfill({ status: 204, body: '' });
		}

		const url = new URL(request.url());
		const name = url.searchParams.get('name') ?? '';
		const collectionType = url.searchParams.get('collectionType');
		folders.push({
			Name: name,
			CollectionType: collectionType ?? '',
			Locations: url.searchParams.getAll('paths'),
			ItemId: `folder-${folders.length + 1}`,
			PrimaryImageItemId: null
		});
		return route.fulfill({ status: 204, body: '' });
	});

	await page.route(`${origin}/Library/VirtualFolders/Name**`, async (route) => {
		const url = new URL(route.request().url());
		const name = url.searchParams.get('name');
		const newName = url.searchParams.get('newName');
		const folder = folders.find((entry) => entry.Name === name);
		if (folder && newName) folder.Name = newName;
		return route.fulfill({ status: 204, body: '' });
	});

	await page.route(`${origin}/Items/*/Refresh**`, (route) =>
		route.fulfill({ status: 204, body: '' })
	);

	// La vue utilisateur suit le même état : la bibliothèque ajoutée apparaît.
	await page.route(`${origin}/UserViews**`, (route) => json(route, viewsResponse()));
	await page.route(/\/Users\/[^/]+\/Views$/, (route) => json(route, viewsResponse()));

	await page.route(`${origin}/System/Configuration**`, async (route) => {
		if (route.request().method() === 'GET') return json(route, configuration);
		Object.assign(configuration, parseBody(route.request()));
		return route.fulfill({ status: 204, body: '' });
	});
	await page.route(`${origin}/System/Configuration/metadata`, async (route) => {
		if (route.request().method() === 'GET') return json(route, metadata);
		metadata = parseBody(route.request());
		return route.fulfill({ status: 204, body: '' });
	});
	await page.route(`${origin}/System/Configuration/xbmcmetadata`, async (route) => {
		if (route.request().method() === 'GET') return json(route, nfo);
		nfo = parseBody(route.request());
		return route.fulfill({ status: 204, body: '' });
	});
	await page.route(`${origin}/Localization/Cultures`, (route) =>
		json(route, [
			{ DisplayName: 'Français', TwoLetterISOLanguageName: 'fr' },
			{ DisplayName: 'English', TwoLetterISOLanguageName: 'en' }
		])
	);
	await page.route(`${origin}/Localization/Countries`, (route) =>
		json(route, [
			{ DisplayName: 'Belgique', TwoLetterISORegionName: 'BE' },
			{ DisplayName: 'États-Unis', TwoLetterISORegionName: 'US' }
		])
	);
	await page.route(`${origin}/Users`, (route) =>
		json(route, [{ ...userResponse, Id: DEMO_USER_ID, Name: 'thomas' }])
	);

}

test.use({ serviceWorkers: 'block' });

test.describe('médiathèques — administration', () => {
	test.beforeEach(async ({ page }) => {
		await signInWithFixture(page);
		await mockLibraries(page);
	});

	test('liste, ajout, scan puis visibilité côté utilisateur', async ({ page }) => {
		await page.goto('/web/#/dashboard/libraries');

		await expect(page.getByRole('heading', { level: 3, name: 'Films' })).toBeVisible();
		await expect(page.getByRole('heading', { level: 3, name: 'Séries' })).toBeVisible();

		await page.getByRole('button', { name: 'Ajouter une médiathèque' }).click();
		await page.getByLabel('Nom', { exact: true }).fill('Documentaires');
		await page.getByLabel('Type de contenu', { exact: true }).selectOption('books');
		await page.getByLabel('Dossier', { exact: true }).fill('/media/docs');
		await page.getByRole('button', { name: 'Ajouter', exact: true }).click();

		await expect(page.getByRole('heading', { level: 3, name: 'Documentaires' })).toBeVisible();

		const scan = page.waitForRequest(
			(request) =>
				request.method() === 'POST' && /\/Items\/[^/]+\/Refresh/.test(request.url())
		);
		await page
			.getByRole('article', { name: 'Documentaires' })
			.getByRole('button', { name: 'Actualiser la médiathèque' })
			.click();
		await scan;

		await page.goto('/web/#/home');
		await expect(page.getByText('Documentaires').first()).toBeVisible();
	});

	test('suppression confirmée puis annulée', async ({ page }) => {
		await page.goto('/web/#/dashboard/libraries');
		const card = page.getByRole('article', { name: 'Films' });

		await card.getByRole('button', { name: 'Supprimer Films' }).click();
		await card.getByRole('button', { name: 'Annuler' }).click();
		await expect(page.getByRole('heading', { level: 3, name: 'Films' })).toBeVisible();

		await card.getByRole('button', { name: 'Supprimer Films' }).click();
		await card.getByRole('button', { name: 'Confirmer la suppression' }).click();
		await expect(page.getByRole('heading', { level: 3, name: 'Films' })).toHaveCount(0);
	});

	test('réglages d’affichage persistés côté serveur', async ({ page }) => {
		await page.goto('/web/#/dashboard/libraries/display');

		const folderView = page.getByLabel(
			'Afficher une vue par dossiers pour montrer les dossiers multimédias en intégralité'
		);
		await expect(folderView).toBeChecked();
		await folderView.uncheck();
		await page.getByRole('button', { name: 'Sauvegarder' }).click();
		await expect(page.getByText('Paramètres enregistrés.')).toBeVisible();

		await page.reload();
		await expect(
			page.getByLabel(
				'Afficher une vue par dossiers pour montrer les dossiers multimédias en intégralité'
			)
		).not.toBeChecked();
	});

	test('le DOM rendu passe html-validate, sans erreur console ni débordement', async ({
		page
	}) => {
		const consoleErrors: string[] = [];
		page.on('console', (message) => {
			if (message.type() === 'error') consoleErrors.push(message.text());
		});

		const routes = [
			'/web/#/dashboard/libraries',
			'/web/#/dashboard/libraries/display',
			'/web/#/dashboard/libraries/metadata',
			'/web/#/dashboard/libraries/nfo'
		];

		for (const width of [390, 1440]) {
			await page.setViewportSize({ width, height: 844 });
			for (const route of routes) {
				await page.goto(route);
				await expect(
					page
						.getByRole('button', { name: 'Sauvegarder' })
						.or(page.getByRole('button', { name: 'Ajouter une médiathèque' }))
				).toBeVisible();

				const overflow = await page.evaluate(
					() => document.documentElement.scrollWidth - document.documentElement.clientWidth
				);
				expect(overflow, `débordement à ${width}px sur ${route}`).toBe(0);

				const report = await createHtmlValidator({ frameworkShell: true }).validateString(
					await page.content()
				);
				expect(messagesOf(report)).toEqual([]);
			}
		}

		expect(consoleErrors).toEqual([]);
	});

	test('captures de la porte visuelle', async ({ page }) => {
		mkdirSync(SCREENSHOTS, { recursive: true });

		for (const viewport of [
			{ name: '390', width: 390, height: 844 },
			{ name: '1440', width: 1440, height: 900 }
		]) {
			await page.setViewportSize({ width: viewport.width, height: viewport.height });

			await page.goto('/web/#/dashboard/libraries');
			await expect(page.getByRole('heading', { level: 3, name: 'Films' })).toBeVisible();
			await page.screenshot({
				path: join(SCREENSHOTS, `${viewport.name}-liste.png`),
				fullPage: true
			});

			await page.getByRole('button', { name: 'Ajouter une médiathèque' }).click();
			await page.screenshot({
				path: join(SCREENSHOTS, `${viewport.name}-ajout.png`),
				fullPage: true
			});

			await page.goto('/web/#/dashboard/libraries/display');
			await expect(page.getByRole('button', { name: 'Sauvegarder' })).toBeVisible();
			await page.screenshot({
				path: join(SCREENSHOTS, `${viewport.name}-affichage.png`),
				fullPage: true
			});

			await page.goto('/web/#/dashboard/libraries/metadata');
			await expect(page.getByRole('button', { name: 'Sauvegarder' })).toBeVisible();
			await page.screenshot({
				path: join(SCREENSHOTS, `${viewport.name}-metadonnees.png`),
				fullPage: true
			});

			await page.goto('/web/#/dashboard/libraries/nfo');
			await expect(page.getByRole('button', { name: 'Sauvegarder' })).toBeVisible();
			await page.screenshot({
				path: join(SCREENSHOTS, `${viewport.name}-nfo.png`),
				fullPage: true
			});
		}
	});
});

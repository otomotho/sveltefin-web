import { describe, expect, it } from 'bun:test';
import { fireEvent, waitFor, within } from '@testing-library/svelte';
import { http, HttpResponse } from 'msw';

import { createJellyfinApiClient, type BaseItemDto } from '../../src/lib/api/index.js';
import ListPage from '../../src/lib/media-list/ListPage.svelte';
import { makeItem, makeLibrary } from '../factories/index.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';
import { renderWithProviders } from '../helpers/render';

setupJellyfinApi();

const USER_ID = 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f';
const FOLDER_ID = 'folder-saga';
const CHILD_FOLDER_ID = 'folder-90s';

const LIBRARY = makeLibrary({
	Id: 'library-videos',
	Name: 'Vidéos',
	CollectionType: 'folders',
	ParentId: undefined
});

const FOLDER = makeItem({
	Id: FOLDER_ID,
	Name: 'Saga',
	Type: 'Folder',
	IsFolder: true,
	ParentId: 'library-videos'
});

const CHILD_FOLDER = makeItem({
	Id: CHILD_FOLDER_ID,
	Name: 'Années 90',
	Type: 'Folder',
	IsFolder: true,
	ParentId: FOLDER_ID
});

const MATRIX = makeItem({
	Id: 'movie-matrix',
	Name: 'The Matrix',
	ParentId: FOLDER_ID,
	DateCreated: '2024-01-02T00:00:00.0000000Z',
	ProductionYear: 1999,
	RunTimeTicks: 81_600_000_000,
	CommunityRating: 8.7,
	Path: '/srv/media/films/the-matrix.mkv'
});

const ALIEN = makeItem({
	Id: 'movie-alien',
	Name: 'Alien',
	ParentId: FOLDER_ID,
	DateCreated: '2023-05-01T00:00:00.0000000Z',
	ProductionYear: 1979,
	RunTimeTicks: 7_020_000_000,
	CommunityRating: 8.1,
	Path: '/srv/media/films/alien.mkv'
});

function client() {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'list-token',
		deviceInfo: { id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', name: 'Bun test' },
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

interface Fixture {
	items: Record<string, BaseItemDto[]>;
	missing?: string[];
}

function serve(options: Fixture): { requests: URL[] } {
	const requests: URL[] = [];
	const folders = new Map<string, BaseItemDto>([
		[LIBRARY.Id!, LIBRARY],
		[FOLDER.Id!, FOLDER],
		[CHILD_FOLDER.Id!, CHILD_FOLDER]
	]);

	server.use(
		http.get(`${JELLYFIN_ORIGIN}/Items`, ({ request }) => {
			const url = new URL(request.url);
			requests.push(url);
			const parentId = url.searchParams.get('parentId') ?? '';
			const all = options.items[parentId] ?? [];
			const startIndex = Number(url.searchParams.get('startIndex') ?? '0');
			const limit = Number(url.searchParams.get('limit') ?? '100');
			return HttpResponse.json({
				Items: all.slice(startIndex, startIndex + limit),
				TotalRecordCount: all.length,
				StartIndex: startIndex
			});
		}),
		http.get(`${JELLYFIN_ORIGIN}/Items/Filters`, () =>
			HttpResponse.json({
				Genres: ['Action', 'Drame'],
				OfficialRatings: ['R'],
				Tags: ['noir'],
				Years: [1999, 1979]
			})
		),
		http.get(`${JELLYFIN_ORIGIN}/Items/Filters2`, () =>
			HttpResponse.json({
				AudioLanguages: [{ Name: 'eng', Value: 'English' }],
				SubtitleLanguages: [{ Name: 'fra', Value: 'French' }]
			})
		),
		http.get(`${JELLYFIN_ORIGIN}/Persons`, () =>
			HttpResponse.json({ Items: [], TotalRecordCount: 0 })
		),
		http.get(`${JELLYFIN_ORIGIN}/Items/:itemId`, ({ params }) => {
			const id = String(params.itemId);
			if (options.missing?.includes(id)) return new HttpResponse(null, { status: 404 });
			const item = folders.get(id);
			if (!item) return new HttpResponse(null, { status: 404 });
			return HttpResponse.json(item);
		})
	);

	return { requests };
}

async function renderList(
	props: {
		parentId?: string | null;
		type?: string | null;
		hash?: string;
	} = {}
) {
	let hash = props.hash ?? '';
	const adapter = {
		read: () => hash,
		write: (next: string) => {
			hash = next;
		}
	};

	const view = await renderWithProviders(ListPage, {
		props: {
			parentId: props.parentId ?? FOLDER_ID,
			type: props.type ?? null,
			client: client(),
			userId: USER_ID,
			url: adapter
		}
	});

	return { view, adapter, read: () => hash };
}

const FULL_TREE: Record<string, BaseItemDto[]> = {
	[FOLDER_ID]: [MATRIX, CHILD_FOLDER, ALIEN],
	[CHILD_FOLDER_ID]: [ALIEN],
	['library-videos']: [FOLDER, MATRIX]
};

describe('page #/list — colonnes et navigation', () => {
	it('affiche les cinq colonnes conformes et les lignes du dossier', async () => {
		serve({ items: FULL_TREE });
		const { view } = await renderList();

		expect(await view.findByRole('heading', { level: 1, name: 'Saga' })).toBeInTheDocument();
		expect(view.getByRole('columnheader', { name: 'Nom' })).toBeInTheDocument();
		expect(view.getByRole('columnheader', { name: 'Année' })).toBeInTheDocument();
		expect(view.getByRole('columnheader', { name: 'Durée' })).toBeInTheDocument();
		expect(view.getByRole('columnheader', { name: 'Note de la communauté' })).toBeInTheDocument();
		expect(view.getByRole('columnheader', { name: "Date d'ajout" })).toBeInTheDocument();

		const rows = await view.findAllByTestId('media-list-item');
		expect(rows).toHaveLength(3);
		expect(rows[0]).toHaveTextContent('The Matrix');
		expect(rows[0]).toHaveTextContent('1999');
		expect(rows[0]).toHaveTextContent('2:16:00');
		expect(rows[0]).toHaveTextContent('8,7');
		expect(rows[0]).toHaveTextContent('02/01/2024');
	});

	it('propose favori et vu sur chaque ligne, avec le résultat de l’action', async () => {
		serve({ items: FULL_TREE });
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/UserFavoriteItems/movie-matrix`, () =>
				HttpResponse.json({ IsFavorite: true })
			)
		);
		const { view } = await renderList();

		const rows = await view.findAllByTestId('media-list-item');
		const favorite = within(rows[0]!).getByTestId('media-list-favorite');
		expect(within(rows[0]!).getByTestId('media-list-played')).toBeInTheDocument();
		expect(favorite).toHaveAttribute('aria-pressed', 'false');

		await fireEvent.click(favorite);

		await waitFor(() => expect(favorite).toHaveAttribute('aria-pressed', 'true'));
		expect(view.getByRole('columnheader', { name: 'Actions' })).toBeInTheDocument();
	});

	it('une ligne dossier descend dans #/list, une ligne média ouvre les détails', async () => {
		serve({ items: FULL_TREE });
		const { view } = await renderList();

		await view.findAllByTestId('media-list-item');
		const folderLink = view.getByRole('link', { name: /Années 90/ });
		expect(folderLink).toHaveAttribute('href', `#/list?parentId=${CHILD_FOLDER_ID}`);

		const movieLink = view.getByRole('link', { name: /The Matrix/ });
		expect(movieLink).toHaveAttribute('href', '#/details?id=movie-matrix');
	});

	it('ne divulgue jamais le chemin absolu serveur', async () => {
		serve({ items: FULL_TREE });
		const { view } = await renderList();

		await view.findAllByTestId('media-list-item');
		expect(view.container.textContent).not.toContain('/srv/media');
	});

	it('affiche le fil d’Ariane et ramène au dossier parent', async () => {
		serve({ items: FULL_TREE });
		const { view } = await renderList();

		const breadcrumb = await view.findByTestId('media-list-breadcrumb');
		expect(breadcrumb).toHaveTextContent('Vidéos');
		expect(breadcrumb).toHaveTextContent('Saga');
		expect(view.getByRole('link', { name: 'Vidéos' })).toHaveAttribute(
			'href',
			'#/list?parentId=library-videos'
		);
		expect(within(breadcrumb).getByText('Saga')).toHaveAttribute('aria-current', 'page');

		expect(view.getByTestId('media-list-back')).toHaveAttribute(
			'href',
			'#/list?parentId=library-videos'
		);
	});
});

describe('#/list — tri par colonne', () => {
	it('premier clic : tri croissant, second clic : décroissant, indicateur à jour', async () => {
		const { requests } = serve({ items: FULL_TREE });
		const { view } = await renderList();

		await view.findAllByTestId('media-list-item');
		const year = await view.findByTestId('media-list-sort-year');
		await fireEvent.click(year);

		await waitFor(() =>
			expect(requests.at(-1)?.searchParams.getAll('sortBy')).toEqual([
				'ProductionYear',
				'SortName'
			])
		);
		expect(requests.at(-1)?.searchParams.getAll('sortOrder')).toEqual(['Ascending']);
		await waitFor(() =>
			expect(view.getByRole('columnheader', { name: 'Année' })).toHaveAttribute(
				'aria-sort',
				'ascending'
			)
		);

		await waitFor(() => expect(requests.at(-1)?.searchParams.getAll('sortOrder')).toEqual(['Ascending']));
		await view.findAllByTestId('media-list-item');
		await fireEvent.click(view.getByTestId('media-list-sort-year'));
		await waitFor(() =>
			expect(requests.at(-1)?.searchParams.getAll('sortOrder')).toEqual(['Descending'])
		);
		expect(view.getByRole('columnheader', { name: 'Année' })).toHaveAttribute(
			'aria-sort',
			'descending'
		);
	});

	it('changer de colonne repart en croissant', async () => {
		const { requests } = serve({ items: FULL_TREE });
		const { view } = await renderList();

		await view.findAllByTestId('media-list-item');
		await fireEvent.click(view.getByTestId('media-list-sort-year'));
		await view.findAllByTestId('media-list-item');
		await fireEvent.click(view.getByTestId('media-list-sort-year'));
		await view.findAllByTestId('media-list-item');
		await fireEvent.click(view.getByTestId('media-list-sort-runtime'));

		await waitFor(() =>
			expect(requests.at(-1)?.searchParams.getAll('sortBy')).toEqual(['Runtime', 'SortName'])
		);
		expect(requests.at(-1)?.searchParams.getAll('sortOrder')).toEqual(['Ascending']);
	});
});

describe('#/list — sélection multiple', () => {
	it('tout, partiel, aucun, avec compteur', async () => {
		serve({ items: FULL_TREE });
		const { view } = await renderList();

		const boxes = await view.findAllByTestId('media-list-checkbox');
		expect(boxes).toHaveLength(3);
		expect(view.queryByTestId('media-list-selection-count')).toBeNull();

		await fireEvent.click(boxes[0]!);
		expect(view.getByTestId('media-list-selection-count')).toHaveTextContent('1 sélectionné');
		expect(view.getByRole('checkbox', { name: /Tout sélectionner/ })).toHaveProperty(
			'indeterminate',
			true
		);

		await fireEvent.click(view.getByRole('checkbox', { name: /Tout sélectionner/ }));
		expect(view.getByTestId('media-list-selection-count')).toHaveTextContent('3 sélectionné');
		for (const box of view.getAllByTestId('media-list-checkbox')) {
			expect(box).toBeChecked();
		}
		expect(view.getByRole('checkbox', { name: /Tout sélectionner/ })).toHaveProperty(
			'indeterminate',
			false
		);

		await fireEvent.click(view.getAllByTestId('media-list-checkbox')[1]!);
		expect(view.getByTestId('media-list-selection-count')).toHaveTextContent('2 sélectionné');
		expect(view.getByRole('checkbox', { name: /Tout sélectionner/ })).toHaveProperty(
			'indeterminate',
			true
		);

		await fireEvent.click(view.getByRole('button', { name: /Effacer la sélection/ }));
		expect(view.queryByTestId('media-list-selection-count')).toBeNull();
		for (const box of view.getAllByTestId('media-list-checkbox')) {
			expect(box).not.toBeChecked();
		}
	});
});

describe('#/list — filtres, état d’URL et états', () => {
	it('un filtre repart de la première page et s’écrit dans l’URL', async () => {
		const { requests } = serve({ items: { [FOLDER_ID]: [MATRIX] } });
		const { view, read } = await renderList();

		await view.findByTestId('media-grid-filter-bar');
		await fireEvent.click(view.getByRole('button', { name: /Filtrer/ }));
		await fireEvent.click(view.getByRole('checkbox', { name: 'Action' }));

		await waitFor(() =>
			expect(requests.at(-1)?.searchParams.getAll('genres')).toEqual(['Action'])
		);
		const params = new URLSearchParams(read().split('?')[1]);
		expect(params.getAll('filters')).toEqual(['genres:Action']);
		expect(params.get('startIndex')).toBe('0');
		expect(params.get('parentId')).toBe(FOLDER_ID);
		expect(view.getByTestId('media-grid-filter-chips')).toHaveTextContent('Action');
	});

	it('restaure tri et page depuis un lien partagé', async () => {
		const { requests } = serve({ items: FULL_TREE });
		const { view } = await renderList({
			hash: `#/list?parentId=${FOLDER_ID}&sortBy=DateCreated&sortBy=SortName&sortOrder=Descending&startIndex=100`
		});

		await view.findAllByTestId('media-list-item');
		expect(requests[0]?.searchParams.getAll('sortBy')).toEqual(['DateCreated', 'SortName']);
		expect(requests[0]?.searchParams.getAll('sortOrder')).toEqual(['Descending']);
		expect(view.getByRole('columnheader', { name: "Date d'ajout" })).toHaveAttribute(
			'aria-sort',
			'descending'
		);
	});

	it('vue grille : réutilise la grille existante, sans tableau', async () => {
		serve({ items: FULL_TREE });
		const { view } = await renderList({
			hash: `#/list?parentId=${FOLDER_ID}&view=grid`
		});

		expect(await view.findByTestId('media-grid')).toBeInTheDocument();
		expect(view.queryByTestId('media-list')).toBeNull();
		expect(await view.findAllByTestId('media-grid-item')).toHaveLength(3);
	});

	it('dossier vide : état vide explicite', async () => {
		serve({ items: { [FOLDER_ID]: [] } });
		const { view } = await renderList();

		expect(
			await view.findByRole('heading', {
				level: 2,
				name: "Aucun article n'est actuellement disponible."
			})
		).toBeInTheDocument();
	});

	it('dossier 404 : erreur typée, sans liste', async () => {
		serve({ items: {}, missing: [FOLDER_ID] });
		const { view } = await renderList();

		expect(await view.findByRole('alert')).toHaveTextContent('Une erreur est survenue');
		expect(view.getByRole('alert')).toHaveTextContent('Le contenu demandé n’existe pas.');
		expect(view.queryByTestId('media-list-item')).toBeNull();
	});
});

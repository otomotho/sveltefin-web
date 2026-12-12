import { describe, expect, it } from 'bun:test';
import { fireEvent, waitFor, within } from '@testing-library/svelte';
import { http, HttpResponse } from 'msw';

import { createJellyfinApiClient, type BaseItemDto } from '../../src/lib/api/index.js';
import MediaGridPage from '../../src/lib/media-grid/MediaGridPage.svelte';
import { createPrefsStore } from '../../src/lib/prefs/index.js';
import { memoryStorage } from '../helpers/memory-storage';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';
import { renderWithProviders } from '../helpers/render';

setupJellyfinApi();

const USER_ID = 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f';

const LEGACY_FILTERS = {
	Genres: ['Action', 'Drame'],
	Tags: ['noir'],
	OfficialRatings: ['PG-13', 'R'],
	Years: [1999, 2003]
};

const MODERN_FILTERS = {
	Genres: [{ Id: 'genre-1', Name: 'Action' }],
	Tags: ['noir'],
	AudioLanguages: [{ Name: 'eng', Value: 'English' }],
	SubtitleLanguages: [{ Name: 'fra', Value: 'French' }]
};

function client() {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'grid-token',
		deviceInfo: { id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', name: 'Bun test' },
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

function items(count: number): BaseItemDto[] {
	return Array.from({ length: count }, (_, index) => ({
		Id: `movie-${index}`,
		Name: `Film ${index}`,
		Type: 'Movie',
		MediaType: 'Video',
		ProductionYear: index % 2 === 0 ? 1999 : 2003,
		Genres: ['Action'],
		OfficialRating: index % 2 === 0 ? 'PG-13' : 'R',
		ImageTags: { Primary: `tag-${index}` }
	}));
}

function serve(pageItems: BaseItemDto[], requests: URL[]): void {
	server.use(
		http.get(`${JELLYFIN_ORIGIN}/Items`, ({ request }) => {
			const url = new URL(request.url);
			requests.push(url);
			const startIndex = Number(url.searchParams.get('startIndex') ?? '0');
			const genres = url.searchParams.getAll('genres');
			const years = url.searchParams.getAll('years').map(Number);
			const filtered = pageItems.filter(
				(item) =>
					(genres.length === 0 || genres.some((genre) => item.Genres?.includes(genre))) &&
					(years.length === 0 || years.includes(item.ProductionYear ?? 0))
			);
			const limit = Number(url.searchParams.get('limit') ?? '100');
			return HttpResponse.json({
				Items: filtered.slice(startIndex, startIndex + limit),
				TotalRecordCount: filtered.length,
				StartIndex: startIndex
			});
		}),
		http.get(`${JELLYFIN_ORIGIN}/Items/Filters`, () => HttpResponse.json(LEGACY_FILTERS)),
		http.get(`${JELLYFIN_ORIGIN}/Items/Filters2`, () => HttpResponse.json(MODERN_FILTERS)),
		http.get(`${JELLYFIN_ORIGIN}/Studios`, () =>
			HttpResponse.json({
				Items: [
					{ Id: 'studio-1', Name: 'Warner' },
					{ Id: 'studio-2', Name: 'A24' }
				],
				TotalRecordCount: 2
			})
		),
		http.get(`${JELLYFIN_ORIGIN}/Persons`, () =>
			HttpResponse.json({
				Items: [
					{ Id: 'person-1', Name: 'Keanu Reeves' },
					{ Id: 'person-2', Name: 'Carrie-Anne Moss' }
				],
				TotalRecordCount: 2
			})
		)
	);
}

interface FakeUrl {
	hash: string;
	read(): string;
	write(hash: string): void;
}

async function renderPage(
	options: { storage?: ReturnType<typeof memoryStorage>; hash?: string } = {}
) {
	const storage = options.storage ?? memoryStorage();
	const url: FakeUrl = {
		hash: options.hash ?? '',
		read() {
			return this.hash;
		},
		write(hash: string) {
			this.hash = hash;
		}
	};
	const view = await renderWithProviders(MediaGridPage, {
		props: {
			routeId: 'movies' as const,
			client: client(),
			userId: USER_ID,
			prefs: createPrefsStore({ storage, userId: USER_ID }),
			storage,
			url
		}
	});
	return { view, url };
}

function urlState(hash: string) {
	const index = hash.indexOf('?');
	return new URLSearchParams(index >= 0 ? hash.slice(index + 1) : '');
}

describe('page de grille — barre de filtres', () => {
	it('ouvre le panneau, applique un genre et l’écrit dans l’URL', async () => {
		const requests: URL[] = [];
		serve(items(40), requests);
		const { view, url } = await renderPage();
		await view.findAllByTestId('home-card');

		const bar = await view.findByTestId('media-grid-filter-bar');
		await fireEvent.click(within(bar).getByRole('button', { name: /filtrer/i }));

		const panel = await view.findByTestId('media-grid-filter-panel');
		await fireEvent.click(within(panel).getByRole('checkbox', { name: 'Action' }));

		await waitFor(() =>
			expect(requests.some((url) => url.searchParams.getAll('genres').join(',') === 'Action')).toBe(
				true
			)
		);
		const request = requests.find(
			(url) => url.searchParams.getAll('genres').join(',') === 'Action'
		)!;
		expect(request.searchParams.get('startIndex')).toBe('0');
		expect(urlState(url.hash).getAll('filters')).toContain('genres:Action');

		const chips = await view.findByTestId('media-grid-filter-chips');
		expect(within(chips).getByText(/Action/)).toBeInTheDocument();
	});

	it('retire un filtre depuis sa puce et remet startIndex à zéro', async () => {
		const requests: URL[] = [];
		serve(items(40), requests);
		const { view } = await renderPage();
		await view.findAllByTestId('home-card');

		const bar = await view.findByTestId('media-grid-filter-bar');
		await fireEvent.click(within(bar).getByRole('button', { name: /filtrer/i }));
		const panel = await view.findByTestId('media-grid-filter-panel');
		await fireEvent.click(within(panel).getByRole('checkbox', { name: 'Action' }));

		const chips = await view.findByTestId('media-grid-filter-chips');
		await fireEvent.click(within(chips).getByRole('button', { name: /retirer.*action/i }));

		await waitFor(() => expect(requests.at(-1)!.searchParams.getAll('genres').join(',')).toBe(''));
		expect(requests.at(-1)!.searchParams.get('startIndex')).toBe('0');
		expect(view.queryByTestId('media-grid-filter-chips')).toBeNull();
	});

	it('« Tout effacer » retire tous les filtres visibles', async () => {
		const requests: URL[] = [];
		serve(items(40), requests);
		const { view, url } = await renderPage();
		await view.findAllByTestId('home-card');

		const bar = await view.findByTestId('media-grid-filter-bar');
		await fireEvent.click(within(bar).getByRole('button', { name: /filtrer/i }));
		const panel = await view.findByTestId('media-grid-filter-panel');
		await fireEvent.click(within(panel).getByRole('checkbox', { name: 'Action' }));
		await fireEvent.click(within(panel).getByRole('checkbox', { name: '1999' }));

		const chips = await view.findByTestId('media-grid-filter-chips');
		expect(within(chips).getByText(/Action/)).toBeInTheDocument();
		await fireEvent.click(within(bar).getByRole('button', { name: /réinitialiser les filtres/i }));

		await new Promise((resolve) => setTimeout(resolve, 50));
		await waitFor(() => expect(view.queryByTestId('media-grid-filter-chips')).toBeNull());
		await waitFor(() => {
			const last = requests.at(-1)!;
			expect(last.searchParams.getAll('genres')).toHaveLength(0);
			expect(last.searchParams.getAll('years')).toHaveLength(0);
			expect(last.searchParams.get('startIndex')).toBe('0');
		});
		expect(urlState(url.hash).getAll('filters')).toEqual(['']);
	});

	it('restaure tri, filtres et page depuis un lien partagé', async () => {
		const requests: URL[] = [];
		serve(items(250), requests);
		const { view } = await renderPage({
			hash: '#/movies?sortBy=DateCreated&sortBy=SortName&sortOrder=Descending&filters=genres%3AAction&filters=years%3A1999&startIndex=100'
		});
		await view.findAllByTestId('home-card');

		expect(requests.map((url) => url.searchParams.get('startIndex'))).toEqual(['0', '100']);
		const last = requests.at(-1)!;
		expect(last.searchParams.getAll('sortBy').join(',')).toBe('DateCreated,SortName');
		expect(last.searchParams.getAll('sortOrder').join(',')).toBe('Descending');
		expect(last.searchParams.getAll('genres').join(',')).toBe('Action');
		expect(last.searchParams.getAll('years').join(',')).toBe('1999');

		const chips = await view.findByTestId('media-grid-filter-chips');
		expect(within(chips).getByText(/Action/)).toBeInTheDocument();
		expect(within(chips).getByText(/1999/)).toBeInTheDocument();
	});

	it('cache proprement la barre quand getFilters échoue', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items/Filters`, () => new HttpResponse(null, { status: 500 }))
		);
		const requests: URL[] = [];
		serve(items(3), requests);
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items/Filters`, () => new HttpResponse(null, { status: 500 }))
		);

		const { view } = await renderPage();

		expect(await view.findAllByTestId('home-card')).toHaveLength(3);
		expect(view.queryByTestId('media-grid-filter-bar')).toBeNull();
		expect(view.queryByRole('button', { name: /filtrer/i })).toBeNull();
	});

	it('monte les facettes volumineuses à la demande et filtre localement', async () => {
		const tags = Array.from({ length: 300 }, (_, index) => `tag-${index}`);
		const requests: URL[] = [];
		serve(items(10), requests);
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items/Filters`, () =>
				HttpResponse.json({ ...LEGACY_FILTERS, Tags: tags })
			)
		);

		const { view, url } = await renderPage();
		await view.findAllByTestId('home-card');

		const bar = await view.findByTestId('media-grid-filter-bar');
		await fireEvent.click(within(bar).getByRole('button', { name: /filtrer/i }));
		const panel = await view.findByTestId('media-grid-filter-panel');

		// Étiquettes reste replié : moins d'une centaine de cases montées, et
		// aucune valeur du groupe volumineux n'entre dans le DOM.
		const mounted = panel.querySelectorAll('input[type="checkbox"]').length;
		expect(mounted).toBeLessThan(100);
		expect(within(panel).queryByRole('checkbox', { name: 'tag-150' })).toBeNull();

		await fireEvent.click(within(panel).getByRole('button', { name: /étiquettes/i }));
		expect(panel.querySelectorAll('input[type="checkbox"]').length).toBeGreaterThan(mounted);
		// Plafond de montage : la liste n'ajoute pas les 300 valeurs d'un coup.
		expect(within(panel).queryByRole('checkbox', { name: 'tag-150' })).toBeNull();

		// La recherche locale atteint une valeur au-delà du plafond, sans requête.
		const search = within(panel).getByRole('searchbox');
		await fireEvent.input(search, { target: { value: 'tag-150' } });
		const option = await within(panel).findByRole('checkbox', { name: 'tag-150' });
		await fireEvent.click(option);

		await waitFor(() =>
			expect(
				requests.some((request) => request.searchParams.getAll('tags').join(',') === 'tag-150')
			).toBe(true)
		);
		expect(urlState(url.hash).getAll('filters')).toContain('tags:tag-150');
	});
});

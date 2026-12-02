import { beforeEach, describe, expect, it } from 'bun:test';
import { fireEvent, waitFor } from '@testing-library/svelte';
import { http, HttpResponse } from 'msw';

import SearchPage from '../../src/lib/search/SearchPage.svelte';
import { emptySearchResponse } from '../fixtures/api';
import { createManualTimer, type ManualTimer } from '../helpers/manual-timer';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';
import { renderWithProviders } from '../helpers/render';
import {
	createSearchClient,
	emptyCapture,
	installSearchHandlers,
	searchRequests,
	type SearchCapture
} from '../helpers/search-api';

setupJellyfinApi();

const USER_ID = 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f';

interface PageHarness {
	readonly view: Awaited<ReturnType<typeof renderWithProviders>>;
	readonly timer: ManualTimer;
	readonly capture: SearchCapture;
}

async function renderPage(
	options: {
		initialQuery?: string;
		collectionType?: string;
		handlers?: Parameters<typeof installSearchHandlers>[1];
	} = {}
): Promise<PageHarness> {
	const capture = emptyCapture();
	const timer = createManualTimer();
	installSearchHandlers(capture, options.handlers);

	const view = await renderWithProviders(SearchPage, {
		props: {
			client: createSearchClient(),
			userId: USER_ID,
			collectionType: options.collectionType ?? null,
			initialQuery: options.initialQuery ?? '',
			debounceMs: 500,
			timer
		}
	});

	return { view, timer, capture };
}

function searchbox(view: PageHarness['view']): HTMLInputElement {
	return view.getByRole('searchbox') as HTMLInputElement;
}

beforeEach(() => {
	window.history.replaceState({}, '', '/#/search');
});

describe('écran de recherche — état initial', () => {
	it('affiche le champ, le focalise et charge les suggestions sans requête de recherche', async () => {
		const { view, capture } = await renderPage();

		await waitFor(() => expect(document.activeElement).toBe(searchbox(view)));
		expect(await view.findByRole('heading', { level: 2, name: 'Suggestions' })).toBeVisible();
		expect(view.getByRole('link', { name: 'Dune: Part Two' })).toHaveAttribute(
			'href',
			'#/details?id=suggestion-movie'
		);
		expect(searchRequests(capture)).toHaveLength(0);
	});

	it('explique l’état initial quand aucune suggestion n’est disponible', async () => {
		const { view } = await renderPage({ handlers: { persons: undefined } });

		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items`, () =>
				HttpResponse.json({ Items: [], TotalRecordCount: 0, StartIndex: 0 })
			)
		);

		view.getByRole('searchbox');
		expect(await view.findByRole('heading', { level: 2, name: 'Commencez à taper' })).toBeVisible();
	});
});

describe('écran de recherche — résultats', () => {
	it('affiche les résultats par catégorie après le debounce et pointe vers les détails', async () => {
		const { view, timer, capture } = await renderPage();
		await view.findByRole('heading', { level: 2, name: 'Suggestions' });

		await fireEvent.input(searchbox(view), { target: { value: 'matrix' } });
		expect(searchRequests(capture)).toHaveLength(0);

		timer.runAll();

		expect(await view.findByRole('heading', { level: 2, name: 'Films' })).toBeVisible();
		expect(view.getByRole('heading', { level: 2, name: 'Séries' })).toBeVisible();
		expect(view.getByRole('heading', { level: 2, name: 'Personnes' })).toBeVisible();

		const movie = view.getByRole('link', { name: /The Matrix$/ });
		expect(movie).toHaveAttribute('href', '#/details?id=search-movie');

		// Une personne mène à sa fiche (`#/details`, type Person).
		const person = view.getByRole('link', { name: /Keanu Reeves/ });
		expect(person).toHaveAttribute('href', '#/details?id=search-person');

		expect(window.location.hash).toContain('query=matrix');
	});

	it('efface la recherche, revient à l’état initial et refocalise le champ', async () => {
		const { view, timer } = await renderPage();
		await view.findByRole('heading', { level: 2, name: 'Suggestions' });

		await fireEvent.input(searchbox(view), { target: { value: 'matrix' } });
		timer.runAll();
		await view.findByRole('heading', { level: 2, name: 'Films' });

		await fireEvent.click(view.getByRole('button', { name: 'Effacer la recherche' }));

		expect(await view.findByRole('heading', { level: 2, name: 'Suggestions' })).toBeVisible();
		expect(searchbox(view).value).toBe('');
		expect(document.activeElement).toBe(searchbox(view));
		expect(window.location.hash).toBe('#/search');
	});

	it('affiche l’état vide et propose la recherche globale dans une bibliothèque', async () => {
		const { view, timer } = await renderPage({
			collectionType: 'movies',
			handlers: {
				main: () => emptySearchResponse,
				persons: emptySearchResponse,
				studios: emptySearchResponse,
				videos: emptySearchResponse
			}
		});
		await view.findByRole('heading', { level: 2, name: 'Suggestions' });

		await fireEvent.input(searchbox(view), { target: { value: 'zzz' } });
		timer.runAll();

		expect(
			await view.findByRole('heading', { level: 2, name: /Aucun résultat trouvé pour/ })
		).toBeVisible();
		expect(view.getByRole('link', { name: 'Réessayez avec une recherche globale' })).toHaveAttribute(
			'href',
			'#/search?query=zzz'
		);
	});

	it('affiche l’erreur et relance la recherche avec le bouton Réessayer', async () => {
		const { view, timer } = await renderPage();
		await view.findByRole('heading', { level: 2, name: 'Suggestions' });

		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items`, ({ request }) => {
				const url = new URL(request.url);
				if (!url.searchParams.get('searchTerm')) return HttpResponse.json({ Items: [] });
				return new HttpResponse(null, { status: 500 });
			})
		);

		await fireEvent.input(searchbox(view), { target: { value: 'matrix' } });
		timer.runAll();

		expect(
			await view.findByRole('heading', { level: 2, name: 'Une erreur est survenue' })
		).toBeVisible();

		server.resetHandlers();
		installSearchHandlers(emptyCapture());
		await fireEvent.click(view.getByRole('button', { name: 'Réessayer' }));

		expect(await view.findByRole('heading', { level: 2, name: 'Films' })).toBeVisible();
	});
});

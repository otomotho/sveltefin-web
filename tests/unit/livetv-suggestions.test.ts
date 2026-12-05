/**
 * Écran d'accueil Live TV (`#/livetv`) : sections « En ce moment », « Séries »,
 * « Films », « Sports », « Jeunesse » et « Actualités », avec les requêtes de la
 * référence (`src/apps/legacy/controllers/livetv/livetvsuggested.js`).
 *
 * La référence monte un onglet « Programmes » par défaut : le
 * `/LiveTv/Programs/Recommended?IsAiring=true` alimente « En ce moment » et cinq
 * `/LiveTv/Programs?HasAired=false` filtrent séries, films, sports, jeunesse et
 * actualités. L'onglet « Chaînes » (notre ancienne page par défaut) reste
 * disponible, mais n'est plus ce que la route affiche en premier.
 */
import { describe, expect, it } from 'bun:test';
import { fireEvent } from '@testing-library/svelte';
import { http, HttpResponse } from 'msw';

import { createJellyfinApiClient, type BaseItemDto } from '../../src/lib/api/index.js';
import LiveTvPage from '../../src/lib/livetv/LiveTvPage.svelte';
import { makeItem } from '../factories';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';
import { renderWithProviders } from '../helpers/render';

setupJellyfinApi();

const USER_ID = 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f';
const DAY_MS = 86_400_000;

function localDate(hours: number, minutes = 0, day = 3): Date {
	return new Date(2026, 11, day, hours, minutes, 0, 0);
}

const NOW = localDate(20, 15).getTime();

function createClient() {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'livetv-token',
		deviceInfo: { id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

function channel(): BaseItemDto {
	return makeItem({
		Id: 'channel-1',
		Name: 'Beer Lover TV',
		Type: 'TvChannel',
		MediaType: 'Video',
		ChannelNumber: '101'
	});
}

function program(overrides: Record<string, unknown>): BaseItemDto {
	return makeItem({
		Type: 'LiveTvProgram',
		ChannelId: 'channel-1',
		ChannelName: 'Beer Lover TV',
		StartDate: localDate(20, 0).toISOString(),
		EndDate: localDate(21, 0).toISOString(),
		...overrides
	});
}

interface Installed {
	readonly recommended: URLSearchParams[];
	readonly programs: URLSearchParams[];
	readonly onNow: BaseItemDto[];
	readonly shows: BaseItemDto[];
	readonly movies: BaseItemDto[];
}

function install(options: { movies?: BaseItemDto[] } = {}): Installed {
	const state: Installed = {
		recommended: [],
		programs: [],
		onNow: [
			program({
				Id: 'on-now-1',
				Name: 'Le journal du homelab',
				IsSeries: false
			})
		],
		shows: [
			program({ Id: 'show-1', Name: 'Signal Lost', IsSeries: true }),
			program({ Id: 'show-2', Name: 'Night Watch', IsSeries: true })
		],
		movies: options.movies ?? []
	};

	server.use(
		http.get(`${JELLYFIN_ORIGIN}/LiveTv/GuideInfo`, () =>
			HttpResponse.json({
				StartDate: localDate(0, 0).toISOString(),
				EndDate: new Date(localDate(0, 0).getTime() + 7 * DAY_MS).toISOString()
			})
		),
		http.get(`${JELLYFIN_ORIGIN}/LiveTv/Channels`, () =>
			HttpResponse.json({ Items: [channel()], TotalRecordCount: 1, StartIndex: 0 })
		),
		http.get(`${JELLYFIN_ORIGIN}/LiveTv/Programs/Recommended`, ({ request }) => {
			const query = new URL(request.url).searchParams;
			state.recommended.push(query);
			return HttpResponse.json({ Items: state.onNow, TotalRecordCount: state.onNow.length });
		}),
		http.get(`${JELLYFIN_ORIGIN}/LiveTv/Programs`, ({ request }) => {
			const query = new URL(request.url).searchParams;
			state.programs.push(query);
			// La grille du guide demande une fenêtre (`minEndDate`) ; les sections
			// d'accueil demandent `hasAired=false` sans bornes.
			let items: BaseItemDto[] = [];
			if (query.get('isSeries') === 'true') items = state.shows;
			else if (query.get('isMovie') === 'true') items = state.movies;
			else if (query.get('minEndDate') !== null) items = state.onNow;
			return HttpResponse.json({ Items: items, TotalRecordCount: items.length });
		})
	);

	return state;
}

async function renderPage() {
	return renderWithProviders(LiveTvPage, {
		props: { client: createClient(), userId: USER_ID, now: () => NOW }
	});
}

describe('accueil Live TV — sections de la référence', () => {
	it('ne rend que les sections qui ont des items, sans titre nu', async () => {
		install();
		const view = await renderPage();

		expect(await view.findByRole('heading', { level: 2, name: 'En ce moment' })).toBeTruthy();
		expect(await view.findByRole('heading', { level: 2, name: 'Séries' })).toBeTruthy();

		await view.findByText('Le journal du homelab');
		await view.findByText('Signal Lost');

		const onNow = view.getByTestId('livetv-section-onnow');
		expect(onNow.textContent).toContain('Le journal du homelab');

		const shows = view.getByTestId('livetv-section-shows');
		expect(shows.textContent).toContain('Signal Lost');
		expect(shows.textContent).toContain('Night Watch');

		// La référence ne construit une section que si `programs.Items.length`
		// (`homesections/sections/liveTv.ts:199-203`) : pas de titre nu pour les
		// quatre sections vides (le serveur de test n'a ni film ni sport, etc.).
		for (const empty of ['Films', 'Sports', 'Jeunesse', 'Actualités']) {
			expect(view.queryByRole('heading', { level: 2, name: empty })).toBeNull();
		}
		for (const key of ['movies', 'sports', 'kids', 'news']) {
			expect(view.queryByTestId(`livetv-section-${key}`)).toBeNull();
		}
	});

	it('fait apparaître une section qui revient non vide', async () => {
		install({
			movies: [program({ Id: 'movie-1', Name: 'Le film du soir', IsMovie: true })]
		});
		const view = await renderPage();

		expect(await view.findByRole('heading', { level: 2, name: 'Films' })).toBeTruthy();
		await view.findByText('Le film du soir');
		const movies = view.getByTestId('livetv-section-movies');
		expect(movies.textContent).toContain('Le film du soir');
		// Les sections restées vides ne réapparaissent pas pour autant.
		expect(view.queryByRole('heading', { level: 2, name: 'Sports' })).toBeNull();
	});

	it('envoie les requêtes de la référence : recommandés « en direct », puis filtres `hasAired=false`', async () => {
		const state = install();
		const view = await renderPage();
		await view.findByText('Signal Lost');

		expect(state.recommended).toHaveLength(1);
		const recommended = state.recommended[0]!;
		expect(recommended.get('userId')).toBe(USER_ID);
		expect(recommended.get('isAiring')).toBe('true');
		expect(recommended.get('enableTotalRecordCount')).toBe('false');
		expect(recommended.get('fields')).toContain('ChannelInfo');

		const suggestions = state.programs.filter(
			(query) => query.get('hasAired') === 'false' && query.get('minEndDate') === null
		);
		const filters = suggestions.map((query) => query.get('isSeries')).sort();
		// Une requête par section : séries, films, sports, jeunesse, actualités.
		expect(suggestions).toHaveLength(5);
		expect(filters).toContain('true');

		const seriesQuery = suggestions.find((query) => query.get('isSeries') === 'true')!;
		expect(seriesQuery.get('isMovie')).toBe('false');
		expect(seriesQuery.get('isSports')).toBe('false');
		expect(seriesQuery.get('isKids')).toBe('false');
		expect(seriesQuery.get('isNews')).toBe('false');

		for (const flag of ['isMovie', 'isSports', 'isKids', 'isNews']) {
			expect(suggestions.some((query) => query.get(flag) === 'true')).toBe(true);
		}
	});

	it('ouvre la liste des chaînes dans son propre onglet', async () => {
		install();
		const view = await renderPage();
		await view.findByText('Signal Lost');

		await fireEvent.click(view.getByRole('tab', { name: 'Chaînes' }));

		const card = await view.findByTestId('livetv-channel');
		await view.findByText('Le journal du homelab');
		expect(card.textContent).toContain('Beer Lover TV');
		expect(card.textContent).toContain('Le journal du homelab');
	});
});

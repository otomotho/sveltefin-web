import { describe, expect, it } from 'bun:test';
import { fireEvent, waitFor } from '@testing-library/svelte';
import { http, HttpResponse } from 'msw';

import { createJellyfinApiClient } from '../../src/lib/api/index.js';
import RatingActions from '../../src/lib/plugins/rating/RatingActions.svelte';
import { makeItem } from '../factories';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';
import { renderWithProviders } from '../helpers/render';

setupJellyfinApi();

const USER_ID = 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f';

function client() {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'plugin-token',
		deviceInfo: { id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', name: 'Bun test' },
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

const movie = makeItem({
	Id: 'movie-1',
	Name: 'Dune',
	Type: 'Movie',
	MediaType: 'Video',
	UserData: { IsFavorite: false, Played: false, Rating: 7 }
});

const episode = makeItem({
	Id: 'episode-1',
	Name: 'Pilot',
	Type: 'Episode',
	MediaType: 'Video',
	SeriesId: 'series-1'
});

async function renderPlugin(item = movie, userId: string | null = USER_ID) {
	return renderWithProviders(RatingActions, {
		props: { item, client: client(), userId }
	});
}

describe('plugin rating — rendu et périmètre', () => {
	it('affiche la note courante sur un film', async () => {
		const view = await renderPlugin();

		expect(view.getByTestId('details-rating')).toBeInTheDocument();
		expect(view.getByRole('radio', { name: 'Noter 7 sur 10' })).toBeChecked();
		expect(view.getByText('7/10')).toBeInTheDocument();
	});

	it('ne rend rien sur un épisode (Simkl ne note pas les épisodes)', async () => {
		const view = await renderPlugin(episode);

		expect(view.queryByTestId('details-rating')).toBeNull();
		expect(view.queryByRole('radio', { name: /Noter/ })).toBeNull();
	});

	it('ne rend rien sans client ou sans utilisateur', async () => {
		const view = await renderWithProviders(RatingActions, {
			props: { item: movie, client: null, userId: USER_ID }
		});
		expect(view.queryByTestId('details-rating')).toBeNull();

		const other = await renderPlugin(movie, null);
		expect(other.queryByTestId('details-rating')).toBeNull();
	});
});

describe('plugin rating — écriture', () => {
	it('envoie le cran 8, puis le reclic retire la note', async () => {
		const ratings: number[] = [];
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/UserItems/movie-1/UserData`, async ({ request }) => {
				const body = (await request.json()) as { Rating: number };
				ratings.push(body.Rating);
				return HttpResponse.json({ Rating: body.Rating, Likes: body.Rating >= 7 });
			})
		);
		const view = await renderPlugin();
		const step = view.getByRole('radio', { name: 'Noter 8 sur 10' }) as HTMLInputElement;

		await fireEvent.click(step);
		await waitFor(() => expect(step).toBeChecked());
		await waitFor(() =>
			expect(view.getByTestId('details-rating')).toHaveAttribute('aria-busy', 'false')
		);

		await fireEvent.click(step);
		await waitFor(() => expect(step).not.toBeChecked());
		await waitFor(() => expect(ratings).toEqual([8, 0]));
		expect(view.getByText('0/10')).toBeInTheDocument();
	});

	it('bascule la note de façon optimiste avant la réponse', async () => {
		let release!: () => void;
		const gate = new Promise<void>((resolve) => (release = resolve));
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/UserItems/movie-1/UserData`, async () => {
				await gate;
				return HttpResponse.json({ Rating: 4 });
			})
		);
		const view = await renderPlugin();
		const step = view.getByRole('radio', { name: 'Noter 4 sur 10' }) as HTMLInputElement;

		await fireEvent.click(step);
		expect(step).toBeChecked();
		expect(view.getByTestId('details-rating')).toHaveAttribute('aria-busy', 'true');

		release();
		await waitFor(() =>
			expect(view.getByTestId('details-rating')).toHaveAttribute('aria-busy', 'false')
		);
		expect(step).toBeChecked();
	});

	it('revient à la note précédente et alerte sur échec serveur', async () => {
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/UserItems/movie-1/UserData`, () =>
				HttpResponse.json({ message: 'nope' }, { status: 500 })
			)
		);
		const view = await renderPlugin();
		const step = view.getByRole('radio', { name: 'Noter 4 sur 10' }) as HTMLInputElement;

		await fireEvent.click(step);

		await waitFor(() => expect(view.getByRole('alert')).toBeInTheDocument());
		expect(step).not.toBeChecked();
		expect(view.getByRole('radio', { name: 'Noter 7 sur 10' })).toBeChecked();
	});

	it('gère Home, End et Retour arrière au clavier', async () => {
		const ratings: number[] = [];
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/UserItems/movie-1/UserData`, async ({ request }) => {
				const body = (await request.json()) as { Rating: number };
				ratings.push(body.Rating);
				return HttpResponse.json({ Rating: body.Rating });
			})
		);
		const view = await renderPlugin();
		const group = view.getByTestId('details-rating');
		const start = view.getByRole('radio', { name: 'Noter 7 sur 10' }) as HTMLInputElement;
		start.focus();

		await fireEvent.keyDown(start, { key: 'End' });
		await waitFor(() => expect(view.getByText('10/10')).toBeInTheDocument());
		await waitFor(() => expect(group).toHaveAttribute('aria-busy', 'false'));

		const ten = view.getByRole('radio', { name: 'Noter 10 sur 10' }) as HTMLInputElement;
		await fireEvent.keyDown(ten, { key: 'Home' });
		await waitFor(() => expect(view.getByText('1/10')).toBeInTheDocument());
		await waitFor(() => expect(group).toHaveAttribute('aria-busy', 'false'));

		const one = view.getByRole('radio', { name: 'Noter 1 sur 10' }) as HTMLInputElement;
		await fireEvent.keyDown(one, { key: 'Backspace' });
		await waitFor(() => expect(view.getByText('0/10')).toBeInTheDocument());
		await waitFor(() => expect(ratings).toEqual([10, 1, 0]));
	});
});

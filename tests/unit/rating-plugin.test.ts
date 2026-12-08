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
const ROW_WIDTH = 240;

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

/** Le DOM de test n'a pas de layout : donne une largeur réelle à la rangée. */
function sliderOf(view: Awaited<ReturnType<typeof renderPlugin>>): HTMLElement {
	const slider = view.getByRole('slider', { name: 'Votre note' });
	slider.getBoundingClientRect = () =>
		({
			x: 0,
			y: 0,
			left: 0,
			top: 0,
			width: ROW_WIDTH,
			height: 44,
			right: ROW_WIDTH,
			bottom: 44,
			toJSON: () => ({})
		}) as DOMRect;
	return slider;
}

/** Clique au centre du cran demandé (1–10), deux crans par étoile. */
async function clickStep(slider: HTMLElement, step: number): Promise<void> {
	await fireEvent.pointerDown(slider, {
		clientX: ((step - 0.5) / 10) * ROW_WIDTH,
		clientY: 22,
		pointerId: 1
	});
}

async function settle(view: Awaited<ReturnType<typeof renderPlugin>>): Promise<void> {
	await waitFor(() =>
		expect(view.getByTestId('details-rating')).toHaveAttribute('aria-busy', 'false')
	);
}

describe('plugin rating — rendu et périmètre', () => {
	it('expose la note courante comme un seul slider', async () => {
		const view = await renderPlugin();
		const slider = sliderOf(view);

		expect(view.getByTestId('details-rating')).toBeInTheDocument();
		expect(slider).toHaveAttribute('aria-valuemin', '1');
		expect(slider).toHaveAttribute('aria-valuemax', '10');
		expect(slider).toHaveAttribute('aria-valuenow', '7');
		expect(slider).toHaveAttribute('aria-valuetext', '7 sur 10');
		expect(view.getByText('7/10')).toBeInTheDocument();
		expect(view.queryByRole('radio')).toBeNull();
	});

	it('ne garde que trois nœuds focusables dans la rangée', async () => {
		const view = await renderPlugin();

		const focusables = view.container.querySelectorAll(
			'button, input, a[href], [tabindex], [role="slider"]'
		);
		expect(focusables).toHaveLength(3);
	});

	it('ne rend rien sur un épisode (Simkl ne note pas les épisodes)', async () => {
		const view = await renderPlugin(episode);

		expect(view.queryByTestId('details-rating')).toBeNull();
		expect(view.queryByRole('slider')).toBeNull();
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
	it('la position X choisit le cran 8, puis le reclic retire la note', async () => {
		const ratings: number[] = [];
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/UserItems/movie-1/UserData`, async ({ request }) => {
				const body = (await request.json()) as { Rating: number };
				ratings.push(body.Rating);
				return HttpResponse.json({ Rating: body.Rating, Likes: body.Rating >= 7 });
			})
		);
		const view = await renderPlugin();
		const slider = sliderOf(view);

		await clickStep(slider, 8);
		await waitFor(() => expect(slider).toHaveAttribute('aria-valuenow', '8'));
		await settle(view);

		await clickStep(slider, 8);
		await waitFor(() => expect(slider).toHaveAttribute('aria-valuenow', '1'));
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
		const slider = sliderOf(view);

		await clickStep(slider, 4);
		expect(slider).toHaveAttribute('aria-valuenow', '4');
		expect(view.getByTestId('details-rating')).toHaveAttribute('aria-busy', 'true');

		release();
		await settle(view);
		expect(slider).toHaveAttribute('aria-valuenow', '4');
	});

	it('revient à la note précédente et alerte sur échec serveur', async () => {
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/UserItems/movie-1/UserData`, () =>
				HttpResponse.json({ message: 'nope' }, { status: 500 })
			)
		);
		const view = await renderPlugin();
		const slider = sliderOf(view);

		await clickStep(slider, 4);

		await waitFor(() => expect(view.getByRole('alert')).toBeInTheDocument());
		expect(slider).toHaveAttribute('aria-valuenow', '7');
	});

	it('cliquer la valeur active retire la note', async () => {
		const ratings: number[] = [];
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/UserItems/movie-1/UserData`, async ({ request }) => {
				const body = (await request.json()) as { Rating: number };
				ratings.push(body.Rating);
				return HttpResponse.json({ Rating: body.Rating });
			})
		);
		const view = await renderPlugin();
		const value = view.getByRole('button', { name: '7/10 — Retirer cette note' });

		await fireEvent.click(value);

		await waitFor(() => expect(ratings).toEqual([0]));
		expect(view.getByText('0/10')).toBeInTheDocument();
	});

	it('gère flèches, Home, End et Retour arrière au clavier', async () => {
		const ratings: number[] = [];
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/UserItems/movie-1/UserData`, async ({ request }) => {
				const body = (await request.json()) as { Rating: number };
				ratings.push(body.Rating);
				return HttpResponse.json({ Rating: body.Rating });
			})
		);
		const view = await renderPlugin();
		const slider = sliderOf(view);
		slider.focus();

		await fireEvent.keyDown(slider, { key: 'End' });
		await waitFor(() => expect(slider).toHaveAttribute('aria-valuenow', '10'));
		await settle(view);

		await fireEvent.keyDown(slider, { key: 'Home' });
		await waitFor(() => expect(slider).toHaveAttribute('aria-valuenow', '1'));
		await settle(view);

		await fireEvent.keyDown(slider, { key: 'ArrowRight' });
		await waitFor(() => expect(slider).toHaveAttribute('aria-valuenow', '2'));
		await settle(view);

		await fireEvent.keyDown(slider, { key: 'ArrowLeft' });
		await waitFor(() => expect(slider).toHaveAttribute('aria-valuenow', '1'));
		await settle(view);

		await fireEvent.keyDown(slider, { key: 'Backspace' });
		await waitFor(() => expect(view.getByText('0/10')).toBeInTheDocument());
		await waitFor(() => expect(ratings).toEqual([10, 1, 2, 1, 0]));
	});
});

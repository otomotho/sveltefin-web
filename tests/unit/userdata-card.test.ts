import { describe, expect, it } from 'bun:test';
import { fireEvent, waitFor } from '@testing-library/svelte';
import { http, HttpResponse } from 'msw';

import { createJellyfinApiClient } from '../../src/lib/api/index.js';
import MediaCard from '../../src/lib/ui/media-card/MediaCard.svelte';
import {
	createUserDataStore,
	setUserDataStore
} from '../../src/lib/userdata/store.svelte.js';
import { makeItem } from '../factories';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';
import { memoryStorage } from '../helpers/memory-storage';
import { renderWithProviders } from '../helpers/render';

setupJellyfinApi();

const USER_ID = 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f';

function installStore() {
	const store = createUserDataStore({ storage: memoryStorage(), userId: USER_ID });
	store.configure({
		client: createJellyfinApiClient({
			baseUrl: JELLYFIN_ORIGIN,
			accessToken: 'card-token',
			deviceInfo: { id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', name: 'Bun test' },
			retry: { maxRetries: 0, delayMs: 0 }
		}),
		userId: USER_ID
	});
	setUserDataStore(store);
	return store;
}

const movie = makeItem({
	Id: 'movie-1',
	Name: 'Dune',
	Type: 'Movie',
	MediaType: 'Video',
	UserData: { IsFavorite: false, Played: false }
});

describe('carte média — actions utilisateur', () => {
	it('bascule le favori et met la carte à jour sans recharger', async () => {
		installStore();
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/UserFavoriteItems/movie-1`, () =>
				HttpResponse.json({ IsFavorite: true })
			)
		);
		const view = await renderWithProviders(MediaCard, {
			props: { item: movie, shape: 'portrait' }
		});

		const button = await view.findByTestId('card-favorite');
		expect(button).toHaveAttribute('aria-pressed', 'false');

		await fireEvent.click(button);

		await waitFor(() => expect(button).toHaveAttribute('aria-pressed', 'true'));
		expect(view.getByTestId('card-favorite')).toHaveAccessibleName('Retirer des favoris');
	});

	it('revient en arrière et expose l’erreur quand le serveur refuse', async () => {
		const store = installStore();
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/UserFavoriteItems/movie-1`, () =>
				HttpResponse.json({ message: 'boom' }, { status: 500 })
			)
		);
		const view = await renderWithProviders(MediaCard, {
			props: { item: movie, shape: 'portrait' }
		});

		const button = await view.findByTestId('card-favorite');
		await fireEvent.click(button);

		await waitFor(() => expect(store.error).not.toBeNull());
		expect(button).toHaveAttribute('aria-pressed', 'false');
	});

	it('propage une action à toutes les cartes du même item', async () => {
		const store = installStore();
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/UserFavoriteItems/movie-1`, () =>
				HttpResponse.json({ IsFavorite: true })
			)
		);
		const view = await renderWithProviders(MediaCard, {
			props: { item: movie, shape: 'portrait' }
		});
		const button = await view.findByTestId('card-favorite');

		await store.toggleFavorite(movie);

		await waitFor(() => expect(button).toHaveAttribute('aria-pressed', 'true'));
	});

	it('rend le vu/non vu seulement pour les types de la référence', async () => {
		installStore();
		const view = await renderWithProviders(MediaCard, {
			props: { item: movie, shape: 'portrait' }
		});

		expect(await view.findByTestId('card-played')).toBeInTheDocument();
	});
});

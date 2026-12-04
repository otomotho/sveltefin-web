import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import { createJellyfinApiClient } from '../../src/lib/api/index.js';
import type { BaseItemDto } from '../../src/lib/api/index.js';
import {
	USER_DATA_STORAGE_KEY,
	createUserDataStore,
	userDataStorageKey
} from '../../src/lib/userdata/store.svelte.js';
import { makeItem } from '../factories';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';
import { memoryStorage } from '../helpers/memory-storage';

setupJellyfinApi();

const USER_ID = 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f';

function client() {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'userdata-token',
		deviceInfo: { id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', name: 'Bun test' },
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

const movie = makeItem({
	Id: 'movie-1',
	Name: 'Dune',
	Type: 'Movie',
	MediaType: 'Video',
	UserData: { IsFavorite: false, Played: false, Likes: null }
});

function storeWith(initial: Record<string, string> = {}) {
	const storage = memoryStorage(initial);
	const store = createUserDataStore({ storage, userId: USER_ID });
	store.configure({ client: client(), userId: USER_ID });
	return { store, storage };
}

describe('store userdata — lecture', () => {
	it('part des UserData du serveur quand aucune action locale n’existe', () => {
		const { store } = storeWith();

		expect(store.snapshot(movie)).toEqual({
			IsFavorite: false,
			Played: false,
			Likes: null
		});
	});

	it('un item sans UserData rend un état neutre', () => {
		const { store } = storeWith();

		expect(store.snapshot({ Id: 'unknown', Type: 'Movie' })).toEqual({
			IsFavorite: false,
			Played: false,
			Likes: null
		});
	});

	it('est inactif sans client ou sans utilisateur', () => {
		const store = createUserDataStore({ storage: memoryStorage(), userId: null });

		expect(store.interactive).toBe(false);
	});
});

describe('store userdata — actions optimistes', () => {
	it('bascule le favori tout de suite puis confirme la réponse du serveur', async () => {
		let resolveResponse: (() => void) | null = null;
		const gate = new Promise<void>((resolve) => (resolveResponse = resolve));
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/UserFavoriteItems/movie-1`, async () => {
				await gate;
				return HttpResponse.json({ IsFavorite: true });
			})
		);
		const { store } = storeWith();

		const pending = store.toggleFavorite(movie);
		expect(store.snapshot(movie).IsFavorite).toBe(true);
		expect(store.isPending('movie-1')).toBe(true);

		resolveResponse?.();
		const result = await pending;

		expect(result.ok).toBe(true);
		expect(store.snapshot(movie).IsFavorite).toBe(true);
		expect(store.isPending('movie-1')).toBe(false);
	});

	it('revient à l’état précédent et expose une erreur sur échec serveur', async () => {
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/UserFavoriteItems/movie-1`, () =>
				HttpResponse.json({ message: 'boom' }, { status: 500 })
			)
		);
		const { store } = storeWith();

		const result = await store.toggleFavorite(movie);

		expect(result.ok).toBe(false);
		expect(store.snapshot(movie).IsFavorite).toBe(false);
		expect(store.error?.itemId).toBe('movie-1');
		expect(store.error?.action).toBe('favorite');
		expect((store.error?.error as { kind?: string }).kind).toBe('server');
	});

	it('marque vu avec une date, puis démarque sans date', async () => {
		const requests: string[] = [];
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/UserPlayedItems/movie-1`, ({ request }) => {
				requests.push(request.url);
				return HttpResponse.json({ Played: true });
			}),
			http.delete(`${JELLYFIN_ORIGIN}/UserPlayedItems/movie-1`, ({ request }) => {
				requests.push(request.url);
				return HttpResponse.json({ Played: false });
			})
		);
		const { store } = storeWith();
		store.configure({
			client: client(),
			userId: USER_ID,
			now: () => new Date('2026-12-04T10:00:00.000Z')
		});

		await store.togglePlayed(movie);
		await store.togglePlayed(movie);

		expect(store.snapshot(movie).Played).toBe(false);
		expect(new URL(requests[0]).searchParams.get('datePlayed')).toBe('2026-12-04T10:00:00.000Z');
		expect(new URL(requests[1]).searchParams.get('datePlayed')).toBeNull();
	});

	it('envoie la note (like/dislike) et permet de la retirer', async () => {
		const likes: Array<string | null> = [];
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/UserItems/movie-1/Rating`, ({ request }) => {
				likes.push(new URL(request.url).searchParams.get('likes'));
				return HttpResponse.json({ Likes: true });
			})
		);
		const { store } = storeWith();

		await store.setRating(movie, true);
		expect(store.snapshot(movie).Likes).toBe(true);

		await store.setRating(movie, null);
		expect(likes).toEqual(['true', null]);
	});

	it('la note revient en arrière sur échec', async () => {
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/UserItems/movie-1/Rating`, () =>
				HttpResponse.json({ message: 'nope' }, { status: 500 })
			)
		);
		const { store } = storeWith();

		const result = await store.setRating(movie, true);

		expect(result.ok).toBe(false);
		expect(store.snapshot(movie).Likes).toBeNull();
		expect(store.error?.action).toBe('rating');
	});
});

describe('store userdata — propagation et multi-onglets', () => {
	it('une action met à jour tous les rendus du même item', async () => {
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/UserFavoriteItems/movie-1`, () =>
				HttpResponse.json({ IsFavorite: true })
			)
		);
		const { store } = storeWith();
		const duplicate: BaseItemDto = { ...movie, Name: 'Dune (autre section)' };

		await store.toggleFavorite(movie);

		expect(store.snapshot(duplicate).IsFavorite).toBe(true);
	});

	it('persiste les bascules dans une clé par utilisateur', async () => {
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/UserFavoriteItems/movie-1`, () =>
				HttpResponse.json({ IsFavorite: true })
			)
		);
		const { store, storage } = storeWith();

		await store.toggleFavorite(movie);

		const key = userDataStorageKey(USER_ID);
		expect(key).toBe(`${USER_DATA_STORAGE_KEY}.${USER_ID}`);
		const persisted = JSON.parse(storage.getItem(key) ?? '{}');
		expect(persisted).toMatchObject({
			version: 1,
			items: { 'movie-1': { IsFavorite: true } }
		});
	});

	it('applique une bascule faite dans un autre onglet via storage', async () => {
		const key = userDataStorageKey(USER_ID);
		const { store } = storeWith();
		expect(store.snapshot(movie).IsFavorite).toBe(false);

		window.dispatchEvent(
			new StorageEvent('storage', {
				key,
				newValue: JSON.stringify({ version: 1, items: { 'movie-1': { IsFavorite: true } } })
			})
		);

		expect(store.snapshot(movie).IsFavorite).toBe(true);
	});

	it('ignore une valeur corrompue sans casser le rendu', () => {
		const key = userDataStorageKey(USER_ID);
		const { store } = storeWith({ [key]: '{ pas du json' });

		expect(store.snapshot(movie).IsFavorite).toBe(false);
	});
});

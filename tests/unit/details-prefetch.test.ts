import { beforeEach, describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import type { BaseItemDto } from '../../src/lib/api/index.js';
import { prefetchDetailsItem, takeDetailsPrefetch } from '../../src/lib/details/prefetch.js';
import { detailsBackdrop } from '../../src/lib/details/model.js';
import { imageUrlFor } from '../../src/lib/ui/media-card/image.js';
import { makeItem } from '../factories';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const USER_ID = 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f';
const TOKEN = 'prefetch-token';

const movie = makeItem({
	Id: 'movie-1',
	Name: 'Dune: Part Two',
	Type: 'Movie',
	MediaType: 'Video',
	ImageTags: { Primary: 'poster-tag' },
	BackdropImageTags: ['backdrop-tag']
});

function memoryStorage(values: Record<string, string>) {
	const store = new Map(Object.entries(values));
	return {
		getItem: (key: string) => store.get(key) ?? null,
		setItem: (key: string, value: string) => void store.set(key, value),
		removeItem: (key: string) => void store.delete(key)
	};
}

function credentialsStorage(overrides: Record<string, unknown> = {}) {
	return memoryStorage({
		jellyfin_credentials: JSON.stringify({
			Servers: [
				{
					Id: 'server-1',
					ManualAddress: JELLYFIN_ORIGIN,
					AccessToken: TOKEN,
					UserId: USER_ID,
					DateLastAccessed: 1,
					...overrides
				}
			]
		})
	});
}

/** Compte les requêtes item ; `null` sert une erreur 500. */
function serveItem(item: BaseItemDto | null): { count: number; urls: string[] } {
	const seen = { count: 0, urls: [] as string[] };
	server.use(
		http.get(`${JELLYFIN_ORIGIN}/Items/movie-1`, ({ request }) => {
			seen.count += 1;
			seen.urls.push(request.url);
			return item ? HttpResponse.json(item) : new HttpResponse('boom', { status: 500 });
		})
	);
	return seen;
}

beforeEach(() => {
	document.head.querySelectorAll('link[rel="preload"][as="image"]').forEach((link) => link.remove());
});

describe('préchargement de la fiche', () => {
	it('lance la requête item et précharge le backdrop avec le même srcset que le hero', async () => {
		const seen = serveItem(movie);

		prefetchDetailsItem('movie-1', credentialsStorage());
		const pending = takeDetailsPrefetch('movie-1', USER_ID);

		expect(pending).not.toBeNull();
		const item = await pending;
		expect(item?.Id).toBe('movie-1');
		// L'utilisateur stocké accompagne la requête : même `UserData` que la page.
		expect(seen.urls[0]).toBe(`${JELLYFIN_ORIGIN}/Items/movie-1?userId=${USER_ID}`);

		const link = document.head.querySelector<HTMLLinkElement>(
			'link[rel="preload"][as="image"]'
		);
		expect(link).not.toBeNull();

		const image = detailsBackdrop(movie);
		expect(image).not.toBeNull();
		const expectedSrcset = [640, 960, 1440, 1920]
			.map((width) => {
				const height = Math.round((width * 9) / 16);
				return `${imageUrlFor(JELLYFIN_ORIGIN, TOKEN, image!, { width, height })} ${width}w`;
			})
			.join(', ');

		expect(link?.getAttribute('imagesrcset')).toBe(expectedSrcset);
		expect(link?.getAttribute('imagesizes')).toBe('100vw');
		expect(link?.href).toBe(
			imageUrlFor(JELLYFIN_ORIGIN, TOKEN, image!, { width: 1440, height: 810 })
		);
	});

	it('ne rend la promesse qu’une fois (la fiche refait ensuite sa requête)', async () => {
		serveItem(movie);

		prefetchDetailsItem('movie-1', credentialsStorage());
		const first = takeDetailsPrefetch('movie-1', USER_ID);
		expect(first).not.toBeNull();
		await first;
		expect(takeDetailsPrefetch('movie-1', USER_ID)).toBeNull();
	});

	it('ignore un préchargement fait pour un autre utilisateur', async () => {
		const seen = serveItem(movie);

		prefetchDetailsItem('movie-1', credentialsStorage());
		expect(takeDetailsPrefetch('movie-1', 'autre-utilisateur')).toBeNull();
		// La fiche fera sa propre requête : le préchargement n'est pas consommé.
		expect(seen.urls).toHaveLength(0);
	});

	it('périme un item préchargé trop vieux', () => {
		serveItem(movie);

		prefetchDetailsItem('movie-1', credentialsStorage());
		const tooLate = Date.now() + 60_000;
		expect(takeDetailsPrefetch('movie-1', USER_ID, tooLate)).toBeNull();
	});

	it('ne précharge rien sans session mémorisée', () => {
		const seen = serveItem(movie);

		prefetchDetailsItem('movie-1', memoryStorage({}));

		expect(seen.count).toBe(0);
		expect(takeDetailsPrefetch('movie-1', USER_ID)).toBeNull();
	});

	it('oublie le préchargement en échec', async () => {
		const seen = serveItem(null);

		prefetchDetailsItem('movie-1', credentialsStorage());
		await takeDetailsPrefetch('movie-1', USER_ID)?.catch(() => undefined);

		// Une nouvelle tentative est possible : la requête repart.
		const before = seen.count;
		prefetchDetailsItem('movie-1', credentialsStorage());
		await takeDetailsPrefetch('movie-1', USER_ID)?.catch(() => undefined);
		expect(seen.count).toBeGreaterThan(before);
	});
});

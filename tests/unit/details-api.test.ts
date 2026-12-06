import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import {
	createJellyfinApiClient,
	type ApiRequestError,
	type ApiTraceEntry
} from '../../src/lib/api/index.js';
import { itemsResponse } from '../fixtures/api';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const USER_ID = 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f';
const SERIES_ID = '5e4d3c2b1a09182736455463728190a1';
const ITEM_ID = '3f2b1a4c5d6e7f8091a2b3c4d5e6f708';

interface Harness {
	readonly client: ReturnType<typeof createJellyfinApiClient>;
	readonly traces: ApiTraceEntry[];
}

function createHarness(): Harness {
	const traces: ApiTraceEntry[] = [];
	const client = createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'details-token',
		deviceInfo: { id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 },
		trace: (entry) => traces.push(entry)
	});

	return { client, traces };
}

async function captureError(promise: Promise<unknown>): Promise<ApiRequestError> {
	try {
		await promise;
	} catch (caught) {
		return caught as ApiRequestError;
	}

	throw new Error('La requête devait échouer mais elle a réussi.');
}

describe('client API — page détails', () => {
	it('getItem demande l’item avec l’utilisateur courant', async () => {
		let requestedUrl = '';
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items/${ITEM_ID}`, ({ request }) => {
				requestedUrl = request.url;
				return HttpResponse.json(itemsResponse.Items?.[0] ?? {});
			})
		);

		const { client, traces } = createHarness();
		const item = await client.getItem(ITEM_ID, { userId: USER_ID });

		expect(item.Id).toBe(ITEM_ID);
		expect(new URL(requestedUrl).searchParams.get('userId')).toBe(USER_ID);
		expect(traces.at(-1)?.path).toBe(`/Items/${ITEM_ID}`);
	});

	it('getSimilarItems appelle /Items/{id}/Similar avec la limite de la référence', async () => {
		let requestedUrl = '';
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items/${ITEM_ID}/Similar`, ({ request }) => {
				requestedUrl = request.url;
				return HttpResponse.json(itemsResponse);
			})
		);

		const { client, traces } = createHarness();
		const result = await client.getSimilarItems(ITEM_ID, {
			userId: USER_ID,
			limit: 12,
			fields: ['PrimaryImageAspectRatio']
		});

		expect(result.Items).toHaveLength(3);
		expect(new URL(requestedUrl).searchParams.get('limit')).toBe('12');
		expect(new URL(requestedUrl).searchParams.get('userId')).toBe(USER_ID);
		expect(traces.at(-1)?.path).toBe(`/Items/${ITEM_ID}/Similar`);
	});

	it('getSeasons et getEpisodes passent par les routes Show du SDK', async () => {
		const urls: string[] = [];
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Shows/${SERIES_ID}/Seasons`, ({ request }) => {
				urls.push(request.url);
				return HttpResponse.json(itemsResponse);
			}),
			http.get(`${JELLYFIN_ORIGIN}/Shows/${SERIES_ID}/Episodes`, ({ request }) => {
				urls.push(request.url);
				return HttpResponse.json(itemsResponse);
			})
		);

		const { client, traces } = createHarness();
		await client.getSeasons(SERIES_ID, { userId: USER_ID });
		await client.getEpisodes(SERIES_ID, { userId: USER_ID, seasonId: 'season-1' });

		expect(new URL(urls[0]).pathname).toBe(`/Shows/${SERIES_ID}/Seasons`);
		expect(new URL(urls[1]).pathname).toBe(`/Shows/${SERIES_ID}/Episodes`);
		expect(new URL(urls[1]).searchParams.get('seasonId')).toBe('season-1');
		expect(traces.map((trace) => trace.path)).toEqual([
			`/Shows/${SERIES_ID}/Seasons`,
			`/Shows/${SERIES_ID}/Episodes`
		]);
	});

	it('getLocalTrailers rend un tableau nu', async () => {
		let requestedUrl = '';
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Users/${USER_ID}/Items/${ITEM_ID}/LocalTrailers`, ({ request }) => {
				requestedUrl = request.url;
				return HttpResponse.json([{ Id: 'trailer-1', Name: 'Trailer', Type: 'Trailer' }]);
			})
		);

		const { client, traces } = createHarness();
		const trailers = await client.getLocalTrailers(ITEM_ID, { userId: USER_ID });

		expect(Array.isArray(trailers)).toBe(true);
		expect(trailers[0]?.Id).toBe('trailer-1');
		expect(new URL(requestedUrl).pathname).toBe(`/Users/${USER_ID}/Items/${ITEM_ID}/LocalTrailers`);
		expect(traces.at(-1)?.path).toBe(`/Users/${USER_ID}/Items/${ITEM_ID}/LocalTrailers`);
	});

	it('setFavorite ajoute puis retire le favori avec le même pipeline et la trace', async () => {
		const requests: Array<{ method: string; url: string }> = [];
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/UserFavoriteItems/${ITEM_ID}`, ({ request }) => {
				requests.push({ method: request.method, url: request.url });
				return HttpResponse.json({ IsFavorite: true });
			}),
			http.delete(`${JELLYFIN_ORIGIN}/UserFavoriteItems/${ITEM_ID}`, ({ request }) => {
				requests.push({ method: request.method, url: request.url });
				return HttpResponse.json({ IsFavorite: false });
			})
		);

		const { client, traces } = createHarness();
		await client.setFavorite(ITEM_ID, USER_ID, true);
		await client.setFavorite(ITEM_ID, USER_ID, false);

		expect(requests.map((request) => request.method)).toEqual(['POST', 'DELETE']);
		expect(requests.map((request) => new URL(request.url).pathname)).toEqual([
			`/UserFavoriteItems/${ITEM_ID}`,
			`/UserFavoriteItems/${ITEM_ID}`
		]);
		expect(new URL(requests[0].url).searchParams.get('userId')).toBe(USER_ID);
		expect(traces.map((trace) => `${trace.method} ${trace.path} ${trace.status}`)).toEqual([
			`POST /UserFavoriteItems/${ITEM_ID} 200`,
			`DELETE /UserFavoriteItems/${ITEM_ID} 200`
		]);
	});

	it('setPlayed marque puis démarque, avec datePlayed seulement au marquage', async () => {
		const requests: Array<{ method: string; url: string }> = [];
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/UserPlayedItems/${ITEM_ID}`, ({ request }) => {
				requests.push({ method: request.method, url: request.url });
				return HttpResponse.json({ Played: true });
			}),
			http.delete(`${JELLYFIN_ORIGIN}/UserPlayedItems/${ITEM_ID}`, ({ request }) => {
				requests.push({ method: request.method, url: request.url });
				return HttpResponse.json({ Played: false });
			})
		);

		const { client, traces } = createHarness();
		await client.setPlayed(ITEM_ID, USER_ID, true, '2026-12-02T10:00:00.000Z');
		await client.setPlayed(ITEM_ID, USER_ID, false);

		expect(requests.map((request) => request.method)).toEqual(['POST', 'DELETE']);
		expect(new URL(requests[0].url).searchParams.get('datePlayed')).toBe(
			'2026-12-02T10:00:00.000Z'
		);
		expect(new URL(requests[1].url).searchParams.get('datePlayed')).toBeNull();
		expect(traces.map((trace) => `${trace.method} ${trace.path}`)).toEqual([
			`POST /UserPlayedItems/${ITEM_ID}`,
			`DELETE /UserPlayedItems/${ITEM_ID}`
		]);
	});

	it('normalise les erreurs d’écriture sans perdre le chemin', async () => {
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/UserFavoriteItems/${ITEM_ID}`, () =>
				HttpResponse.json({ message: 'boom' }, { status: 500 })
			)
		);

		const { client } = createHarness();
		const error = await captureError(client.setFavorite(ITEM_ID, USER_ID, true));

		expect(error.kind).toBe('server');
		expect(error.status).toBe(500);
		expect(error.path).toBe(`/UserFavoriteItems/${ITEM_ID}`);
	});
});

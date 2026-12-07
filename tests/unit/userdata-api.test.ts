import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import { createJellyfinApiClient, type ApiTraceEntry } from '../../src/lib/api/index.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const USER_ID = 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f';
const ITEM_ID = '3f2b1a4c5d6e7f8091a2b3c4d5e6f708';

function createHarness(): { client: ReturnType<typeof createJellyfinApiClient>; traces: ApiTraceEntry[] } {
	const traces: ApiTraceEntry[] = [];
	const client = createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'userdata-token',
		deviceInfo: { id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 },
		trace: (entry) => traces.push(entry)
	});

	return { client, traces };
}

describe('client API — note utilisateur', () => {
	it('envoie la note comme la référence : POST /UserItems/{id}/Rating avec userId et likes', async () => {
		const requests: string[] = [];
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Users/${USER_ID}/Items/${ITEM_ID}/Rating`, ({ request }) => {
				requests.push(request.url);
				return HttpResponse.json({ Likes: true, IsFavorite: false, Played: false });
			})
		);

		const { client, traces } = createHarness();
		const result = await client.updateUserItemRating(ITEM_ID, USER_ID, true);

		expect(result.Likes).toBe(true);
		const url = new URL(requests[0]);
		expect(url.pathname).toBe(`/Users/${USER_ID}/Items/${ITEM_ID}/Rating`);
		expect(url.searchParams.has('userId')).toBe(false);
		expect(url.searchParams.get('likes')).toBe('true');
		expect(traces.at(-1)).toMatchObject({
			method: 'POST',
			path: `/Users/${USER_ID}/Items/${ITEM_ID}/Rating`,
			status: 200
		});
	});

	it('sans likes (retrait de la note), le paramètre est omis', async () => {
		let requestedUrl = '';
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Users/${USER_ID}/Items/${ITEM_ID}/Rating`, ({ request }) => {
				requestedUrl = request.url;
				return HttpResponse.json({ Likes: null });
			})
		);

		const { client } = createHarness();
		await client.updateUserItemRating(ITEM_ID, USER_ID, null);

		const url = new URL(requestedUrl);
		expect(url.pathname).toBe(`/Users/${USER_ID}/Items/${ITEM_ID}/Rating`);
		expect(url.searchParams.has('likes')).toBe(false);
	});
});

describe('client API — note numérique (#231)', () => {
	it('envoie POST /UserItems/{id}/UserData avec userId en query et { Rating } en corps', async () => {
		let requestedUrl = '';
		let requestedBody: unknown = null;
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/UserItems/${ITEM_ID}/UserData`, async ({ request }) => {
				requestedUrl = request.url;
				requestedBody = await request.json();
				return HttpResponse.json({ Rating: 8, Likes: true });
			})
		);

		const { client, traces } = createHarness();
		const result = await client.setUserItemRating(ITEM_ID, USER_ID, 8);

		expect(result.Rating).toBe(8);
		expect(result.Likes).toBe(true);
		const url = new URL(requestedUrl);
		expect(url.pathname).toBe(`/UserItems/${ITEM_ID}/UserData`);
		expect(url.searchParams.get('userId')).toBe(USER_ID);
		expect(requestedBody).toEqual({ Rating: 8 });
		expect(traces.at(-1)).toMatchObject({
			method: 'POST',
			path: `/UserItems/${ITEM_ID}/UserData`,
			status: 200
		});
	});

	it('null envoie Rating: 0 (retrait de la note)', async () => {
		let requestedBody: unknown = null;
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/UserItems/${ITEM_ID}/UserData`, async ({ request }) => {
				requestedBody = await request.json();
				return HttpResponse.json({ Rating: 0, Likes: false });
			})
		);

		const { client } = createHarness();
		await client.setUserItemRating(ITEM_ID, USER_ID, null);

		expect(requestedBody).toEqual({ Rating: 0 });
	});
});

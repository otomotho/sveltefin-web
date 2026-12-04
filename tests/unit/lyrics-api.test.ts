import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import { createJellyfinApiClient, type ApiTraceEntry } from '../../src/lib/api/index.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const ITEM_ID = 'lyrics-track-id';

function client(trace?: ApiTraceEntry[]) {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'lyrics-token',
		deviceInfo: { id: 'lyrics-device', name: 'Bun test' },
		retry: { maxRetries: 0, delayMs: 0 },
		trace: trace ? (entry) => trace.push(entry) : undefined
	});
}

describe('couche API — paroles', () => {
	it('getLyrics passe par /Audio/{id}/Lyrics et rend le DTO', async () => {
		let requestedUrl = '';
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Audio/${ITEM_ID}/Lyrics`, ({ request }) => {
				requestedUrl = request.url;
				return HttpResponse.json({
					Metadata: { IsSynced: true },
					Lyrics: [
						{ Text: 'Première ligne', Start: 0 },
						{ Text: 'Deuxième ligne', Start: 20_000_000 }
					]
				});
			})
		);

		const traces: ApiTraceEntry[] = [];
		const lyrics = await client(traces).getLyrics(ITEM_ID);

		expect(new URL(requestedUrl).pathname).toBe(`/Audio/${ITEM_ID}/Lyrics`);
		expect(lyrics.Lyrics).toHaveLength(2);
		expect(lyrics.Lyrics?.[1]?.Start).toBe(20_000_000);
		expect(traces.at(-1)).toMatchObject({
			method: 'GET',
			path: `/Audio/${ITEM_ID}/Lyrics`,
			status: 200
		});
	});

	it('laisse remonter un 404 discriminé quand l’item n’a pas de paroles', async () => {
		server.use(
			http.get(
				`${JELLYFIN_ORIGIN}/Audio/${ITEM_ID}/Lyrics`,
				() => new HttpResponse(null, { status: 404 })
			)
		);

		try {
			await client().getLyrics(ITEM_ID);
			throw new Error('La requête devait échouer.');
		} catch (caught) {
			expect(caught).toMatchObject({
				kind: 'notFound',
				status: 404,
				path: `/Audio/${ITEM_ID}/Lyrics`
			});
		}
	});
});

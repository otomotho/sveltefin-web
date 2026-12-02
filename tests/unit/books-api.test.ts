import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import {
	ApiRequestError,
	createJellyfinApiClient,
	type ApiTraceEntry
} from '../../src/lib/api/index.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const ITEM_ID = 'book-1';
const DEVICE_ID = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';

function harness(): { client: ReturnType<typeof createJellyfinApiClient>; traces: ApiTraceEntry[] } {
	const traces: ApiTraceEntry[] = [];
	const client = createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'book-token',
		deviceInfo: { id: DEVICE_ID, name: 'Bun test' },
		retry: { maxRetries: 0, delayMs: 0 },
		trace: (entry) => traces.push(entry)
	});

	return { client, traces };
}

describe('client API — fichier EPUB', () => {
	it('télécharge /Items/{id}/Download dans le même pipeline que les autres appels', async () => {
		const bytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4]);
		let requested: URL | undefined;
		const tokens: string[] = [];

		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items/${ITEM_ID}/Download`, ({ request }) => {
				requested = new URL(request.url);
				tokens.push(request.headers.get('x-emby-token') ?? '');
				return new HttpResponse(bytes, {
					status: 200,
					headers: { 'Content-Type': 'application/epub+zip' }
				});
			})
		);

		const { client, traces } = harness();
		const file = await client.getBookFile(ITEM_ID);

		expect(requested?.pathname).toBe(`/Items/${ITEM_ID}/Download`);
		expect(tokens).toEqual(['book-token']);
		expect(new Uint8Array(file)).toEqual(bytes);
		expect(traces).toHaveLength(1);
		expect(traces[0]).toMatchObject({
			method: 'GET',
			path: `/Items/${ITEM_ID}/Download`,
			query: {},
			status: 200
		});
		expect(typeof traces[0]!.durationMs).toBe('number');
	});

	it('un livre absent renvoie une erreur discriminée, pas un fichier vide', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items/${ITEM_ID}/Download`, () =>
				new HttpResponse(null, { status: 404 })
			)
		);

		const { client } = harness();

		try {
			await client.getBookFile(ITEM_ID);
			throw new Error('Le téléchargement devait échouer.');
		} catch (error) {
			expect(error).toBeInstanceOf(ApiRequestError);
			expect((error as ApiRequestError).kind).toBe('notFound');
			expect((error as ApiRequestError).path).toBe(`/Items/${ITEM_ID}/Download`);
		}
	});
});

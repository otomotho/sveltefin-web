import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import {
	createJellyfinApiClient,
	type ApiRequestError,
	type ApiTraceEntry
} from '../../src/lib/api/index.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const USER_ID = 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f';
const COLLECTION_ID = 'c011ec71000000000000000000000001';
const ITEM_ID = '3f2b1a4c5d6e7f8091a2b3c4d5e6f708';

interface Harness {
	readonly client: ReturnType<typeof createJellyfinApiClient>;
	readonly traces: ApiTraceEntry[];
}

function createHarness(): Harness {
	const traces: ApiTraceEntry[] = [];
	const client = createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'collections-token',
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

describe('client API — collections', () => {
	it('getCollections demande les BoxSet récursifs avec les paramètres de la référence', async () => {
		let requestedUrl = '';
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items`, ({ request }) => {
				requestedUrl = request.url;
				return HttpResponse.json({
					Items: [{ Id: COLLECTION_ID, Name: 'The Matrix Collection', Type: 'BoxSet' }],
					TotalRecordCount: 1,
					StartIndex: 0
				});
			})
		);

		const { client, traces } = createHarness();
		const result = await client.getCollections();

		const url = new URL(requestedUrl);
		expect(url.searchParams.getAll('includeItemTypes').join(',')).toBe('BoxSet');
		expect(url.searchParams.get('recursive')).toBe('true');
		expect(url.searchParams.getAll('sortBy').join(',')).toBe('SortName');
		expect(url.searchParams.get('enableTotalRecordCount')).toBe('false');
		expect(url.searchParams.get('userId')).toBeNull();
		expect(result.Items?.[0]?.Id).toBe(COLLECTION_ID);
		expect(traces.at(-1)).toMatchObject({ method: 'GET', path: '/Items', status: 200 });
	});

	it('addToCollection poste les ids en query sur /Collections/{id}/Items', async () => {
		const requests: Array<{ method: string; url: string }> = [];
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Collections/${COLLECTION_ID}/Items`, ({ request }) => {
				requests.push({ method: request.method, url: request.url });
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client, traces } = createHarness();
		await client.addToCollection(COLLECTION_ID, [ITEM_ID]);

		const url = new URL(requests[0]!.url);
		expect(requests[0]!.method).toBe('POST');
		expect(url.pathname).toBe(`/Collections/${COLLECTION_ID}/Items`);
		expect(url.searchParams.getAll('ids').join(',')).toBe(ITEM_ID);
		expect(traces.at(-1)).toMatchObject({
			method: 'POST',
			path: `/Collections/${COLLECTION_ID}/Items`,
			status: 204
		});
	});

	it('removeFromCollection supprime les ids en query sur /Collections/{id}/Items', async () => {
		const requests: Array<{ method: string; url: string }> = [];
		server.use(
			http.delete(`${JELLYFIN_ORIGIN}/Collections/${COLLECTION_ID}/Items`, ({ request }) => {
				requests.push({ method: request.method, url: request.url });
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client, traces } = createHarness();
		await client.removeFromCollection(COLLECTION_ID, [ITEM_ID]);

		const url = new URL(requests[0]!.url);
		expect(requests[0]!.method).toBe('DELETE');
		expect(url.pathname).toBe(`/Collections/${COLLECTION_ID}/Items`);
		expect(url.searchParams.getAll('ids').join(',')).toBe(ITEM_ID);
		expect(traces.at(-1)).toMatchObject({
			method: 'DELETE',
			path: `/Collections/${COLLECTION_ID}/Items`,
			status: 204
		});
	});

	it('normalise une erreur de collection sans perdre le chemin', async () => {
		server.use(
			http.delete(`${JELLYFIN_ORIGIN}/Collections/${COLLECTION_ID}/Items`, () =>
				HttpResponse.json({ message: 'boom' }, { status: 500 })
			)
		);

		const { client } = createHarness();
		const error = await captureError(client.removeFromCollection(COLLECTION_ID, [ITEM_ID]));

		expect(error.kind).toBe('server');
		expect(error.status).toBe(500);
		expect(error.path).toBe(`/Collections/${COLLECTION_ID}/Items`);
	});
});

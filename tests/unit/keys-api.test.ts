import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import {
	createJellyfinApiClient,
	type ApiTraceEntry,
	type AuthenticationInfoQueryResult,
	type CreateApiClientOptions
} from '#lib/api/index.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const TOKEN = 'server-session-token';
const API_KEY = 'e2b9b0bb6f4d4a67ad0a3a9a89d4a2f1';

const KEYS: AuthenticationInfoQueryResult = {
	Items: [
		{
			Id: 0,
			AccessToken: API_KEY,
			AppName: 'Salon',
			DateCreated: '2026-12-03T10:00:00.0000000Z'
		}
	],
	TotalRecordCount: 1,
	StartIndex: 0
};

interface Harness {
	readonly client: ReturnType<typeof createJellyfinApiClient>;
	readonly traces: ApiTraceEntry[];
}

function createHarness(overrides: Partial<CreateApiClientOptions> = {}): Harness {
	const traces: ApiTraceEntry[] = [];
	const client = createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: TOKEN,
		deviceInfo: { id: 'keys-api-device', name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 },
		trace: (entry) => traces.push(entry),
		...overrides
	});

	return { client, traces };
}

describe('client API — clés API', () => {
	it('getKeys lit GET /Auth/Keys sans paramètre', async () => {
		let requestedUrl = '';
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Auth/Keys`, ({ request }) => {
				requestedUrl = request.url;
				return HttpResponse.json(KEYS);
			})
		);

		const { client, traces } = createHarness();
		const result = await client.getKeys();

		expect(result.Items?.map((entry) => entry.AppName)).toEqual(['Salon']);
		expect(new URL(requestedUrl).pathname).toBe('/Auth/Keys');
		expect(new URL(requestedUrl).search).toBe('');
		expect(traces.at(-1)).toMatchObject({
			method: 'GET',
			path: '/Auth/Keys',
			status: 200
		});
	});

	it('createKey envoie POST /Auth/Keys?app=… et accepte un 204 sans corps', async () => {
		let method = '';
		let query: URLSearchParams | undefined;
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Auth/Keys`, ({ request }) => {
				method = request.method;
				query = new URL(request.url).searchParams;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client, traces } = createHarness();
		const result = await client.createKey('Salon');

		// 204 sans corps : Axios rend une chaîne vide, jamais un objet exploitable.
		expect(result).toBeFalsy();
		expect(method).toBe('POST');
		expect(query?.get('app')).toBe('Salon');
		expect(traces.at(-1)).toMatchObject({
			method: 'POST',
			path: '/Auth/Keys',
			query: { app: 'Salon' },
			status: 204
		});
	});

	it('revokeKey envoie DELETE /Auth/Keys/{key} en encodant le jeton', async () => {
		const key = 'abc/def+ghi==';
		let method = '';
		let pathname = '';
		server.use(
			http.delete(`${JELLYFIN_ORIGIN}/Auth/Keys/:key`, ({ request }) => {
				method = request.method;
				pathname = new URL(request.url).pathname;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client } = createHarness();
		await client.revokeKey(key);

		expect(method).toBe('DELETE');
		expect(pathname).toBe(`/Auth/Keys/${encodeURIComponent(key)}`);
	});

	it('la trace de revokeKey ne divulgue jamais la clé', async () => {
		server.use(
			http.delete(`${JELLYFIN_ORIGIN}/Auth/Keys/:key`, () =>
				new HttpResponse(null, { status: 204 })
			)
		);

		const { client, traces } = createHarness();
		await client.revokeKey(API_KEY);

		expect(traces.at(-1)).toMatchObject({ method: 'DELETE', path: '/Auth/Keys/{key}' });
		expect(JSON.stringify(traces)).not.toContain(API_KEY);
	});

	it('une erreur de révocation ne recopie pas la clé dans le message', async () => {
		server.use(
			http.delete(`${JELLYFIN_ORIGIN}/Auth/Keys/:key`, () =>
				new HttpResponse(null, { status: 500 })
			)
		);

		const { client } = createHarness();

		const error = await client.revokeKey(API_KEY).catch((caught: unknown) => caught);

		expect(error).toMatchObject({ kind: 'server', status: 500, path: '/Auth/Keys/{key}' });
		expect(String((error as Error).message)).not.toContain(API_KEY);
	});
});

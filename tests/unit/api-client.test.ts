import { describe, expect, it } from 'bun:test';
import { delay, http, HttpResponse } from 'msw';
import type { AuthenticationResult } from '@jellyfin/sdk/lib/generated-client/models';
import {
	createJellyfinApiClient,
	type ApiRequestError,
	type ApiTraceEntry,
	type CreateApiClientOptions
} from '../../src/lib/api/index.js';
import {
	DEMO_USER_ID,
	itemsResponse,
	librariesResponse,
	playbackInfoResponse,
	userResponse
} from '../fixtures/api';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const ITEM_ID = '3f2b1a4c5d6e7f8091a2b3c4d5e6f708';
const DEVICE_ID = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
const TOKEN = 's3cr3t-token-value';

interface Harness {
	readonly client: ReturnType<typeof createJellyfinApiClient>;
	readonly traces: ApiTraceEntry[];
}

function createHarness(overrides: Partial<CreateApiClientOptions> = {}): Harness {
	const traces: ApiTraceEntry[] = [];
	const client = createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: TOKEN,
		clientInfo: { name: 'sveltefin-web', version: '0.0.0-test' },
		deviceInfo: { id: DEVICE_ID, name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 },
		trace: (entry) => traces.push(entry),
		...overrides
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

describe('client API — en-têtes et succès', () => {
	it('envoie les en-têtes MediaBrowser et X-Emby, et rend le corps typé', async () => {
		let received: Headers | undefined;

		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Users/Me`, ({ request }) => {
				received = request.headers;
				return HttpResponse.json(userResponse);
			})
		);

		const { client, traces } = createHarness();
		const user = await client.getCurrentUser();

		expect(user.Id).toBe(DEMO_USER_ID);

		const authorization = received?.get('authorization') ?? '';
		expect(authorization).toStartWith('MediaBrowser ');
		expect(authorization).toContain('Client="sveltefin-web"');
		expect(authorization).toContain(`DeviceId="${DEVICE_ID}"`);
		expect(authorization).toContain('Version="0.0.0-test"');
		expect(authorization).toContain(`Token="${TOKEN}"`);

		expect(received?.get('x-emby-client')).toBe('sveltefin-web');
		expect(received?.get('x-emby-device')).toBe('Bun test');
		expect(received?.get('x-emby-deviceid')).toBe(DEVICE_ID);
		expect(received?.get('x-emby-version')).toBe('0.0.0-test');
		expect(received?.get('x-emby-token')).toBe(TOKEN);

		expect(traces).toHaveLength(1);
		expect(traces[0]).toMatchObject({
			method: 'GET',
			path: '/Users/Me',
			query: {},
			status: 200
		});
		expect(traces[0].durationMs).toBeGreaterThanOrEqual(0);
	});

	it('ne met jamais le token dans la trace', async () => {
		const { client, traces } = createHarness();
		await client.getCurrentUser();

		const serialized = JSON.stringify(traces);
		expect(serialized).not.toContain(TOKEN);
		expect(serialized).not.toContain('Authorization');
		expect(Object.keys(traces[0]).sort()).toEqual([
			'durationMs',
			'method',
			'path',
			'query',
			'status'
		]);
	});
});

describe('client API — erreurs normalisées', () => {
	it('distingue un 401 en `unauthorized` sans lire le message', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Users/Me`, () => new HttpResponse(null, { status: 401 }))
		);

		const { client, traces } = createHarness();
		const error = await captureError(client.getCurrentUser());

		expect(error.kind).toBe('unauthorized');
		expect(error.status).toBe(401);
		expect(traces[0].status).toBe(401);
	});

	it('distingue un 404 en `notFound`', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items/:itemId`, () => new HttpResponse(null, { status: 404 }))
		);

		const { client } = createHarness();
		const error = await captureError(client.getItem(ITEM_ID));

		expect(error.kind).toBe('notFound');
		expect(error.status).toBe(404);
	});

	it('classe un 500 en `server` avec son statut', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Users/Me`, () => new HttpResponse(null, { status: 500 }))
		);

		const { client } = createHarness();
		const error = await captureError(client.getCurrentUser());

		expect(error.kind).toBe('server');
		expect(error.status).toBe(500);
	});

	it('classe un dépassement de délai en `timeout`', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Users/Me`, async () => {
				await delay(200);
				return HttpResponse.json(userResponse);
			})
		);

		const { client, traces } = createHarness({ timeoutMs: 20 });
		const error = await captureError(client.getCurrentUser());

		expect(error.kind).toBe('timeout');
		expect(error.status).toBeUndefined();
		expect(traces[0].status).toBeNull();
	});

	it('classe une annulation en `aborted` sans requête', async () => {
		let calls = 0;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Users/Me`, () => {
				calls += 1;
				return HttpResponse.json(userResponse);
			})
		);

		const controller = new AbortController();
		controller.abort();

		const { client } = createHarness();
		const error = await captureError(client.getCurrentUser({ signal: controller.signal }));

		expect(error.kind).toBe('aborted');
		expect(calls).toBe(0);
	});
});

describe('client API — politique de retry', () => {
	it('réessaie deux erreurs réseau puis réussit', async () => {
		let attempts = 0;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Users/Me`, () => {
				attempts += 1;
				return attempts <= 2 ? HttpResponse.error() : HttpResponse.json(userResponse);
			})
		);

		const { client, traces } = createHarness({
			retry: { maxRetries: 2, delayMs: 0 }
		});
		const user = await client.getCurrentUser();

		expect(user.Id).toBe(DEMO_USER_ID);
		expect(attempts).toBe(3);
		expect(traces.map((entry) => entry.status)).toEqual([null, null, 200]);
	});

	it('ne réessaie pas un 404', async () => {
		let attempts = 0;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items/:itemId`, () => {
				attempts += 1;
				return new HttpResponse(null, { status: 404 });
			})
		);

		const { client, traces } = createHarness({
			retry: { maxRetries: 2, delayMs: 0 }
		});
		const error = await captureError(client.getItem(ITEM_ID));

		expect(error.kind).toBe('notFound');
		expect(attempts).toBe(1);
		expect(traces).toHaveLength(1);
	});
});

describe('client API — enveloppes typées', () => {
	it('transmet la query de getItems et la trace', async () => {
		let query: URLSearchParams | undefined;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items`, ({ request }) => {
				query = new URL(request.url).searchParams;
				return HttpResponse.json(itemsResponse);
			})
		);

		const { client, traces } = createHarness();
		const result = await client.getItems({
			userId: DEMO_USER_ID,
			parentId: 'library-1',
			limit: 10,
			includeItemTypes: ['Movie'],
			sortBy: ['SortName'],
			sortOrder: ['Ascending'],
			enableUserData: true
		});

		expect(result.Items).toHaveLength(itemsResponse.Items?.length ?? 0);
		expect(query?.get('userId')).toBe(DEMO_USER_ID);
		expect(query?.get('parentId')).toBe('library-1');
		expect(query?.get('limit')).toBe('10');
		expect(query?.getAll('sortBy')).toEqual(['SortName']);
		expect(traces[0]).toMatchObject({
			method: 'GET',
			path: '/Items',
			status: 200,
			query: {
				userId: DEMO_USER_ID,
				parentId: 'library-1',
				limit: '10',
				includeItemTypes: ['Movie'],
				sortBy: ['SortName'],
				sortOrder: ['Ascending'],
				enableUserData: 'true'
			}
		});
	});

	it('expose getItem, getViews et getPlaybackInfo', async () => {
		const item = itemsResponse.Items?.[0];
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items/:itemId`, () => HttpResponse.json(item)),
			http.get(`${JELLYFIN_ORIGIN}/UserViews`, () => HttpResponse.json(librariesResponse)),
			http.post(`${JELLYFIN_ORIGIN}/Items/:itemId/PlaybackInfo`, () =>
				HttpResponse.json(playbackInfoResponse)
			)
		);

		const { client, traces } = createHarness();

		expect((await client.getItem(ITEM_ID, { userId: DEMO_USER_ID })).Id).toBe(ITEM_ID);
		expect((await client.getViews({ userId: DEMO_USER_ID })).Items).toHaveLength(
			librariesResponse.Items?.length ?? 0
		);
		expect(
			(await client.getPlaybackInfo(ITEM_ID, { userId: DEMO_USER_ID })).MediaSources
		).toHaveLength(playbackInfoResponse.MediaSources?.length ?? 0);

		expect(traces.map((entry) => [entry.method, entry.path])).toEqual([
			['GET', `/Items/${ITEM_ID}`],
			['GET', '/UserViews'],
			['POST', `/Items/${ITEM_ID}/PlaybackInfo`]
		]);
		expect(traces.map((entry) => entry.query)).toEqual([
			{ userId: DEMO_USER_ID },
			{ userId: DEMO_USER_ID },
			{ userId: DEMO_USER_ID }
		]);
	});

	it('authentifie et adopte le jeton retourné', async () => {
		const authenticated: AuthenticationResult = {
			User: userResponse,
			AccessToken: 'new-token',
			ServerId: userResponse.ServerId
		};
		let body: unknown;
		const seenHeaders: { token: string | null } = { token: null };

		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Users/AuthenticateByName`, async ({ request }) => {
				body = await request.json();
				return HttpResponse.json(authenticated);
			}),
			http.get(`${JELLYFIN_ORIGIN}/Users/Me`, ({ request }) => {
				seenHeaders.token = request.headers.get('x-emby-token');
				return HttpResponse.json(userResponse);
			})
		);

		const { client } = createHarness({ accessToken: undefined });
		const result = await client.authenticate('thomas', 'mot-de-passe');

		expect(result.AccessToken).toBe('new-token');
		expect(body).toEqual({ Username: 'thomas', Pw: 'mot-de-passe' });
		expect(client.accessToken).toBe('new-token');

		await client.getCurrentUser();
		expect(seenHeaders.token).toBe('new-token');
	});

	it('retire les paramètres sensibles de la trace', async () => {
		server.use(http.get(`${JELLYFIN_ORIGIN}/Items`, () => HttpResponse.json(itemsResponse)));

		const { client, traces } = createHarness();
		await client.getItems({
			userId: DEMO_USER_ID,
			// Un appelant fautif ne doit pas faire fuiter un secret dans la trace.
			apiKey: 'should-not-leak'
		} as Parameters<typeof client.getItems>[0]);

		expect(traces[0].query).toEqual({ userId: DEMO_USER_ID });
		expect(JSON.stringify(traces)).not.toContain('should-not-leak');
	});
});

import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import {
	createJellyfinApiClient,
	type ApiRequestError,
	type ApiTraceEntry,
	type CreateApiClientOptions
} from '../../src/lib/api/index.js';
import { DEMO_SERVER_ID, userResponse } from '../fixtures/api';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const DEVICE_ID = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
const SECRET = '3f2b1a4c5d6e7f8091a2b3c4d5e6f7089a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d';
const CODE = '482913';

function createHarness(overrides: Partial<CreateApiClientOptions> = {}) {
	const traces: ApiTraceEntry[] = [];
	const client = createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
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

describe('client API — QuickConnect', () => {
	it('initiation : POST /QuickConnect/Initiate sans jeton, tracé comme les autres appels', async () => {
		let authorization: string | null = null;

		server.use(
			http.post(`${JELLYFIN_ORIGIN}/QuickConnect/Initiate`, ({ request }) => {
				authorization = request.headers.get('authorization');
				return HttpResponse.json({ Secret: SECRET, Code: CODE, Authenticated: false });
			})
		);

		const { client, traces } = createHarness();
		const result = await client.initiateQuickConnect();

		expect(result.Code).toBe(CODE);
		expect(result.Secret).toBe(SECRET);
		expect(authorization ?? '').toContain('Token=""');
		expect(traces).toMatchObject([
			{ method: 'POST', path: '/QuickConnect/Initiate', status: 200 }
		]);
	});

	it('polling : GET /QuickConnect/Connect?secret=… avec le secret exact', async () => {
		const received: { secret: string | null } = { secret: null };

		server.use(
			http.get(`${JELLYFIN_ORIGIN}/QuickConnect/Connect`, ({ request }) => {
				received.secret = new URL(request.url).searchParams.get('secret');
				return HttpResponse.json({ Secret: SECRET, Code: CODE, Authenticated: true });
			})
		);

		const { client, traces } = createHarness();
		const state = await client.getQuickConnectState(SECRET);

		expect(received.secret).toBe(SECRET);
		expect(state.Authenticated).toBe(true);
		expect(traces).toMatchObject([
			{ method: 'GET', path: '/QuickConnect/Connect', status: 200 }
		]);
		// Le secret est une clé sensible : la trace ne le contient jamais.
		expect(traces[0]?.query).toEqual({});
	});

	it('polling : un secret inconnu ou expiré est un 404 discriminé', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/QuickConnect/Connect`, () =>
				HttpResponse.json({ message: 'Unknown secret' }, { status: 404 })
			)
		);

		const { client } = createHarness();
		const error = await captureError(client.getQuickConnectState(SECRET));

		expect(error.kind).toBe('notFound');
		expect(error.status).toBe(404);
		expect(error.path).toBe('/QuickConnect/Connect');
	});

	it('approbation : POST /Users/AuthenticateWithQuickConnect porte le secret et le jeton est adopté', async () => {
		const TOKEN = 'quick-connect-token';
		let body: unknown;

		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Users/AuthenticateWithQuickConnect`, async ({ request }) => {
				body = await request.json();
				return HttpResponse.json({
					User: userResponse,
					AccessToken: TOKEN,
					ServerId: DEMO_SERVER_ID
				});
			})
		);

		const { client, traces } = createHarness();
		const result = await client.authenticateWithQuickConnect(SECRET);

		expect(body).toEqual({ Secret: SECRET });
		expect(result.AccessToken).toBe(TOKEN);
		expect(result.User?.Id).toBe(userResponse.Id);
		expect(client.accessToken).toBe(TOKEN);
		expect(traces).toMatchObject([
			{ method: 'POST', path: '/Users/AuthenticateWithQuickConnect', status: 200 }
		]);
	});

	it('un refus (401/403) remonte le statut sans masquer la cause', async () => {
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Users/AuthenticateWithQuickConnect`, () =>
				HttpResponse.json({ message: 'nope' }, { status: 403 })
			)
		);

		const { client } = createHarness();
		const error = await captureError(client.authenticateWithQuickConnect(SECRET));

		expect(error.status).toBe(403);
		expect(error.kind).toBe('server');
	});
});

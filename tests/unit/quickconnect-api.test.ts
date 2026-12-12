import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import {
	createJellyfinApiClient,
	type ApiRequestError,
	type ApiTraceEntry,
	type CreateApiClientOptions
} from '../../src/lib/api/index.js';
import { DEMO_USER_ID, userResponse } from '../fixtures/api';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const DEVICE_ID = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
const TOKEN = 'quick-connect-authorizer-token';
const CODE = '482913';
const OTHER_USER_ID = '7a6b5c4d3e2f10908172a3b4c5d6e7f8';

function createHarness(overrides: Partial<CreateApiClientOptions> = {}) {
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

describe('client API — autorisation QuickConnect', () => {
	it('autorise un code pour un utilisateur : POST /QuickConnect/Authorize?code=&userId=', async () => {
		const received: { code: string | null; userId: string | null } = { code: null, userId: null };

		server.use(
			http.post(`${JELLYFIN_ORIGIN}/QuickConnect/Authorize`, ({ request }) => {
				const url = new URL(request.url);
				received.code = url.searchParams.get('code');
				received.userId = url.searchParams.get('userId');
				return HttpResponse.json(true);
			})
		);

		const { client, traces } = createHarness();
		const authorized = await client.authorizeQuickConnect(CODE, OTHER_USER_ID);

		expect(authorized).toBe(true);
		expect(received).toEqual({ code: CODE, userId: OTHER_USER_ID });
		expect(traces).toMatchObject([
			{
				method: 'POST',
				path: '/QuickConnect/Authorize',
				query: { code: CODE, userId: OTHER_USER_ID },
				status: 200
			}
		]);
	});

	it('sans userId, le serveur autorise pour l’utilisateur du jeton', async () => {
		const received: { userId: string | null } = { userId: 'absent' };

		server.use(
			http.post(`${JELLYFIN_ORIGIN}/QuickConnect/Authorize`, ({ request }) => {
				received.userId = new URL(request.url).searchParams.get('userId');
				return HttpResponse.json(true);
			})
		);

		const { client } = createHarness();
		await client.authorizeQuickConnect(CODE);

		expect(received.userId).toBeNull();
	});

	it('un code inconnu ou expiré est un 404, distinct d’un refus', async () => {
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/QuickConnect/Authorize`, () =>
				HttpResponse.json({ message: 'Unable to find request' }, { status: 404 })
			)
		);

		const { client } = createHarness();
		const error = await captureError(client.authorizeQuickConnect(CODE, DEMO_USER_ID));

		expect(error.kind).toBe('notFound');
		expect(error.status).toBe(404);
		expect(error.path).toBe('/QuickConnect/Authorize');
	});

	it('un utilisateur inconnu remonte un 403 avec son statut', async () => {
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/QuickConnect/Authorize`, () =>
				HttpResponse.json({ message: 'Unknown user id' }, { status: 403 })
			)
		);

		const { client } = createHarness();
		const error = await captureError(client.authorizeQuickConnect(CODE, 'inconnu'));

		expect(error.status).toBe(403);
		expect(error.kind).toBe('server');
	});
});

describe('client API — appareil à connecter (Initiate → Connect → jeton)', () => {
	const SECRET = 'secret-connexion-rapide';

	it('POST /QuickConnect/Initiate rend le code et le secret', async () => {
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/QuickConnect/Initiate`, () =>
				HttpResponse.json({ Code: CODE, Secret: SECRET, Authenticated: false })
			)
		);

		const { client, traces } = createHarness({ accessToken: undefined });
		const result = await client.initiateQuickConnect();

		expect(result).toMatchObject({ Code: CODE, Secret: SECRET, Authenticated: false });
		expect(traces).toMatchObject([
			{ method: 'POST', path: '/QuickConnect/Initiate', status: 200 }
		]);
	});

	it('GET /QuickConnect/Connect porte le secret et rend l’état d’approbation', async () => {
		const received: { secret: string | null } = { secret: null };

		server.use(
			http.get(`${JELLYFIN_ORIGIN}/QuickConnect/Connect`, ({ request }) => {
				received.secret = new URL(request.url).searchParams.get('secret');
				return HttpResponse.json({ Code: CODE, Secret: SECRET, Authenticated: true });
			})
		);

		const { client, traces } = createHarness({ accessToken: undefined });
		const state = await client.connectQuickConnect(SECRET);

		expect(state.Authenticated).toBe(true);
		expect(received.secret).toBe(SECRET);
		// La trace ne doit jamais porter le secret (nettoyage commun des queries).
		expect(traces).toMatchObject([
			{ method: 'GET', path: '/QuickConnect/Connect', query: {}, status: 200 }
		]);
	});

	it('un code inconnu est un 404 distinct d’un serveur indisponible', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/QuickConnect/Connect`, () =>
				HttpResponse.json({ message: 'Unknown request' }, { status: 404 })
			)
		);

		const { client } = createHarness({ accessToken: undefined });
		const error = await captureError(client.connectQuickConnect('inconnu'));

		expect(error.kind).toBe('notFound');
		expect(error.path).toBe('/QuickConnect/Connect');
	});

	it('POST /Users/AuthenticateWithQuickConnect échange le secret contre un jeton adopté', async () => {
		let body: unknown = null;
		let tokenHeader: string | null = null;

		server.use(
			http.post(
				`${JELLYFIN_ORIGIN}/Users/AuthenticateWithQuickConnect`,
				async ({ request }) => {
					body = await request.json();
					tokenHeader = request.headers.get('x-emby-token');
					return HttpResponse.json({
						User: userResponse,
						AccessToken: 'jeton-echange',
						ServerId: 'server-1'
					});
				}
			)
		);

		const { client, traces } = createHarness({ accessToken: undefined });
		const result = await client.authenticateWithQuickConnect(SECRET);

		expect(result.AccessToken).toBe('jeton-echange');
		expect(client.accessToken).toBe('jeton-echange');
		expect(tokenHeader).toBeNull();
		expect(traces).toMatchObject([
			{ method: 'POST', path: '/Users/AuthenticateWithQuickConnect', status: 200 }
		]);
		expect(body).toEqual({ Secret: SECRET });
	});
});

describe('client API — utilisateurs de l’autoriseur', () => {
	it('GET /Users rend la liste des comptes', async () => {
		const otherUser = { ...userResponse, Id: OTHER_USER_ID, Name: 'invité' };

		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Users`, () => HttpResponse.json([userResponse, otherUser]))
		);

		const { client, traces } = createHarness();
		const users = await client.getUsers();

		expect(users.map((user) => user.Name)).toEqual(['thomas', 'invité']);
		expect(traces).toMatchObject([{ method: 'GET', path: '/Users', status: 200 }]);
	});
});

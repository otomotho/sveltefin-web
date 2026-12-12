import { tick } from 'svelte';
import { render } from '@testing-library/svelte';
import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';
import type { AuthenticationResult, UserDto } from '@jellyfin/sdk/lib/generated-client/models';

import { type ApiTraceEntry } from '#lib/api/index.js';
import {
	CREDENTIALS_STORAGE_KEY,
	readCredentials,
	writeCredentials,
	type StorageLike
} from '#lib/connection/index.js';
import {
	SessionError,
	createSessionStore,
	getSessionStore,
	setSessionStore
} from '#lib/session/session.svelte.js';
import { DEVICE_ID_STORAGE_KEY, DEVICE_NAME } from '#lib/session/device.js';
import GuardHarness from '../fixtures/GuardHarness.svelte';
import { DEMO_SERVER_ID, DEMO_USER_ID, userResponse } from '../fixtures/api';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const TOKEN = 's3cr3t-token-value';
const PASSWORD = 'mot-de-passe-très-secret';

function memoryStorage(initial: Record<string, string> = {}): StorageLike {
	const values = new Map(Object.entries(initial));

	return {
		getItem: (key) => values.get(key) ?? null,
		setItem: (key, value) => {
			values.set(key, value);
		},
		removeItem: (key) => {
			values.delete(key);
		}
	};
}

function seededStorage(overrides: Record<string, unknown> = {}): StorageLike {
	const storage = memoryStorage();
	writeCredentials(
		{
			Servers: [
				{
					Id: DEMO_SERVER_ID,
					Name: 'guinness',
					ManualAddress: JELLYFIN_ORIGIN,
					LastConnectionMode: 2,
					DateLastAccessed: 1,
					...overrides
				}
			]
		},
		storage
	);

	return storage;
}

function authResult(user: UserDto = userResponse, token = TOKEN): AuthenticationResult {
	return { User: user, AccessToken: token, ServerId: DEMO_SERVER_ID };
}

function adminUser(): UserDto {
	return {
		...userResponse,
		Policy: { ...userResponse.Policy, IsAdministrator: true }
	};
}

function createSession(
	storage: StorageLike = seededStorage(),
	overrides: Record<string, unknown> = {}
) {
	let clock = 1_780_000_000_000;
	const traces: ApiTraceEntry[] = [];

	const session = createSessionStore({
		storage,
		serverId: DEMO_SERVER_ID,
		now: () => clock++,
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 },
		trace: (entry) => traces.push(entry),
		...overrides
	});

	return { session, storage, traces };
}

async function captureError(promise: Promise<unknown>): Promise<SessionError> {
	try {
		await promise;
	} catch (caught) {
		return caught as SessionError;
	}

	throw new Error('L’appel devait échouer mais a réussi.');
}

describe('session — login', () => {
	it('authentifie avec le corps et les en-têtes de la référence', async () => {
		const storage = seededStorage();
		let body: unknown;
		let seen: Headers | undefined;
		let url = '';

		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Users/AuthenticateByName`, async ({ request }) => {
				body = await request.json();
				seen = request.headers;
				url = request.url;
				return HttpResponse.json(authResult());
			})
		);

		const { session, traces } = createSession(storage);
		const user = await session.login('thomas', PASSWORD);

		expect(body).toEqual({ Username: 'thomas', Pw: PASSWORD });
		expect(url).not.toContain(TOKEN);
		expect(url).not.toContain(PASSWORD);

		const authorization = seen?.get('authorization') ?? '';
		expect(authorization).toStartWith('MediaBrowser ');
		// Le SDK encode chaque valeur du header, comme la référence.
		expect(authorization).toContain('Client="sveltefin-web"');
		expect(authorization).toContain(`Device="${encodeURIComponent(DEVICE_NAME)}"`);
		expect(authorization).toContain(`DeviceId="${encodeURIComponent(session.deviceId)}"`);
		expect(authorization).toContain('Version="0.0.0"');
		// Aucun jeton avant l'authentification.
		expect(authorization).toContain('Token=""');

		expect(seen?.get('x-emby-client')).toBe('sveltefin-web');
		expect(seen?.get('x-emby-device')).toBe(DEVICE_NAME);
		expect(seen?.get('x-emby-deviceid')).toBe(session.deviceId);
		expect(seen?.get('x-emby-version')).toBe('0.0.0');
		// La requête de login ne porte pas encore de jeton.
		expect(seen?.get('x-emby-token')).toBeNull();

		expect(user).toEqual({ id: DEMO_USER_ID, name: 'thomas', isAdmin: false });
		expect(session.status).toBe('signedIn');
		expect(session.user).toEqual({ id: DEMO_USER_ID, name: 'thomas', isAdmin: false });
		expect(session.connection.state.status).toBe('connected');

		// Le stockage de credentials garde le jeton et l’utilisateur, jamais le mot de passe.
		const raw = storage.getItem(CREDENTIALS_STORAGE_KEY) ?? '';
		const stored = JSON.parse(raw) as { Servers: Array<Record<string, unknown>> };
		expect(stored.Servers[0].AccessToken).toBe(TOKEN);
		expect(stored.Servers[0].UserId).toBe(DEMO_USER_ID);
		expect(JSON.stringify(stored)).not.toContain(PASSWORD);

		// Ni l’URL ni la trace ne transportent un secret.
		expect(traces).toHaveLength(1);
		expect(traces[0]).toMatchObject({
			method: 'POST',
			path: '/Users/AuthenticateByName',
			query: {},
			status: 200
		});
		expect(JSON.stringify(traces)).not.toContain(TOKEN);
		expect(JSON.stringify(traces)).not.toContain(PASSWORD);
	});

	it('adopte le drapeau administrateur de la politique utilisateur', async () => {
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Users/AuthenticateByName`, () =>
				HttpResponse.json(authResult(adminUser()))
			)
		);

		const { session } = createSession();
		const user = await session.login('admin', PASSWORD);

		expect(user.isAdmin).toBe(true);
		expect(session.connection.state.user?.isAdmin).toBe(true);
	});

	it('garde le jeton quand le serveur a été réinstallé (même adresse, nouvel Id)', async () => {
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Users/AuthenticateByName`, () =>
				HttpResponse.json(authResult())
			)
		);

		// L'entrée mémorisée porte l'ancien Id de la même adresse.
		const storage = memoryStorage();
		writeCredentials(
			{
				Servers: [
					{
						Id: 'ancien-serveur',
						Name: 'guinness',
						ManualAddress: JELLYFIN_ORIGIN,
						LastConnectionMode: 2,
						DateLastAccessed: 1
					}
				]
			},
			storage
		);

		const { session } = createSession(storage, { serverId: 'ancien-serveur' });
		await session.login('thomas', PASSWORD);

		const stored = readCredentials(storage).Servers;
		const reinstalled = stored.find((entry) => entry.Id === DEMO_SERVER_ID);

		expect(reinstalled?.AccessToken).toBe(TOKEN);
		expect(reinstalled?.UserId).toBe(DEMO_USER_ID);
		expect(stored.some((entry) => entry.Id === 'ancien-serveur')).toBe(false);
	});

	it('distingue un mauvais mot de passe (401)', async () => {
		server.use(
			http.post(
				`${JELLYFIN_ORIGIN}/Users/AuthenticateByName`,
				() => new HttpResponse('Invalid username or password.', { status: 401 })
			)
		);

		const { session, storage } = createSession(
			seededStorage({ AccessToken: 'ancien-jeton', UserId: 'ancien-utilisateur' })
		);
		const error = await captureError(session.login('thomas', 'faux'));

		expect(error).toBeInstanceOf(SessionError);
		expect(error.kind).toBe('invalid-credentials');
		expect(session.status).toBe('signedOut');
		expect(session.connection.state.status).toBe('disconnected');
		expect(readCredentials(storage).Servers[0].AccessToken).toBeNull();
		expect(readCredentials(storage).Servers[0].UserId).toBeNull();
	});

	it('distingue un compte désactivé (403)', async () => {
		server.use(
			http.post(
				`${JELLYFIN_ORIGIN}/Users/AuthenticateByName`,
				() => new HttpResponse('The thomas account is currently disabled.', { status: 403 })
			)
		);

		const { session } = createSession();
		const error = await captureError(session.login('thomas', PASSWORD));

		expect(error.kind).toBe('account-disabled');
		expect(session.status).toBe('signedOut');
	});

	it('distingue un refus de politique de mot de passe (400)', async () => {
		server.use(
			http.post(
				`${JELLYFIN_ORIGIN}/Users/AuthenticateByName`,
				() =>
					new HttpResponse('The password does not meet the server password policy.', {
						status: 400
					})
			)
		);

		const { session } = createSession();
		const error = await captureError(session.login('thomas', 'court'));

		expect(error.kind).toBe('password-policy');
	});

	it('distingue un serveur injoignable', async () => {
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Users/AuthenticateByName`, () => HttpResponse.error())
		);

		const { session } = createSession();
		const error = await captureError(session.login('thomas', PASSWORD));

		expect(error.kind).toBe('unreachable');
		expect(session.status).toBe('signedOut');
	});
});

describe('session — restauration', () => {
	it('restaure une session existante via /Users/Me', async () => {
		let authorization = '';
		let url = '';

		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Users/Me`, ({ request }) => {
				authorization = request.headers.get('authorization') ?? '';
				url = request.url;
				return HttpResponse.json(userResponse);
			})
		);

		const { session } = createSession(seededStorage({ AccessToken: TOKEN, UserId: DEMO_USER_ID }));
		const user = await session.restore();

		expect(user).toEqual({ id: DEMO_USER_ID, name: 'thomas', isAdmin: false });
		expect(session.status).toBe('signedIn');
		expect(session.connection.state.status).toBe('connected');
		expect(authorization).toContain(`Token="${TOKEN}"`);
		expect(url).not.toContain(TOKEN);
	});

	it('efface la session quand le jeton est expiré (401)', async () => {
		let calls = 0;

		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Users/Me`, () => {
				calls += 1;
				return new HttpResponse(null, { status: 401 });
			})
		);

		const { session, storage } = createSession(
			seededStorage({ AccessToken: TOKEN, UserId: DEMO_USER_ID })
		);
		const user = await session.restore();

		expect(user).toBeNull();
		expect(session.status).toBe('signedOut');
		expect(session.connection.state.status).toBe('disconnected');
		expect(calls).toBe(1);
		expect(readCredentials(storage).Servers[0].AccessToken).toBeNull();
		expect(readCredentials(storage).Servers[0].UserId).toBeNull();
	});

	it('ne sollicite pas le réseau sans jeton', async () => {
		const { session } = createSession();

		const user = await session.restore();

		expect(user).toBeNull();
		expect(session.status).toBe('signedOut');
		expect(session.connection.state.status).toBe('disconnected');
	});

	it('signale une erreur transitoire sans effacer le jeton', async () => {
		server.use(http.get(`${JELLYFIN_ORIGIN}/Users/Me`, () => HttpResponse.error()));

		const { session, storage } = createSession(seededStorage({ AccessToken: TOKEN }));
		await session.restore();

		expect(session.status).toBe('error');
		expect(session.error?.kind).toBe('unreachable');
		// La garde distingue « serveur injoignable » (reprise) de « non connecté ».
		expect(session.connection.state.status).toBe('error');
		expect(readCredentials(storage).Servers[0].AccessToken).toBe(TOKEN);
	});

	it('garde l’écran d’indisponibilité pendant une reprise, puis reconnecte', async () => {
		let failing = true;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Users/Me`, () =>
				failing ? HttpResponse.error() : HttpResponse.json(userResponse)
			)
		);

		const { session } = createSession(seededStorage({ AccessToken: TOKEN }));
		await session.restore();
		expect(session.connection.state.status).toBe('error');

		const pending = session.restore();
		// Pas de retour à `unknown` : l'écran et son backoff restent en place.
		expect(session.connection.state.status).toBe('error');

		failing = false;
		await pending;
		expect(session.connection.state.status).toBe('connected');
	});

	it('n’enchaîne pas de boucle après un 401 en cours de session', async () => {
		let meCalls = 0;

		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Users/AuthenticateByName`, () =>
				HttpResponse.json(authResult())
			),
			http.get(`${JELLYFIN_ORIGIN}/Users/Me`, () => {
				meCalls += 1;
				return new HttpResponse(null, { status: 401 });
			})
		);

		const { session, storage } = createSession();

		await session.login('thomas', PASSWORD);
		expect(session.status).toBe('signedIn');

		await session.refreshUser();

		expect(meCalls).toBe(1);
		expect(session.status).toBe('signedOut');
		expect(session.connection.state.status).toBe('disconnected');
		expect(readCredentials(storage).Servers[0].AccessToken).toBeNull();

		// Une nouvelle restauration ne relance rien : le jeton a été effacé.
		await session.restore();
		await session.restore();
		expect(meCalls).toBe(1);
	});
});

describe('session — déconnexion', () => {
	it('ferme la session côté serveur (204) puis efface les jetons en conservant le serveur', async () => {
		let logoutCalls = 0;
		const seen = { token: null as string | null };

		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Users/AuthenticateByName`, () =>
				HttpResponse.json(authResult())
			),
			http.post(`${JELLYFIN_ORIGIN}/Sessions/Logout`, ({ request }) => {
				logoutCalls += 1;
				seen.token = request.headers.get('x-emby-token');
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { session, storage, traces } = createSession();
		await session.login('thomas', PASSWORD);
		await session.logout();

		// Le serveur reçoit la demande avec le jeton, avant qu'il soit effacé.
		expect(logoutCalls).toBe(1);
		expect(seen.token).toBe(TOKEN);
		expect(traces.map((entry) => `${entry.method} ${entry.path}`)).toEqual([
			'POST /Users/AuthenticateByName',
			'POST /Sessions/Logout'
		]);
		expect(traces[1].status).toBe(204);
		expect(session.status).toBe('signedOut');
		expect(session.user).toBeNull();
		expect(session.connection.state.status).toBe('disconnected');

		const raw = storage.getItem(CREDENTIALS_STORAGE_KEY) ?? '';
		const stored = JSON.parse(raw) as { Servers: Array<Record<string, unknown>> };
		const entry = stored.Servers[0];

		// Comme la référence : champs à null, entrée serveur conservée.
		expect(entry).toHaveProperty('AccessToken', null);
		expect(entry).toHaveProperty('UserId', null);
		expect(entry).toHaveProperty('ExchangeToken', null);
		expect(entry.Name).toBe('guinness');
		expect(entry.ManualAddress).toBe(JELLYFIN_ORIGIN);
		expect(JSON.stringify(stored)).not.toContain(TOKEN);
		expect(JSON.stringify(stored)).not.toContain(PASSWORD);
	});

	it('aboutit localement quand la déconnexion distante répond 5xx', async () => {
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Users/AuthenticateByName`, () =>
				HttpResponse.json(authResult())
			),
			http.post(
				`${JELLYFIN_ORIGIN}/Sessions/Logout`,
				() => new HttpResponse('boom', { status: 500 })
			)
		);

		const { session, storage } = createSession();
		await session.login('thomas', PASSWORD);
		await session.logout();

		expect(session.status).toBe('signedOut');
		expect(readCredentials(storage).Servers[0].AccessToken).toBeNull();
		expect(readCredentials(storage).Servers[0].Name).toBe('guinness');
	});

	it('aboutit localement quand le réseau tombe pendant la déconnexion', async () => {
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Users/AuthenticateByName`, () =>
				HttpResponse.json(authResult())
			),
			http.post(`${JELLYFIN_ORIGIN}/Sessions/Logout`, () => HttpResponse.error())
		);

		const { session, storage } = createSession();
		await session.login('thomas', PASSWORD);
		await session.logout();

		expect(session.status).toBe('signedOut');
		expect(readCredentials(storage).Servers[0].AccessToken).toBeNull();
	});
});

describe('session — deviceId', () => {
	it('persiste le deviceId et le réutilise après redémarrage (nouvelle instance)', async () => {
		const storage = memoryStorage();
		const first = createSessionStore({ storage, now: () => 1_780_000_000_000 });
		const id = first.deviceId;

		expect(storage.getItem(DEVICE_ID_STORAGE_KEY)).toBe(id);

		const second = createSessionStore({ storage, now: () => 1_780_000_000_500 });

		expect(second.deviceId).toBe(id);
		expect(storage.getItem(DEVICE_ID_STORAGE_KEY)).toBe(id);
	});

	it('ne change de deviceId que sur reset explicite, et invalide la session', async () => {
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Users/AuthenticateByName`, () =>
				HttpResponse.json(authResult())
			)
		);

		const { session, storage } = createSession();
		await session.login('thomas', PASSWORD);

		const before = session.deviceId;
		const after = session.resetDeviceId();

		expect(after).not.toBe(before);
		expect(session.deviceId).toBe(after);
		expect(storage.getItem(DEVICE_ID_STORAGE_KEY)).toBe(after);
		expect(session.status).toBe('signedOut');
		expect(readCredentials(storage).Servers[0].AccessToken).toBeNull();
	});
});

describe('session — garde du shell', () => {
	it('branche ConnectionRequired sur l’état réel de la session', async () => {
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Users/AuthenticateByName`, () =>
				HttpResponse.json(authResult())
			)
		);

		const { session } = createSession();
		const view = render(GuardHarness, {
			props: { access: 'user', store: session.connection }
		});

		expect(view.queryByTestId('guarded-content')).not.toBeInTheDocument();
		expect(view.getByRole('status')).toHaveAccessibleName(/session/i);

		await session.login('thomas', PASSWORD);
		await tick();
		await tick();

		expect(view.getByTestId('guarded-content')).toBeInTheDocument();
	});
});

describe('session — store par défaut', () => {
	it('partage la même session que le futur écran de login (#52)', () => {
		const custom = createSessionStore({ storage: memoryStorage() });

		setSessionStore(custom);
		try {
			expect(getSessionStore()).toBe(custom);
		} finally {
			setSessionStore(null);
		}
	});
});

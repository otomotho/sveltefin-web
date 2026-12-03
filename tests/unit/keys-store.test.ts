import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import {
	createJellyfinApiClient,
	type AuthenticationInfo,
	type AuthenticationInfoQueryResult
} from '../../src/lib/api/index.js';
import { createKeysStore } from '../../src/lib/dashboard/keys/store.svelte.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

function createClient() {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'keys-store-token',
		deviceInfo: { id: 'keys-store-device', name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

function key(overrides: Partial<AuthenticationInfo> = {}): AuthenticationInfo {
	return {
		Id: 0,
		AccessToken: 'token-a',
		AppName: 'Salon',
		DateCreated: '2026-12-03T10:00:00.0000000Z',
		...overrides
	};
}

interface ServerState {
	keys: AuthenticationInfo[];
	getCalls: number;
	createCalls: { app: string }[];
	revokeCalls: string[];
	createStatus?: number;
	revokeStatus?: number;
	getStatus?: number;
	/** Ne pas ajouter la clé côté serveur, pour simuler une liste inchangée. */
	createAddsNothing?: boolean;
}

function install(initial: AuthenticationInfo[]): ServerState {
	const state: ServerState = {
		keys: [...initial],
		getCalls: 0,
		createCalls: [],
		revokeCalls: []
	};

	server.use(
		http.get(`${JELLYFIN_ORIGIN}/Auth/Keys`, () => {
			state.getCalls += 1;
			if (state.getStatus) return new HttpResponse(null, { status: state.getStatus });
			const result: AuthenticationInfoQueryResult = {
				Items: state.keys.map((entry) => ({ ...entry })),
				TotalRecordCount: state.keys.length,
				StartIndex: 0
			};
			return HttpResponse.json(result);
		}),
		http.post(`${JELLYFIN_ORIGIN}/Auth/Keys`, ({ request }) => {
			const app = new URL(request.url).searchParams.get('app') ?? '';
			state.createCalls.push({ app });
			if (state.createStatus) return new HttpResponse(null, { status: state.createStatus });
			if (!state.createAddsNothing) {
				state.keys = [
					...state.keys,
					key({
						AccessToken: `token-created-${state.createCalls.length}`,
						AppName: app,
						DateCreated: `2026-12-03T1${state.createCalls.length}:00:00.0000000Z`
					})
				];
			}
			return new HttpResponse(null, { status: 204 });
		}),
		http.delete(`${JELLYFIN_ORIGIN}/Auth/Keys/:key`, ({ params }) => {
			const token = String(params.key);
			state.revokeCalls.push(token);
			if (state.revokeStatus) return new HttpResponse(null, { status: state.revokeStatus });
			state.keys = state.keys.filter((entry) => entry.AccessToken !== token);
			return new HttpResponse(null, { status: 204 });
		})
	);

	return state;
}

async function flush(): Promise<void> {
	await new Promise((resolve) => setTimeout(resolve, 10));
}

describe('store des clés API', () => {
	it('charge la liste et distingue vide de prête', async () => {
		install([]);
		const store = createKeysStore({ client: createClient() });

		await store.load();
		expect(store.status).toBe('empty');
		expect(store.keys).toEqual([]);

		const second = install([key()]);
		await store.load();
		expect(second.getCalls).toBe(1);
		expect(store.status).toBe('ready');
		expect(store.keys).toHaveLength(1);
	});

	it('passe en erreur si la liste échoue, et expose l’erreur', async () => {
		const state = install([]);
		state.getStatus = 500;
		const store = createKeysStore({ client: createClient() });

		await store.load();

		expect(store.status).toBe('error');
		expect(store.error).toBeTruthy();
	});

	it('crée une clé et la révèle une seule fois, sans la republier au rechargement', async () => {
		const state = install([key()]);
		const store = createKeysStore({ client: createClient() });

		await store.load();
		const result = await store.create('  Tablette  ');

		expect(result).toEqual({ ok: true });
		expect(state.createCalls).toEqual([{ app: 'Tablette' }]);
		expect(store.revealed).toEqual({
			secret: 'token-created-1',
			appName: 'Tablette'
		});
		expect(store.keys.map((entry) => entry.AppName)).toEqual(['Salon', 'Tablette']);

		store.clearRevealed();
		await store.load();

		expect(store.revealed).toBeNull();
		expect(state.createCalls).toHaveLength(1);
	});

	it('gère un nom dupliqué comme la référence : la nouvelle clé est révélée', async () => {
		install([key()]);
		const store = createKeysStore({ client: createClient() });

		await store.load();
		const result = await store.create('Salon');

		expect(result).toEqual({ ok: true });
		expect(store.revealed?.secret).toBe('token-created-1');
		expect(store.keys.filter((entry) => entry.AppName === 'Salon')).toHaveLength(2);
	});

	it('refuse un nom vide sans appeler le serveur', async () => {
		const state = install([]);
		const store = createKeysStore({ client: createClient() });

		await store.load();
		const result = await store.create('   ');

		expect(result).toEqual({ ok: false, reason: 'invalid-name' });
		expect(state.createCalls).toEqual([]);
		expect(store.revealed).toBeNull();
	});

	it('signale une création sans clé identifiable dans la liste', async () => {
		const state = install([key()]);
		state.createAddsNothing = true;
		const store = createKeysStore({ client: createClient() });

		await store.load();
		const result = await store.create('Salon');

		expect(result).toEqual({ ok: false, reason: 'missing' });
		expect(store.revealed).toBeNull();
		expect(state.createCalls).toHaveLength(1);
	});

	it('signale un échec de création et garde la liste', async () => {
		const state = install([key()]);
		state.createStatus = 500;
		const store = createKeysStore({ client: createClient() });

		await store.load();
		const result = await store.create('Salon');

		expect(result).toEqual({ ok: false, reason: 'create' });
		expect(store.actionError).toBeTruthy();
		expect(store.keys.map((entry) => entry.AppName)).toEqual(['Salon']);
	});

	it('révoque côté serveur puis recharge la liste', async () => {
		const state = install([key(), key({ AccessToken: 'token-b', AppName: 'Tablette' })]);
		const store = createKeysStore({ client: createClient() });

		await store.load();
		const result = await store.revoke(store.keys[0] as AuthenticationInfo);

		expect(result).toEqual({ ok: true });
		expect(state.revokeCalls).toEqual(['token-a']);
		expect(store.keys.map((entry) => entry.AppName)).toEqual(['Tablette']);
		expect(state.getCalls).toBe(2);
	});

	it('signale un échec de révocation et conserve la clé', async () => {
		const state = install([key()]);
		state.revokeStatus = 403;
		const store = createKeysStore({ client: createClient() });

		await store.load();
		const result = await store.revoke(store.keys[0] as AuthenticationInfo);

		expect(result).toEqual({ ok: false, reason: 'revoke' });
		expect(store.actionError).toBeTruthy();
		expect(store.keys).toHaveLength(1);
	});

	it('ne peut rien révoquer sans jeton et n’appelle pas le serveur', async () => {
		const state = install([key({ AccessToken: undefined })]);
		const store = createKeysStore({ client: createClient() });

		await store.load();
		const result = await store.revoke(store.keys[0] as AuthenticationInfo);

		expect(result).toEqual({ ok: false, reason: 'revoke' });
		expect(state.revokeCalls).toEqual([]);
	});

	it('vide la clé révélée quand elle est révoquée', async () => {
		install([]);
		const store = createKeysStore({ client: createClient() });

		await store.load();
		await store.create('Salon');
		const created = store.keys.find((entry) => entry.AccessToken === 'token-created-1');
		await store.revoke(created as AuthenticationInfo);

		expect(store.revealed).toBeNull();
	});

	it('ignore la réponse d’une requête annulée à la destruction', async () => {
		install([key()]);
		const store = createKeysStore({ client: createClient() });

		const pending = store.load();
		store.destroy();
		await pending;
		await flush();

		expect(store.status).toBe('loading');
		expect(store.keys).toEqual([]);
	});
});

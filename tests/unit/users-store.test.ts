import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import { createJellyfinApiClient, type UserDto, type UserPolicy } from '#lib/api/index.js';
import { createUsersStore } from '#lib/dashboard/users/index.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

function makeClient() {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'users-store-token',
		clientInfo: { name: 'sveltefin-web', version: '0.0.0-test' },
		deviceInfo: { id: 'users-store-device', name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

function policy(overrides: Partial<UserPolicy> = {}): UserPolicy {
	return {
		IsAdministrator: false,
		AuthenticationProviderId: 'Default',
		PasswordResetProviderId: 'Default',
		...overrides
	};
}

const ADMIN: UserDto = {
	Id: 'admin-1',
	Name: 'Camille',
	Policy: policy({ IsAdministrator: true })
};
const VIEWER: UserDto = {
	Id: 'viewer-1',
	Name: 'Léa',
	Policy: policy()
};

describe('store de la liste des utilisateurs', () => {
	it('charge les comptes et passe en erreur si le serveur refuse', async () => {
		const users: UserDto[] = [ADMIN, VIEWER];
		server.use(http.get(`${JELLYFIN_ORIGIN}/Users`, () => HttpResponse.json(users)));

		const store = createUsersStore({ client: makeClient() });
		expect(store.status).toBe('idle');

		await store.load();
		expect(store.status).toBe('ready');
		expect(store.users.map((user) => user.Name)).toEqual(['Camille', 'Léa']);

		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Users`, () => new HttpResponse(null, { status: 500 }))
		);
		const failing = createUsersStore({ client: makeClient() });
		await failing.load();
		expect(failing.status).toBe('error');
		expect(failing.error).not.toBeNull();
	});

	it('refuse de supprimer le dernier administrateur sans appel réseau', async () => {
		server.use(http.get(`${JELLYFIN_ORIGIN}/Users`, () => HttpResponse.json([ADMIN, VIEWER])));

		const store = createUsersStore({ client: makeClient() });
		await store.load();

		const result = await store.remove(ADMIN.Id!);
		expect(result).toEqual({ ok: false, reason: 'last-administrator' });
	});

	it('supprime un utilisateur standard puis recharge la liste', async () => {
		let users: UserDto[] = [ADMIN, VIEWER];
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Users`, () => HttpResponse.json(users)),
			http.delete(`${JELLYFIN_ORIGIN}/Users/:userId`, () => {
				users = [ADMIN];
				return new HttpResponse(null, { status: 204 });
			})
		);

		const store = createUsersStore({ client: makeClient() });
		await store.load();
		const result = await store.remove(VIEWER.Id!);

		expect(result).toEqual({ ok: true });
		expect(store.users.map((user) => user.Name)).toEqual(['Camille']);
	});

	it('crée un compte puis applique la politique d’accès choisie', async () => {
		const policies: UserPolicy[] = [];
		let createdBody: unknown = null;

		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Users/New`, async ({ request }) => {
				createdBody = await request.json();
				return HttpResponse.json({
					Id: 'new-1',
					Name: 'Nouveau',
					Policy: policy()
				} satisfies UserDto);
			}),
			http.post(`${JELLYFIN_ORIGIN}/Users/:userId/Policy`, async ({ request }) => {
				policies.push((await request.json()) as UserPolicy);
				return new HttpResponse(null, { status: 204 });
			}),
			http.get(`${JELLYFIN_ORIGIN}/Users`, () =>
				HttpResponse.json([
					ADMIN,
					VIEWER,
					{ Id: 'new-1', Name: 'Nouveau', Policy: policy() }
				])
			)
		);

		const store = createUsersStore({ client: makeClient() });
		const result = await store.create(
			{ name: '  Nouveau  ', password: 'secret' },
			{
				enableAllFolders: false,
				enabledFolders: ['films'],
				enableAllChannels: true,
				enabledChannels: []
			}
		);

		expect(result.ok).toBe(true);
		expect(createdBody).toEqual({ Name: 'Nouveau', Password: 'secret' });
		expect(policies).toHaveLength(1);
		expect(policies[0]).toMatchObject({
			EnableAllFolders: false,
			EnabledFolders: ['films'],
			EnableAllChannels: true,
			EnabledChannels: []
		});
		expect(store.users.map((user) => user.Name)).toContain('Nouveau');
	});

	it('refuse un nom vide sans appel réseau', async () => {
		const store = createUsersStore({ client: makeClient() });

		const result = await store.create(
			{ name: '   ', password: '' },
			{
				enableAllFolders: true,
				enabledFolders: [],
				enableAllChannels: true,
				enabledChannels: []
			}
		);

		expect(result).toEqual({ ok: false, reason: 'name-required' });
	});
});

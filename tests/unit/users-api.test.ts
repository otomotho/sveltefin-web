import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import {
	createJellyfinApiClient,
	type ApiTraceEntry,
	type UserDto
} from '../../src/lib/api/index.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const USER_ID = 'b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5';

function user(overrides: Partial<UserDto> = {}): UserDto {
	return {
		Name: 'Camille',
		Id: USER_ID,
		ServerId: 'server-1',
		PrimaryImageTag: 'tag-user',
		LastActivityDate: '2026-12-02T07:12:55.0000000Z',
		Policy: {
			IsAdministrator: false,
			IsHidden: false,
			IsDisabled: false,
			AuthenticationProviderId: 'Default',
			PasswordResetProviderId: 'Default'
		},
		...overrides
	};
}

interface Harness {
	readonly client: ReturnType<typeof createJellyfinApiClient>;
	readonly traces: ApiTraceEntry[];
}

function createHarness(): Harness {
	const traces: ApiTraceEntry[] = [];
	const client = createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'users-token',
		deviceInfo: { id: 'f1e2d3c4b5a69788796a5b4c3d2e1f00', name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 },
		trace: (entry) => traces.push(entry)
	});

	return { client, traces };
}

describe('client API — utilisateurs', () => {
	it('getUsers liste les comptes sans paramètre', async () => {
		let requestedUrl = '';
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Users`, ({ request }) => {
				requestedUrl = request.url;
				return HttpResponse.json([user()] satisfies UserDto[]);
			})
		);

		const { client, traces } = createHarness();
		const users = await client.getUsers();

		expect(users.map((entry) => entry.Name)).toEqual(['Camille']);
		expect(new URL(requestedUrl).pathname).toBe('/Users');
		expect(new URL(requestedUrl).search).toBe('');
		expect(traces.at(-1)).toMatchObject({ method: 'GET', path: '/Users', status: 200 });
	});

	it('getUser appelle /Users/{id}', async () => {
		let requestedUrl = '';
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Users/:userId`, ({ request }) => {
				requestedUrl = request.url;
				return HttpResponse.json(user());
			})
		);

		const { client, traces } = createHarness();
		const result = await client.getUser(USER_ID);

		expect(result.Id).toBe(USER_ID);
		expect(new URL(requestedUrl).pathname).toBe(`/Users/${USER_ID}`);
		expect(traces.at(-1)?.path).toBe(`/Users/${USER_ID}`);
	});

	it('createUser envoie POST /Users/New avec le corps de la référence', async () => {
		let method = '';
		let body: unknown = null;
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Users/New`, async ({ request }) => {
				method = request.method;
				body = await request.json();
				return HttpResponse.json(user());
			})
		);

		const { client, traces } = createHarness();
		const created = await client.createUser({ name: 'Camille', password: 'secret' });

		expect(created.Id).toBe(USER_ID);
		expect(method).toBe('POST');
		expect(body).toEqual({ Name: 'Camille', Password: 'secret' });
		expect(traces.at(-1)).toMatchObject({ method: 'POST', path: '/Users/New', status: 200 });
	});

	it('deleteUser envoie DELETE /Users/{id}', async () => {
		let method = '';
		server.use(
			http.delete(`${JELLYFIN_ORIGIN}/Users/:userId`, ({ request }) => {
				method = request.method;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client, traces } = createHarness();
		await client.deleteUser(USER_ID);

		expect(method).toBe('DELETE');
		expect(traces.at(-1)).toMatchObject({
			method: 'DELETE',
			path: `/Users/${USER_ID}`,
			status: 204
		});
	});

	it('updateUser envoie POST /Users?userId=… avec le UserDto complet', async () => {
		let body: unknown = null;
		let requestedUrl = '';
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Users`, async ({ request }) => {
				requestedUrl = request.url;
				body = await request.json();
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client, traces } = createHarness();
		const dto = user({ Name: 'Camille renommée' });
		await client.updateUser(USER_ID, dto);

		expect(body).toMatchObject({ Id: USER_ID, Name: 'Camille renommée' });
		expect(new URL(requestedUrl).searchParams.get('userId')).toBe(USER_ID);
		expect(traces.at(-1)).toMatchObject({
			method: 'POST',
			path: '/Users',
			query: { userId: USER_ID },
			status: 204
		});
	});

	it('updateUserPolicy envoie POST /Users/{id}/Policy', async () => {
		let body: unknown = null;
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Users/:userId/Policy`, async ({ request }) => {
				body = await request.json();
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client, traces } = createHarness();
		const policy = { ...user().Policy!, IsAdministrator: true };
		await client.updateUserPolicy(USER_ID, policy);

		expect(body).toMatchObject({ IsAdministrator: true });
		expect(traces.at(-1)).toMatchObject({
			method: 'POST',
			path: `/Users/${USER_ID}/Policy`,
			status: 204
		});
	});

	it('updateUserPassword envoie /Users/{id}/Password avec le corps attendu', async () => {
		let body: unknown = null;
		let requestedUrl = '';
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Users/${USER_ID}/Password`, async ({ request }) => {
				requestedUrl = request.url;
				body = await request.json();
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client, traces } = createHarness();
		await client.updateUserPassword(USER_ID, { CurrentPw: 'ancien', NewPw: 'nouveau' });

		expect(body).toEqual({ CurrentPw: 'ancien', NewPw: 'nouveau' });
		expect(new URL(requestedUrl).pathname).toBe(`/Users/${USER_ID}/Password`);
		expect(traces.at(-1)).toMatchObject({
			method: 'POST',
			path: `/Users/${USER_ID}/Password`,
			status: 204
		});
	});

	it('getMediaFolders transmet isHidden=false', async () => {
		let requestedUrl = '';
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Library/MediaFolders`, ({ request }) => {
				requestedUrl = request.url;
				return HttpResponse.json({ Items: [], TotalRecordCount: 0 });
			})
		);

		const { client } = createHarness();
		await client.getMediaFolders({ isHidden: false });

		const url = new URL(requestedUrl);
		expect(url.pathname).toBe('/Library/MediaFolders');
		expect(url.searchParams.get('isHidden')).toBe('false');
	});

	it('getChannels appelle /Channels', async () => {
		let requestedUrl = '';
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Channels`, ({ request }) => {
				requestedUrl = request.url;
				return HttpResponse.json({ Items: [], TotalRecordCount: 0 });
			})
		);

		const { client } = createHarness();
		await client.getChannels();

		expect(new URL(requestedUrl).pathname).toBe('/Channels');
	});

	it('getDevices appelle /Devices', async () => {
		let requestedUrl = '';
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Devices`, ({ request }) => {
				requestedUrl = request.url;
				return HttpResponse.json({ Items: [], TotalRecordCount: 0 });
			})
		);

		const { client } = createHarness();
		await client.getDevices();

		expect(new URL(requestedUrl).pathname).toBe('/Devices');
	});

	it('getAuthProviders et getPasswordResetProviders appellent /Auth/*', async () => {
		const paths: string[] = [];
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Auth/Providers`, ({ request }) => {
				paths.push(new URL(request.url).pathname);
				return HttpResponse.json([{ Id: 'Default', Name: 'Default' }]);
			}),
			http.get(`${JELLYFIN_ORIGIN}/Auth/PasswordResetProviders`, ({ request }) => {
				paths.push(new URL(request.url).pathname);
				return HttpResponse.json([{ Id: 'Default', Name: 'Default' }]);
			})
		);

		const { client } = createHarness();
		const providers = await client.getAuthProviders();
		const resets = await client.getPasswordResetProviders();

		expect(providers[0]?.Id).toBe('Default');
		expect(resets[0]?.Id).toBe('Default');
		expect(paths).toEqual(['/Auth/Providers', '/Auth/PasswordResetProviders']);
	});

	it('getUserImageUrl construit l’URL de l’image primaire avec le tag et la largeur', () => {
		const { client } = createHarness();
		const url = client.getUserImageUrl(user(), { width: 300 });

		expect(url).toBeDefined();
		const parsed = new URL(url!);
		expect(parsed.pathname).toBe(`/Users/${USER_ID}/Images/Primary`);
		expect(parsed.searchParams.get('tag')).toBe('tag-user');
		expect(parsed.searchParams.get('width')).toBe('300');
	});

	it('getUserImageUrl renvoie undefined sans identifiant', () => {
		const { client } = createHarness();
		expect(client.getUserImageUrl({ Name: 'Sans id' })).toBeUndefined();
	});

	it('forgotPassword envoie POST /Users/ForgotPassword avec le nom saisi', async () => {
		let body: unknown = null;
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Users/ForgotPassword`, async ({ request }) => {
				body = await request.json();
				return HttpResponse.json({ Action: 'PinCode', PinFile: 'pin.txt' });
			})
		);

		const { client, traces } = createHarness();
		const result = await client.forgotPassword('Camille');

		expect(body).toEqual({ EnteredUsername: 'Camille' });
		expect(result.Action).toBe('PinCode');
		expect(result.PinFile).toBe('pin.txt');
		expect(traces.at(-1)).toMatchObject({
			method: 'POST',
			path: '/Users/ForgotPassword',
			status: 200
		});
	});

	it('forgotPasswordPin envoie POST /Users/ForgotPassword/Pin avec le code', async () => {
		let body: unknown = null;
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Users/ForgotPassword/Pin`, async ({ request }) => {
				body = await request.json();
				return HttpResponse.json({ Success: true, UsersReset: ['Camille'] });
			})
		);

		const { client, traces } = createHarness();
		const result = await client.forgotPasswordPin('1234');

		expect(body).toEqual({ Pin: '1234' });
		expect(result.Success).toBe(true);
		expect(result.UsersReset).toEqual(['Camille']);
		expect(traces.at(-1)).toMatchObject({
			method: 'POST',
			path: '/Users/ForgotPassword/Pin',
			status: 200
		});
	});
});

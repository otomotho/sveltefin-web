import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import { createJellyfinApiClient, type ApiTraceEntry } from '../../src/lib/api/index.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const USER_ID = 'profile-user-1';

interface Harness {
	readonly client: ReturnType<typeof createJellyfinApiClient>;
	readonly traces: ApiTraceEntry[];
}

function createHarness(): Harness {
	const traces: ApiTraceEntry[] = [];
	const client = createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'profile-token',
		deviceInfo: { id: 'profile-device', name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 },
		trace: (entry) => traces.push(entry)
	});

	return { client, traces };
}

describe('client API — avatar du profil', () => {
	it('uploadUserImage envoie le fichier sur POST /UserImage?userId=…', async () => {
		let method = '';
		let requestedUrl = '';
		let contentType = '';
		let received: ArrayBuffer | null = null;

		server.use(
			http.post(`${JELLYFIN_ORIGIN}/UserImage`, async ({ request }) => {
				method = request.method;
				requestedUrl = request.url;
				contentType = request.headers.get('content-type') ?? '';
				received = await request.arrayBuffer();
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client, traces } = createHarness();
		const file = new File(['avatar-bytes'], 'avatar.png', { type: 'image/png' });
		await client.uploadUserImage(USER_ID, file);

		expect(method).toBe('POST');
		expect(new URL(requestedUrl).pathname).toBe('/UserImage');
		expect(new URL(requestedUrl).searchParams.get('userId')).toBe(USER_ID);
		expect(contentType).toStartWith('image/');
		expect(new TextDecoder().decode(received ?? new ArrayBuffer(0))).toBe('avatar-bytes');
		expect(traces.at(-1)).toMatchObject({
			method: 'POST',
			path: '/UserImage',
			query: { userId: USER_ID },
			status: 204
		});
	});

	it('deleteUserImage envoie DELETE /UserImage?userId=…', async () => {
		let method = '';
		let requestedUrl = '';

		server.use(
			http.delete(`${JELLYFIN_ORIGIN}/UserImage`, ({ request }) => {
				method = request.method;
				requestedUrl = request.url;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client, traces } = createHarness();
		await client.deleteUserImage(USER_ID);

		expect(method).toBe('DELETE');
		expect(new URL(requestedUrl).pathname).toBe('/UserImage');
		expect(new URL(requestedUrl).searchParams.get('userId')).toBe(USER_ID);
		expect(traces.at(-1)).toMatchObject({
			method: 'DELETE',
			path: '/UserImage',
			query: { userId: USER_ID },
			status: 204
		});
	});
});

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
const PLAYLIST_ID = '9a8b7c6d5e4f30291827364554637281';
const ENTRY_ID = 'entry-zulu';

function client(trace?: ApiTraceEntry[]) {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'playlists-token',
		deviceInfo: { id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', name: 'Bun test' },
		retry: { maxRetries: 0, delayMs: 0 },
		trace: trace ? (entry) => trace.push(entry) : undefined
	});
}

async function captureError(promise: Promise<unknown>): Promise<ApiRequestError> {
	try {
		await promise;
	} catch (caught) {
		return caught as ApiRequestError;
	}

	throw new Error('La requête devait échouer mais elle a réussi.');
}

describe('couche API — édition de playlists', () => {
	it('createPlaylist envoie le DTO (nom, items, utilisateur, public) sur POST /Playlists', async () => {
		let body: unknown;
		const trace: ApiTraceEntry[] = [];
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Playlists`, async ({ request }) => {
				body = await request.json();
				return HttpResponse.json({ Id: PLAYLIST_ID }, { status: 200 });
			})
		);

		const result = await client(trace).createPlaylist({
			name: 'Soirée film',
			itemIds: ['v-zulu', 'a-alpha'],
			userId: USER_ID,
			isPublic: true
		});

		expect(result.Id).toBe(PLAYLIST_ID);
		expect(body).toEqual({
			Name: 'Soirée film',
			Ids: ['v-zulu', 'a-alpha'],
			UserId: USER_ID,
			IsPublic: true
		});
		expect(trace.at(-1)).toMatchObject({ method: 'POST', path: '/Playlists', status: 200 });
	});

	it('createPlaylist sans items n’envoie pas de tableau vide', async () => {
		let body: Record<string, unknown> | undefined;
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Playlists`, async ({ request }) => {
				body = (await request.json()) as Record<string, unknown>;
				return HttpResponse.json({ Id: PLAYLIST_ID });
			})
		);

		await client().createPlaylist({ name: 'Vide', userId: USER_ID });

		expect(body).toEqual({ Name: 'Vide', UserId: USER_ID, IsPublic: false });
	});

	it('addToPlaylist envoie tous les ids en une seule requête', async () => {
		let request: URL | undefined;
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Playlists/${PLAYLIST_ID}/Items`, ({ request: req }) => {
				request = new URL(req.url);
				return new HttpResponse(null, { status: 204 });
			})
		);

		await client().addToPlaylist(PLAYLIST_ID, ['v-zulu', 'a-alpha', 'e-mike'], {
			userId: USER_ID
		});

		expect(request?.searchParams.getAll('ids')).toEqual(['v-zulu', 'a-alpha', 'e-mike']);
		expect(request?.searchParams.get('userId')).toBe(USER_ID);
	});

	it('removeFromPlaylist envoie les PlaylistItemId du serveur comme entryIds', async () => {
		let request: URL | undefined;
		server.use(
			http.delete(`${JELLYFIN_ORIGIN}/Playlists/${PLAYLIST_ID}/Items`, ({ request: req }) => {
				request = new URL(req.url);
				return new HttpResponse(null, { status: 204 });
			})
		);

		await client().removeFromPlaylist(PLAYLIST_ID, [ENTRY_ID]);

		expect(request?.searchParams.getAll('entryIds')).toEqual([ENTRY_ID]);
	});

	it('movePlaylistItem utilise l’id d’entrée et l’index cible dans le chemin', async () => {
		const paths: string[] = [];
		server.use(
			http.post(
				`${JELLYFIN_ORIGIN}/Playlists/${PLAYLIST_ID}/Items/${ENTRY_ID}/Move/:newIndex`,
				({ request }) => {
					paths.push(new URL(request.url).pathname);
					return new HttpResponse(null, { status: 204 });
				}
			)
		);

		const trace: ApiTraceEntry[] = [];
		await client(trace).movePlaylistItem(PLAYLIST_ID, ENTRY_ID, 2);

		expect(paths).toEqual([`/Playlists/${PLAYLIST_ID}/Items/${ENTRY_ID}/Move/2`]);
		expect(trace.at(-1)).toMatchObject({
			method: 'POST',
			path: `/Playlists/${PLAYLIST_ID}/Items/${ENTRY_ID}/Move/2`
		});
	});

	it('updatePlaylist envoie nom, visibilité et partages sur POST /Playlists/{id}', async () => {
		let body: unknown;
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Playlists/${PLAYLIST_ID}`, async ({ request }) => {
				body = await request.json();
				return new HttpResponse(null, { status: 204 });
			})
		);

		await client().updatePlaylist(PLAYLIST_ID, {
			name: 'Jazz du soir',
			isPublic: false,
			users: [{ UserId: USER_ID, CanEdit: true }]
		});

		expect(body).toEqual({
			Name: 'Jazz du soir',
			IsPublic: false,
			Users: [{ UserId: USER_ID, CanEdit: true }]
		});
	});

	it('getPlaylist et getPlaylistUser passent par les chemins du SDK', async () => {
		const paths: string[] = [];
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Playlists/${PLAYLIST_ID}`, ({ request }) => {
				paths.push(new URL(request.url).pathname);
				return HttpResponse.json({ OpenAccess: true, Shares: [], ItemIds: ['a', 'b'] });
			}),
			http.get(`${JELLYFIN_ORIGIN}/Playlists/${PLAYLIST_ID}/Users/${USER_ID}`, ({ request }) => {
				paths.push(new URL(request.url).pathname);
				return HttpResponse.json({ UserId: USER_ID, CanEdit: true });
			})
		);

		const playlist = await client().getPlaylist(PLAYLIST_ID);
		const permissions = await client().getPlaylistUser(PLAYLIST_ID, USER_ID);

		expect(playlist).toMatchObject({ OpenAccess: true, ItemIds: ['a', 'b'] });
		expect(permissions).toEqual({ UserId: USER_ID, CanEdit: true });
		expect(paths).toEqual([
			`/Playlists/${PLAYLIST_ID}`,
			`/Playlists/${PLAYLIST_ID}/Users/${USER_ID}`
		]);
	});

	it('deletePlaylist supprime l’item par DELETE /Items/{id}', async () => {
		const requests: string[] = [];
		server.use(
			http.delete(`${JELLYFIN_ORIGIN}/Items/${PLAYLIST_ID}`, ({ request }) => {
				const url = new URL(request.url);
				requests.push(`${request.method} ${url.pathname}`);
				return new HttpResponse(null, { status: 204 });
			})
		);

		await client().deletePlaylist(PLAYLIST_ID);

		expect(requests).toEqual([`DELETE /Items/${PLAYLIST_ID}`]);
	});

	it('propage une permission refusée comme erreur typée', async () => {
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Playlists/${PLAYLIST_ID}/Items/${ENTRY_ID}/Move/0`, () =>
				HttpResponse.json({ message: 'forbidden' }, { status: 403 })
			)
		);

		const error = await captureError(client().movePlaylistItem(PLAYLIST_ID, ENTRY_ID, 0));

		expect(error.kind).toBe('server');
		expect(error.status).toBe(403);
	});
});

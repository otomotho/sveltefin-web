import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import {
	createJellyfinApiClient,
	type ApiRequestError,
	type ApiTraceEntry,
	type BaseItemDtoQueryResult
} from '../../src/lib/api/index.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const USER_ID = 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f';
const PLAYLIST_ID = '9a8b7c6d5e4f30291827364554637281';

function empty(): BaseItemDtoQueryResult {
	return { Items: [], TotalRecordCount: 0, StartIndex: 0 };
}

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

describe('couche API — playlists (même pipeline run())', () => {
	it('getPlaylists passe par /Items et force Playlist récursif', async () => {
		const requests: URL[] = [];
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items`, ({ request }) => {
				requests.push(new URL(request.url));
				return HttpResponse.json(empty());
			})
		);

		const trace: ApiTraceEntry[] = [];
		await client(trace).getPlaylists({
			userId: USER_ID,
			fields: ['MediaSourceCount', 'PrimaryImageAspectRatio'],
			enableImageTypes: ['Primary', 'Backdrop'],
			sortBy: ['SortName'],
			sortOrder: ['Ascending'],
			limit: 100,
			startIndex: 0
		});

		const request = requests[0]!;
		expect(request.searchParams.getAll('includeItemTypes')).toEqual(['Playlist']);
		expect(request.searchParams.get('recursive')).toBe('true');
		expect(request.searchParams.get('userId')).toBe(USER_ID);
		expect(request.searchParams.getAll('sortBy')).toEqual(['SortName']);
		expect(request.searchParams.get('limit')).toBe('100');
		expect(trace[0]).toMatchObject({ method: 'GET', path: '/Items', status: 200 });
		expect(trace[0]!.query.includeItemTypes).toEqual(['Playlist']);
	});

	it('getPlaylistItems passe par /Playlists/{id}/Items et conserve l’ordre du serveur', async () => {
		const requests: URL[] = [];
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Playlists/${PLAYLIST_ID}/Items`, ({ request }) => {
				requests.push(new URL(request.url));
				return HttpResponse.json({
					Items: [
						{ Id: 'zzz', Name: 'Dernier', Type: 'Movie' },
						{ Id: 'aaa', Name: 'Premier', Type: 'Audio' },
						{ Id: 'mmm', Name: 'Au milieu', Type: 'Episode' }
					],
					TotalRecordCount: 3,
					StartIndex: 0
				});
			})
		);

		const trace: ApiTraceEntry[] = [];
		const result = await client(trace).getPlaylistItems(PLAYLIST_ID, {
			userId: USER_ID,
			fields: ['PrimaryImageAspectRatio', 'MediaSourceCount', 'Chapters', 'Trickplay'],
			enableImageTypes: ['Primary', 'Backdrop', 'Banner', 'Thumb']
		});

		const request = requests[0]!;
		expect(request.searchParams.get('userId')).toBe(USER_ID);
		expect(request.searchParams.getAll('fields')).toEqual([
			'PrimaryImageAspectRatio',
			'MediaSourceCount',
			'Chapters',
			'Trickplay'
		]);
		expect(request.searchParams.getAll('enableImageTypes')).toEqual([
			'Primary',
			'Backdrop',
			'Banner',
			'Thumb'
		]);
		expect(result.Items?.map((item) => item.Id)).toEqual(['zzz', 'aaa', 'mmm']);
		expect(trace.at(-1)?.path).toBe(`/Playlists/${PLAYLIST_ID}/Items`);
	});

	it('propage une playlist supprimée comme erreur typée', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Playlists/${PLAYLIST_ID}/Items`, () =>
				HttpResponse.json({ message: 'missing' }, { status: 404 })
			)
		);

		const error = await captureError(client().getPlaylistItems(PLAYLIST_ID, { userId: USER_ID }));

		expect(error.kind).toBe('notFound');
		expect(error.status).toBe(404);
	});
});

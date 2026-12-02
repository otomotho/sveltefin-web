import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import {
	createJellyfinApiClient,
	type ApiTraceEntry,
	type BaseItemDto,
	type BaseItemDtoQueryResult
} from '../../src/lib/api/index.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const USER_ID = 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f';

function empty(): BaseItemDtoQueryResult {
	return { Items: [], TotalRecordCount: 0, StartIndex: 0 };
}

function client(trace?: ApiTraceEntry[]) {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'music-token',
		deviceInfo: { id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', name: 'Bun test' },
		retry: { maxRetries: 0, delayMs: 0 },
		trace: trace ? (entry) => trace.push(entry) : undefined
	});
}

describe('couche API — endpoints musique (même pipeline run())', () => {
	it('getAlbums passe par /Items et force MusicAlbum récursif', async () => {
		const requests: URL[] = [];
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items`, ({ request }) => {
				requests.push(new URL(request.url));
				return HttpResponse.json(empty());
			})
		);

		const trace: ApiTraceEntry[] = [];
		await client(trace).getAlbums({
			userId: USER_ID,
			sortBy: ['SortName'],
			sortOrder: ['Ascending'],
			limit: 100,
			startIndex: 0
		});

		expect(requests[0]!.searchParams.getAll('includeItemTypes')).toEqual(['MusicAlbum']);
		expect(requests[0]!.searchParams.get('recursive')).toBe('true');
		expect(requests[0]!.searchParams.get('userId')).toBe(USER_ID);
		expect(trace[0]).toMatchObject({ method: 'GET', path: '/Items', status: 200 });
		expect(trace[0]!.query.includeItemTypes).toEqual(['MusicAlbum']);
	});

	it('getSongs passe par /Items et force Audio récursif', async () => {
		const requests: URL[] = [];
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items`, ({ request }) => {
				requests.push(new URL(request.url));
				return HttpResponse.json(empty());
			})
		);

		await client().getSongs({ userId: USER_ID, parentId: 'library-1' });

		expect(requests[0]!.searchParams.getAll('includeItemTypes')).toEqual(['Audio']);
		expect(requests[0]!.searchParams.get('recursive')).toBe('true');
		expect(requests[0]!.searchParams.get('parentId')).toBe('library-1');
	});

	it('getArtists passe par /Persons avec les types de personne de la référence', async () => {
		const requests: URL[] = [];
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Persons`, ({ request }) => {
				requests.push(new URL(request.url));
				return HttpResponse.json(empty());
			})
		);

		const trace: ApiTraceEntry[] = [];
		await client(trace).getArtists({
			userId: USER_ID,
			personTypes: ['AlbumArtist'],
			fields: ['MediaSourceCount', 'PrimaryImageAspectRatio'],
			enableImageTypes: ['Primary', 'Backdrop'],
			limit: 100,
			startIndex: 0
		});

		expect(requests[0]!.searchParams.getAll('personTypes')).toEqual(['AlbumArtist']);
		expect(requests[0]!.searchParams.get('userId')).toBe(USER_ID);
		expect(trace[0]).toMatchObject({ method: 'GET', path: '/Persons', status: 200 });
		expect(trace[0]!.query.personTypes).toEqual(['AlbumArtist']);
	});

	it('getGenres passe par /Genres avec le tri et la pagination de la référence', async () => {
		const requests: URL[] = [];
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Genres`, ({ request }) => {
				requests.push(new URL(request.url));
				return HttpResponse.json(empty());
			})
		);

		await client().getGenres({
			userId: USER_ID,
			includeItemTypes: ['MusicAlbum'],
			sortBy: ['SortName'],
			sortOrder: ['Ascending'],
			enableTotalRecordCount: false,
			limit: 10,
			startIndex: 0
		});

		expect(requests[0]!.searchParams.getAll('includeItemTypes')).toEqual(['MusicAlbum']);
		expect(requests[0]!.searchParams.getAll('sortBy')).toEqual(['SortName']);
		expect(requests[0]!.searchParams.get('enableTotalRecordCount')).toBe('false');
	});

	it('getInstantMix passe par /Items/{id}/InstantMix avec la limite de la référence', async () => {
		const requests: URL[] = [];
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items/album-1/InstantMix`, ({ request }) => {
				requests.push(new URL(request.url));
				return HttpResponse.json(empty());
			})
		);

		const trace: ApiTraceEntry[] = [];
		const result = await client(trace).getInstantMix('album-1', { userId: USER_ID, limit: 200 });

		expect(requests[0]!.searchParams.get('userId')).toBe(USER_ID);
		expect(requests[0]!.searchParams.get('limit')).toBe('200');
		expect(trace[0]).toMatchObject({
			method: 'GET',
			path: '/Items/album-1/InstantMix',
			status: 200
		});
		expect(result.Items).toEqual([]);
	});

	it('propage les erreurs typées comme les autres appels', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Persons`, () =>
				HttpResponse.json({ message: 'boom' }, { status: 500 })
			)
		);

		await expect(client().getArtists({ userId: USER_ID })).rejects.toMatchObject({
			kind: 'server',
			status: 500
		});
	});

	it('getAlbums conserve les autres paramètres fournis par l’appelant', async () => {
		const requests: URL[] = [];
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items`, ({ request }) => {
				requests.push(new URL(request.url));
				return HttpResponse.json({ Items: [] as BaseItemDto[] });
			})
		);

		await client().getAlbums({
			userId: USER_ID,
			parentId: 'library-1',
			fields: ['PrimaryImageAspectRatio'],
			limit: 25
		});

		expect(requests[0]!.searchParams.get('parentId')).toBe('library-1');
		expect(requests[0]!.searchParams.getAll('fields')).toEqual(['PrimaryImageAspectRatio']);
		expect(requests[0]!.searchParams.get('limit')).toBe('25');
	});
});

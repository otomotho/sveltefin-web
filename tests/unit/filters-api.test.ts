import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import {
	createJellyfinApiClient,
	type ApiTraceEntry,
	type QueryFilters,
	type QueryFiltersLegacy
} from '../../src/lib/api/index.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const USER_ID = 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f';

function client(traces: ApiTraceEntry[] = []) {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'filters-token',
		deviceInfo: { id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', name: 'Bun test' },
		retry: { maxRetries: 0, delayMs: 0 },
		trace: (entry) => traces.push(entry)
	});
}

const LEGACY: QueryFiltersLegacy = {
	Genres: ['Action', 'Drame'],
	Tags: ['noir'],
	OfficialRatings: ['PG-13'],
	Years: [1999, 2003]
};

describe('couche API — filtres de bibliothèque', () => {
	it('getQueryFiltersLegacy appelle /Items/Filters avec les paramètres de la référence', async () => {
		let received: URL | null = null;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items/Filters`, ({ request }) => {
				received = new URL(request.url);
				return HttpResponse.json(LEGACY);
			})
		);

		const traces: ApiTraceEntry[] = [];
		const result = await client(traces).getQueryFiltersLegacy({
			userId: USER_ID,
			parentId: 'library-1',
			includeItemTypes: ['Movie']
		});

		expect(result).toEqual(LEGACY);
		expect(received!.searchParams.get('userId')).toBe(USER_ID);
		expect(received!.searchParams.get('parentId')).toBe('library-1');
		expect(received!.searchParams.getAll('includeItemTypes').join(',')).toBe('Movie');
		expect(traces).toHaveLength(1);
		expect(traces[0]).toMatchObject({
			method: 'GET',
			path: '/Items/Filters',
			status: 200,
			query: {
				userId: USER_ID,
				parentId: 'library-1',
				includeItemTypes: ['Movie']
			}
		});
	});

	it('getQueryFilters appelle /Items/Filters2', async () => {
		const response: QueryFilters = {
			Genres: [{ Id: 'genre-1', Name: 'Action' }],
			Tags: ['noir'],
			AudioLanguages: [{ Name: 'eng', Value: 'English' }],
			SubtitleLanguages: [{ Name: 'fra', Value: 'French' }]
		};
		let received: URL | null = null;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items/Filters2`, ({ request }) => {
				received = new URL(request.url);
				return HttpResponse.json(response);
			})
		);

		const traces: ApiTraceEntry[] = [];
		const result = await client(traces).getQueryFilters({
			userId: USER_ID,
			includeItemTypes: ['Movie']
		});

		expect(result).toEqual(response);
		expect(received!.searchParams.get('userId')).toBe(USER_ID);
		expect(received!.searchParams.getAll('includeItemTypes').join(',')).toBe('Movie');
		expect(traces[0]).toMatchObject({
			method: 'GET',
			path: '/Items/Filters2',
			status: 200
		});
	});

	it('propage une erreur de filtre sans perdre la trace', async () => {
		server.use(
			http.get(
				`${JELLYFIN_ORIGIN}/Items/Filters`,
				() => new HttpResponse(null, { status: 503 })
			)
		);

		const traces: ApiTraceEntry[] = [];
		await expect(client(traces).getQueryFiltersLegacy({ userId: USER_ID })).rejects.toMatchObject({
			kind: 'server',
			status: 503
		});
		expect(traces[0]).toMatchObject({
			path: '/Items/Filters',
			status: 503
		});
	});
});

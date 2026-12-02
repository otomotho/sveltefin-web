import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import {
	createJellyfinApiClient,
	type ApiTraceEntry
} from '../../src/lib/api/index.js';
import { artistsResponse, peopleResponse, studiosResponse } from '../fixtures/api';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const USER_ID = 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f';

function createHarness(): {
	client: ReturnType<typeof createJellyfinApiClient>;
	traces: ApiTraceEntry[];
} {
	const traces: ApiTraceEntry[] = [];
	const client = createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'search-token',
		deviceInfo: { id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 },
		trace: (entry) => traces.push(entry)
	});

	return { client, traces };
}

function queryValues(url: string, name: string): string[] {
	return new URL(url).searchParams
		.getAll(name)
		.flatMap((value) => value.split(','))
		.filter((value) => value.length > 0);
}

describe('client API — recherche', () => {
	it('getPersons appelle /Persons avec les paramètres exacts et la trace', async () => {
		let requestedUrl = '';

		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Persons`, ({ request }) => {
				requestedUrl = request.url;
				return HttpResponse.json(peopleResponse);
			})
		);

		const { client, traces } = createHarness();
		const result = await client.getPersons({
			userId: USER_ID,
			searchTerm: 'matrix',
			limit: 100,
			fields: ['PrimaryImageAspectRatio', 'CanDelete', 'MediaSourceCount'],
			enableTotalRecordCount: false,
			imageTypeLimit: 1,
			excludePersonTypes: ['Artist', 'AlbumArtist']
		});

		expect(result.Items?.map((item) => item.Id)).toEqual(
			peopleResponse.Items?.map((item) => item.Id)
		);
		expect(new URL(requestedUrl).pathname).toBe('/Persons');
		expect(new URL(requestedUrl).searchParams.get('userId')).toBe(USER_ID);
		expect(new URL(requestedUrl).searchParams.get('searchTerm')).toBe('matrix');
		expect(new URL(requestedUrl).searchParams.get('limit')).toBe('100');
		expect(new URL(requestedUrl).searchParams.get('enableTotalRecordCount')).toBe('false');
		expect(new URL(requestedUrl).searchParams.get('imageTypeLimit')).toBe('1');
		expect(queryValues(requestedUrl, 'fields')).toEqual([
			'PrimaryImageAspectRatio',
			'CanDelete',
			'MediaSourceCount'
		]);
		expect(queryValues(requestedUrl, 'excludePersonTypes')).toEqual(['Artist', 'AlbumArtist']);

		const trace = traces.at(-1);
		expect(trace?.path).toBe('/Persons');
		expect(trace?.status).toBe(200);
		expect(trace?.query.searchTerm).toBe('matrix');
	});

	it('getPersons transmet personTypes pour la section Artistes', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Persons`, ({ request }) => {
				const types = queryValues(request.url, 'personTypes');
				return HttpResponse.json(types.includes('Artist') ? artistsResponse : peopleResponse);
			})
		);

		const { client } = createHarness();
		const result = await client.getPersons({
			userId: USER_ID,
			searchTerm: 'daft',
			personTypes: ['Artist', 'AlbumArtist']
		});

		expect(result.Items?.[0]?.Name).toBe('Matrix Artist');
	});

	it('getStudios appelle /Studios avec parentId et les options de la référence', async () => {
		let requestedUrl = '';

		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Studios`, ({ request }) => {
				requestedUrl = request.url;
				return HttpResponse.json(studiosResponse);
			})
		);

		const { client, traces } = createHarness();
		const result = await client.getStudios({
			userId: USER_ID,
			searchTerm: 'matrix',
			parentId: 'library-1',
			limit: 100,
			enableTotalRecordCount: false,
			imageTypeLimit: 1
		});

		expect(result.Items?.[0]?.Name).toBe('Matrix Studios');
		expect(new URL(requestedUrl).pathname).toBe('/Studios');
		expect(new URL(requestedUrl).searchParams.get('userId')).toBe(USER_ID);
		expect(new URL(requestedUrl).searchParams.get('searchTerm')).toBe('matrix');
		expect(new URL(requestedUrl).searchParams.get('parentId')).toBe('library-1');

		expect(traces.at(-1)?.path).toBe('/Studios');
	});
});

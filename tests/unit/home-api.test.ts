import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import {
	createJellyfinApiClient,
	type ApiRequestError,
	type ApiTraceEntry
} from '../../src/lib/api/index.js';
import { latestMoviesResponse, nextUpResponse, resumeResponse } from '../fixtures/api';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const USER_ID = 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f';

interface Harness {
	readonly client: ReturnType<typeof createJellyfinApiClient>;
	readonly traces: ApiTraceEntry[];
}

function createHarness(): Harness {
	const traces: ApiTraceEntry[] = [];
	const client = createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'home-token',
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

async function captureError(promise: Promise<unknown>): Promise<ApiRequestError> {
	try {
		await promise;
	} catch (caught) {
		return caught as ApiRequestError;
	}

	throw new Error('La requête devait échouer mais elle a réussi.');
}

describe('client API — sections d’accueil', () => {
	it('getResumeItems appelle /UserItems/Resume avec les paramètres de la référence', async () => {
		let requestedUrl = '';

		server.use(
			http.get(`${JELLYFIN_ORIGIN}/UserItems/Resume`, ({ request }) => {
				requestedUrl = request.url;
				return HttpResponse.json(resumeResponse);
			})
		);

		const { client, traces } = createHarness();
		const result = await client.getResumeItems({
			userId: USER_ID,
			limit: 12,
			fields: ['PrimaryImageAspectRatio'],
			imageTypeLimit: 1,
			enableImageTypes: ['Primary', 'Backdrop', 'Thumb'],
			enableTotalRecordCount: false,
			mediaTypes: ['Video']
		});

		expect(result.Items?.map((item) => item.Id)).toEqual(
			resumeResponse.Items?.map((item) => item.Id)
		);
		expect(new URL(requestedUrl).pathname).toBe('/UserItems/Resume');
		expect(new URL(requestedUrl).searchParams.get('userId')).toBe(USER_ID);
		expect(new URL(requestedUrl).searchParams.get('limit')).toBe('12');
		expect(new URL(requestedUrl).searchParams.get('enableTotalRecordCount')).toBe('false');
		expect(queryValues(requestedUrl, 'fields')).toEqual(['PrimaryImageAspectRatio']);
		expect(queryValues(requestedUrl, 'enableImageTypes')).toEqual(['Primary', 'Backdrop', 'Thumb']);
		expect(queryValues(requestedUrl, 'mediaTypes')).toEqual(['Video']);

		const trace = traces.at(-1);
		expect(trace?.path).toBe('/UserItems/Resume');
		expect(trace?.status).toBe(200);
		expect(trace?.query.limit).toBe('12');
		expect(trace?.query.enableTotalRecordCount).toBe('false');
	});

	it('getNextUp appelle /Shows/NextUp avec NextUpDateCutoff et les options de reprise', async () => {
		let requestedUrl = '';

		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Shows/NextUp`, ({ request }) => {
				requestedUrl = request.url;
				return HttpResponse.json(nextUpResponse);
			})
		);

		const { client, traces } = createHarness();
		const result = await client.getNextUp({
			userId: USER_ID,
			limit: 24,
			fields: ['PrimaryImageAspectRatio', 'DateCreated', 'Path', 'MediaSourceCount'],
			imageTypeLimit: 1,
			enableImageTypes: ['Primary', 'Backdrop', 'Thumb'],
			enableTotalRecordCount: false,
			nextUpDateCutoff: '2025-12-02',
			enableResumable: false,
			enableRewatching: false
		});

		expect(result.Items).toHaveLength(2);
		expect(new URL(requestedUrl).pathname).toBe('/Shows/NextUp');
		expect(new URL(requestedUrl).searchParams.get('nextUpDateCutoff')).toBe('2025-12-02');
		expect(new URL(requestedUrl).searchParams.get('enableResumable')).toBe('false');
		expect(new URL(requestedUrl).searchParams.get('enableRewatching')).toBe('false');
		expect(new URL(requestedUrl).searchParams.get('limit')).toBe('24');

		const trace = traces.at(-1);
		expect(trace?.path).toBe('/Shows/NextUp');
		expect(trace?.query.nextUpDateCutoff).toBe('2025-12-02');
	});

	it('getLatestMedia appelle /Items/Latest et rend le tableau nu', async () => {
		let requestedUrl = '';

		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items/Latest`, ({ request }) => {
				requestedUrl = request.url;
				return HttpResponse.json(latestMoviesResponse);
			})
		);

		const { client, traces } = createHarness();
		const result = await client.getLatestMedia({
			userId: USER_ID,
			parentId: '11111111111111111111111111111111',
			limit: 16,
			fields: ['PrimaryImageAspectRatio', 'Path'],
			imageTypeLimit: 1,
			enableImageTypes: ['Primary', 'Backdrop', 'Thumb']
		});

		expect(Array.isArray(result)).toBe(true);
		expect(result.map((item) => item.Name)).toEqual(['Dune: Part Two', 'The Matrix']);
		expect(new URL(requestedUrl).pathname).toBe('/Items/Latest');
		expect(new URL(requestedUrl).searchParams.get('parentId')).toBe(
			'11111111111111111111111111111111'
		);
		expect(new URL(requestedUrl).searchParams.get('limit')).toBe('16');

		const trace = traces.at(-1);
		expect(trace?.path).toBe('/Items/Latest');
		expect(trace?.status).toBe(200);
	});

	it('normalise les erreurs des trois méthodes sans perdre le chemin', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/UserItems/Resume`, () => HttpResponse.json({}, { status: 401 })),
			http.get(`${JELLYFIN_ORIGIN}/Shows/NextUp`, () => HttpResponse.json({}, { status: 500 })),
			http.get(`${JELLYFIN_ORIGIN}/Items/Latest`, () => HttpResponse.json({}, { status: 500 }))
		);

		const { client } = createHarness();

		const resumeError = await captureError(client.getResumeItems({ userId: USER_ID }));
		expect(resumeError.kind).toBe('unauthorized');
		expect(resumeError.path).toBe('/UserItems/Resume');

		const nextUpError = await captureError(client.getNextUp({ userId: USER_ID }));
		expect(nextUpError.kind).toBe('server');
		expect(nextUpError.status).toBe(500);
		expect(nextUpError.path).toBe('/Shows/NextUp');

		const latestError = await captureError(client.getLatestMedia({ userId: USER_ID }));
		expect(latestError.kind).toBe('server');
		expect(latestError.path).toBe('/Items/Latest');
	});
});

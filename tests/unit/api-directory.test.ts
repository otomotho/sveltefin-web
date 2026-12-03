import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import {
	createJellyfinApiClient,
	type ApiTraceEntry,
	type JellyfinApiClient
} from '../../src/lib/api/index.js';
import { makeItem } from '../factories/index.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const USER_ID = 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f';
const FOLDER_ID = 'folder-4f6e8a0b2c4d6e8f0a2b4c6d8e0f2a4b';

function createHarness(): { client: JellyfinApiClient; traces: ApiTraceEntry[] } {
	const traces: ApiTraceEntry[] = [];
	const client = createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'directory-token',
		deviceInfo: { id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', name: 'Bun test' },
		retry: { maxRetries: 0, delayMs: 0 },
		trace: (entry) => traces.push(entry)
	});

	return { client, traces };
}

describe('getDirectoryContents — enveloppe additive de /Items', () => {
	it('borne la requête aux enfants directs du dossier, sans chemin serveur', async () => {
		let requested: URL | undefined;
		const item = makeItem({ Id: 'child-1', Name: 'Enfant', ParentId: FOLDER_ID });

		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items`, ({ request }) => {
				requested = new URL(request.url);
				return HttpResponse.json({ Items: [item], TotalRecordCount: 1, StartIndex: 0 });
			})
		);

		const { client, traces } = createHarness();
		const result = await client.getDirectoryContents({
			userId: USER_ID,
			parentId: FOLDER_ID,
			fields: ['DateCreated', 'MediaSourceCount', 'PrimaryImageAspectRatio'],
			sortBy: ['SortName'],
			sortOrder: ['Ascending'],
			limit: 100,
			startIndex: 0
		});

		expect(result.Items).toEqual([item]);
		expect(requested?.searchParams.get('parentId')).toBe(FOLDER_ID);
		expect(requested?.searchParams.get('recursive')).toBe('false');
		expect(requested?.searchParams.get('userId')).toBe(USER_ID);
		expect(requested?.searchParams.get('limit')).toBe('100');
		expect(requested?.searchParams.get('startIndex')).toBe('0');
		expect(requested?.searchParams.getAll('sortBy').join(',')).toBe('SortName');
		expect(requested?.searchParams.getAll('sortOrder').join(',')).toBe('Ascending');
		expect(requested?.searchParams.getAll('fields').join(',')).not.toContain('Path');

		expect(traces).toHaveLength(1);
		expect(traces[0]).toMatchObject({ method: 'GET', path: '/Items', status: 200 });
	});

	it('force `recursive: false` même si l’appelant demande le contraire', async () => {
		let requested: URL | undefined;

		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items`, ({ request }) => {
				requested = new URL(request.url);
				return HttpResponse.json({ Items: [], TotalRecordCount: 0, StartIndex: 0 });
			})
		);

		const { client } = createHarness();
		await client.getDirectoryContents({
			userId: USER_ID,
			parentId: FOLDER_ID,
			recursive: true
		});

		expect(requested?.searchParams.get('recursive')).toBe('false');
		expect(requested?.searchParams.get('parentId')).toBe(FOLDER_ID);
	});
});

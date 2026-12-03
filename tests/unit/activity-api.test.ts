import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import {
	ActivityLogSortBy,
	LogLevel,
	SortOrder,
	createJellyfinApiClient,
	type ActivityLogEntryQueryResult,
	type ApiTraceEntry,
	type CreateApiClientOptions
} from '#lib/api/index.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const DEVICE_ID = 'activity-api-device';
const TOKEN = 'activity-api-token';

const RESULT: ActivityLogEntryQueryResult = {
	Items: [
		{
			Id: 1,
			Name: 'Analyse de la médiathèque',
			ShortOverview: 'Scan des films',
			Overview: 'Scan complet de la médiathèque Films.',
			Type: 'LibraryScan',
			Date: '2026-12-03T10:00:00.0000000Z',
			Severity: LogLevel.Information
		}
	],
	TotalRecordCount: 1,
	StartIndex: 0
};

interface Harness {
	readonly client: ReturnType<typeof createJellyfinApiClient>;
	readonly traces: ApiTraceEntry[];
}

function createHarness(overrides: Partial<CreateApiClientOptions> = {}): Harness {
	const traces: ApiTraceEntry[] = [];
	const client = createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: TOKEN,
		clientInfo: { name: 'sveltefin-web', version: '0.0.0-test' },
		deviceInfo: { id: DEVICE_ID, name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 },
		trace: (entry) => traces.push(entry),
		...overrides
	});

	return { client, traces };
}

describe('client API — journal d’activité', () => {
	it('lit les entrées avec les paramètres de la référence', async () => {
		let query: URLSearchParams | undefined;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/ActivityLog/Entries`, ({ request }) => {
				query = new URL(request.url).searchParams;
				return HttpResponse.json(RESULT);
			})
		);

		const { client, traces } = createHarness();
		const result = await client.getLogEntries({
			startIndex: 25,
			limit: 25,
			hasUserId: true,
			name: 'scan',
			type: 'LibraryScan',
			shortOverview: 'films',
			username: 'Alice',
			severity: LogLevel.Warning,
			minDate: '2026-12-01',
			maxDate: '2026-12-03',
			sortBy: [ActivityLogSortBy.DateCreated],
			sortOrder: [SortOrder.Descending]
		});

		expect(result).toEqual(RESULT);
		expect(query?.get('startIndex')).toBe('25');
		expect(query?.get('limit')).toBe('25');
		expect(query?.get('hasUserId')).toBe('true');
		expect(query?.get('name')).toBe('scan');
		expect(query?.get('type')).toBe('LibraryScan');
		expect(query?.get('shortOverview')).toBe('films');
		expect(query?.get('username')).toBe('Alice');
		expect(query?.get('severity')).toBe('Warning');
		expect(query?.get('minDate')).toBe('2026-12-01');
		expect(query?.get('maxDate')).toBe('2026-12-03');
		expect(query?.getAll('sortBy')).toEqual(['DateCreated']);
		expect(query?.getAll('sortOrder')).toEqual(['Descending']);
		expect(traces).toMatchObject([
			{
				method: 'GET',
				path: '/System/ActivityLog/Entries',
				query: {
					startIndex: '25',
					limit: '25',
					hasUserId: 'true',
					sortBy: ['DateCreated'],
					sortOrder: ['Descending']
				},
				status: 200
			}
		]);
	});

	it('omet les filtres absents de la requête', async () => {
		let query: URLSearchParams | undefined;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/ActivityLog/Entries`, ({ request }) => {
				query = new URL(request.url).searchParams;
				return HttpResponse.json(RESULT);
			})
		);

		const { client } = createHarness();
		await client.getLogEntries({
			startIndex: 0,
			limit: 25,
			sortBy: [ActivityLogSortBy.DateCreated],
			sortOrder: [SortOrder.Descending]
		});

		expect([...query!.keys()].sort()).toEqual([
			'limit',
			'sortBy',
			'sortOrder',
			'startIndex'
		]);
	});

	it('propage les erreurs du serveur', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/ActivityLog/Entries`, () =>
				HttpResponse.json({ message: 'boom' }, { status: 500 })
			)
		);

		const { client } = createHarness();

		await expect(client.getLogEntries()).rejects.toMatchObject({ kind: 'server', status: 500 });
	});
});

import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import {
	ActivityLogSortBy,
	LogLevel,
	SortOrder,
	createJellyfinApiClient,
	type ActivityLogEntryQueryResult
} from '../../src/lib/api/index.js';
import { createActivityStore } from '../../src/lib/dashboard/activity/store.svelte.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

function createClient() {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'activity-log-token',
		deviceInfo: { id: 'activity-log-device', name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

const QUERY = {
	startIndex: 0,
	limit: 25,
	sortBy: [ActivityLogSortBy.DateCreated],
	sortOrder: [SortOrder.Descending]
};

function result(overrides: Partial<ActivityLogEntryQueryResult> = {}): ActivityLogEntryQueryResult {
	return {
		Items: [
			{
				Id: 1,
				Name: 'Analyse de la médiathèque',
				ShortOverview: 'Scan des films',
				Type: 'LibraryScan',
				Date: '2026-12-03T10:00:00.0000000Z',
				Severity: LogLevel.Information
			}
		],
		TotalRecordCount: 1,
		StartIndex: 0,
		...overrides
	};
}

async function flush(): Promise<void> {
	await new Promise((resolve) => setTimeout(resolve, 10));
}

describe('store du journal d’activité', () => {
	it('charge les entrées et les utilisateurs une seule fois', async () => {
		const calls: string[] = [];
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/ActivityLog/Entries`, () => {
				calls.push('entries');
				return HttpResponse.json(result());
			}),
			http.get(`${JELLYFIN_ORIGIN}/Users`, () => {
				calls.push('users');
				return HttpResponse.json([
					{ Id: 'user-1', Name: 'Alice' },
					{ Id: 'user-2', Name: 'Bob' }
				]);
			})
		);
		const store = createActivityStore({ client: createClient() });

		await store.load(QUERY);

		expect(store.status).toBe('ready');
		expect(store.entries).toHaveLength(1);
		expect(store.total).toBe(1);
		expect(store.userNames).toEqual(['Alice', 'Bob']);
		expect(store.usersById['user-1']?.Name).toBe('Alice');
		expect(calls.sort()).toEqual(['entries', 'users']);

		await store.load({ ...QUERY, startIndex: 25 });

		expect(calls.sort()).toEqual(['entries', 'entries', 'users']);
		store.destroy();
	});

	it('passe en vide quand le serveur ne renvoie aucune entrée', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/ActivityLog/Entries`, () =>
				HttpResponse.json(result({ Items: [], TotalRecordCount: 0 }))
			),
			http.get(`${JELLYFIN_ORIGIN}/Users`, () => HttpResponse.json([]))
		);
		const store = createActivityStore({ client: createClient() });

		await store.load(QUERY);

		expect(store.status).toBe('empty');
		expect(store.total).toBe(0);
		store.destroy();
	});

	it('passe en erreur quand les entrées échouent', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/ActivityLog/Entries`, () =>
				HttpResponse.json({ message: 'boom' }, { status: 500 })
			),
			http.get(`${JELLYFIN_ORIGIN}/Users`, () => HttpResponse.json([]))
		);
		const store = createActivityStore({ client: createClient() });

		await store.load(QUERY);

		expect(store.status).toBe('error');
		expect(store.error).not.toBeNull();
		store.destroy();
	});

	it('marque une recharge silencieuse comme occupée sans vider la table', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/ActivityLog/Entries`, async () => {
				await new Promise((resolve) => setTimeout(resolve, 20));
				return HttpResponse.json(result());
			}),
			http.get(`${JELLYFIN_ORIGIN}/Users`, () => HttpResponse.json([]))
		);
		const store = createActivityStore({ client: createClient() });

		await store.load(QUERY);
		const pending = store.load({ ...QUERY, startIndex: 25 }, { silent: true });

		expect(store.busy).toBe(true);
		expect(store.entries).toHaveLength(1);

		await pending;

		expect(store.busy).toBe(false);
		store.destroy();
	});

	it('destroy annule la requête en cours', async () => {
		let release: (() => void) | undefined;
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/ActivityLog/Entries`, async () => {
				await gate;
				return HttpResponse.json(result());
			}),
			http.get(`${JELLYFIN_ORIGIN}/Users`, () => HttpResponse.json([]))
		);
		const store = createActivityStore({ client: createClient() });

		const pending = store.load(QUERY);
		store.destroy();
		release?.();
		await pending;
		await flush();

		expect(store.entries).toHaveLength(0);
		expect(store.status).toBe('idle');
	});
});

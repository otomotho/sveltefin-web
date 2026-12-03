import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import {
	createJellyfinApiClient,
	type ApiTraceEntry,
	type TaskInfo,
	type TaskTriggerInfo
} from '../../src/lib/api/index.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const TASK_ID = '0f9c2c6e5b7a4d1e8f3a2b4c6d8e0f1a';

function task(overrides: Partial<TaskInfo> = {}): TaskInfo {
	return {
		Name: 'Analyse de la médiathèque',
		Key: 'RefreshLibrary',
		Id: TASK_ID,
		State: 'Idle',
		Category: 'Bibliothèque',
		Description: 'Analyse les médiathèques et met à jour les métadonnées.',
		CurrentProgressPercentage: null,
		IsHidden: false,
		Triggers: [{ Type: 'IntervalTrigger', IntervalTicks: 43_200_000_000 }],
		LastExecutionResult: {
			Status: 'Completed',
			StartTimeUtc: '2026-12-01T04:00:00.0000000Z',
			EndTimeUtc: '2026-12-01T04:03:20.0000000Z'
		},
		...overrides
	};
}

interface Harness {
	readonly client: ReturnType<typeof createJellyfinApiClient>;
	readonly traces: ApiTraceEntry[];
}

function createHarness(): Harness {
	const traces: ApiTraceEntry[] = [];
	const client = createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'tasks-token',
		deviceInfo: { id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 },
		trace: (entry) => traces.push(entry)
	});

	return { client, traces };
}

describe('client API — tâches planifiées', () => {
	it('getScheduledTasks appelle /ScheduledTasks et trace le chemin', async () => {
		let requestedUrl = '';
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/ScheduledTasks`, ({ request }) => {
				requestedUrl = request.url;
				return HttpResponse.json([task()] satisfies TaskInfo[]);
			})
		);

		const { client, traces } = createHarness();
		const tasks = await client.getScheduledTasks();

		expect(tasks).toHaveLength(1);
		expect(tasks[0]?.Name).toBe('Analyse de la médiathèque');
		expect(new URL(requestedUrl).pathname).toBe('/ScheduledTasks');
		expect(traces.at(-1)).toMatchObject({ method: 'GET', path: '/ScheduledTasks', status: 200 });
	});

	it('getScheduledTask appelle /ScheduledTasks/{id}', async () => {
		let requestedUrl = '';
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/ScheduledTasks/:taskId`, ({ request }) => {
				requestedUrl = request.url;
				return HttpResponse.json(task());
			})
		);

		const { client, traces } = createHarness();
		const result = await client.getScheduledTask(TASK_ID);

		expect(result.Id).toBe(TASK_ID);
		expect(new URL(requestedUrl).pathname).toBe(`/ScheduledTasks/${TASK_ID}`);
		expect(traces.at(-1)?.path).toBe(`/ScheduledTasks/${TASK_ID}`);
	});

	it('startScheduledTask envoie POST /ScheduledTasks/Running/{id}', async () => {
		let method = '';
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/ScheduledTasks/Running/:taskId`, ({ request }) => {
				method = request.method;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client, traces } = createHarness();
		await client.startScheduledTask(TASK_ID);

		expect(method).toBe('POST');
		expect(traces.at(-1)).toMatchObject({
			method: 'POST',
			path: `/ScheduledTasks/Running/${TASK_ID}`,
			status: 204
		});
	});

	it('stopScheduledTask envoie DELETE /ScheduledTasks/Running/{id}', async () => {
		let method = '';
		server.use(
			http.delete(`${JELLYFIN_ORIGIN}/ScheduledTasks/Running/:taskId`, ({ request }) => {
				method = request.method;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client, traces } = createHarness();
		await client.stopScheduledTask(TASK_ID);

		expect(method).toBe('DELETE');
		expect(traces.at(-1)).toMatchObject({
			method: 'DELETE',
			path: `/ScheduledTasks/Running/${TASK_ID}`,
			status: 204
		});
	});

	it('updateScheduledTaskTriggers envoie le tableau complet en JSON', async () => {
		let body: unknown = null;
		let contentType = '';
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/ScheduledTasks/:taskId/Triggers`, async ({ request }) => {
				body = await request.json();
				contentType = request.headers.get('content-type') ?? '';
				return new HttpResponse(null, { status: 204 });
			})
		);

		const triggers: TaskTriggerInfo[] = [
			{ Type: 'DailyTrigger', TimeOfDayTicks: 14_400_000_000 },
			{ Type: 'StartupTrigger' }
		];

		const { client, traces } = createHarness();
		await client.updateScheduledTaskTriggers(TASK_ID, triggers);

		expect(contentType).toContain('application/json');
		expect(body).toEqual(triggers);
		expect(traces.at(-1)).toMatchObject({
			method: 'POST',
			path: `/ScheduledTasks/${TASK_ID}/Triggers`,
			status: 204
		});
	});
});

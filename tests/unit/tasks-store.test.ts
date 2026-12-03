import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import { createJellyfinApiClient, type TaskInfo, type TaskTriggerInfo } from '../../src/lib/api/index.js';
import {
	TASKS_POLL_INTERVAL_MS,
	createTaskStore,
	createTasksStore
} from '../../src/lib/tasks/store.svelte.js';
import { createManualTimer } from '../helpers/manual-timer';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const TASK_ID = '0f9c2c6e5b7a4d1e8f3a2b4c6d8e0f1a';
const OTHER_ID = '1a2b3c4d5e6f708192a3b4c5d6e7f809';

function task(overrides: Partial<TaskInfo> = {}): TaskInfo {
	return {
		Name: 'Analyse de la médiathèque',
		Key: 'RefreshLibrary',
		Id: TASK_ID,
		State: 'Idle',
		Category: 'Bibliothèque',
		Description: 'Analyse les médiathèques.',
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

function createClient() {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'tasks-token',
		deviceInfo: { id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

async function flush(): Promise<void> {
	await new Promise((resolve) => setTimeout(resolve, 10));
}

describe('store des tâches — liste et polling', () => {
	it('charge la liste et démarre le polling quand une tâche tourne', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/ScheduledTasks`, () =>
				HttpResponse.json([task({ State: 'Running', CurrentProgressPercentage: 42 })])
			)
		);
		const timer = createManualTimer();
		const store = createTasksStore({ client: createClient(), timer });

		await store.load();

		expect(store.status).toBe('ready');
		expect(store.tasks).toHaveLength(1);
		expect(store.polling).toBe(true);
		expect(timer.delays).toEqual([TASKS_POLL_INTERVAL_MS]);
		store.destroy();
	});

	it('ne démarre aucun timer quand toutes les tâches sont au repos', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/ScheduledTasks`, () => HttpResponse.json([task()]))
		);
		const timer = createManualTimer();
		const store = createTasksStore({ client: createClient(), timer });

		await store.load();

		expect(store.status).toBe('ready');
		expect(store.polling).toBe(false);
		expect(timer.pendingCount).toBe(0);
		store.destroy();
	});

	it('s’arrête de poller dès qu’aucune tâche ne tourne plus', async () => {
		let running = true;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/ScheduledTasks`, () =>
				HttpResponse.json([
					task(
						running
							? { State: 'Running', CurrentProgressPercentage: 70 }
							: { State: 'Idle', CurrentProgressPercentage: null }
					)
				])
			)
		);
		const timer = createManualTimer();
		const store = createTasksStore({ client: createClient(), timer });

		await store.load();
		expect(store.polling).toBe(true);

		running = false;
		timer.runAll();
		await flush();

		expect(store.tasks[0]?.State).toBe('Idle');
		expect(store.polling).toBe(false);
		expect(timer.pendingCount).toBe(0);
		store.destroy();
	});

	it('destroy annule le timer et l’appel en cours', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/ScheduledTasks`, () =>
				HttpResponse.json([task({ State: 'Running', CurrentProgressPercentage: 10 })])
			)
		);
		const timer = createManualTimer();
		const store = createTasksStore({ client: createClient(), timer });

		await store.load();
		expect(timer.pendingCount).toBe(1);

		store.destroy();

		expect(timer.pendingCount).toBe(0);
		expect(store.polling).toBe(false);
	});

	it('lance puis arrête une tâche, et pilote le polling sur l’état réel', async () => {
		let state: TaskInfo['State'] = 'Idle';
		const calls: string[] = [];
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/ScheduledTasks`, () => {
				calls.push('list');
				return HttpResponse.json([task({ State: state, CurrentProgressPercentage: state === 'Running' ? 5 : null })]);
			}),
			http.post(`${JELLYFIN_ORIGIN}/ScheduledTasks/Running/:taskId`, () => {
				calls.push(`start:${TASK_ID}`);
				state = 'Running';
				return new HttpResponse(null, { status: 204 });
			}),
			http.delete(`${JELLYFIN_ORIGIN}/ScheduledTasks/Running/:taskId`, () => {
				calls.push(`stop:${TASK_ID}`);
				state = 'Idle';
				return new HttpResponse(null, { status: 204 });
			})
		);

		const timer = createManualTimer();
		const store = createTasksStore({ client: createClient(), timer });

		await store.load();
		expect(store.polling).toBe(false);

		await store.startTask(TASK_ID);

		expect(calls).toEqual(['list', `start:${TASK_ID}`, 'list']);
		expect(store.tasks[0]?.State).toBe('Running');
		expect(store.polling).toBe(true);

		await store.stopTask(TASK_ID);

		expect(calls).toEqual(['list', `start:${TASK_ID}`, 'list', `stop:${TASK_ID}`, 'list']);
		expect(store.tasks[0]?.State).toBe('Idle');
		expect(store.polling).toBe(false);
		expect(timer.pendingCount).toBe(0);
		store.destroy();
	});

	it('expose une erreur lisible quand la liste échoue', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/ScheduledTasks`, () =>
				HttpResponse.json({ message: 'boom' }, { status: 500 })
			)
		);
		const timer = createManualTimer();
		const store = createTasksStore({ client: createClient(), timer });

		await store.load();

		expect(store.status).toBe('error');
		expect(store.error).not.toBeNull();
		expect(timer.pendingCount).toBe(0);
		store.destroy();
	});

	it('conserve une tâche en échec avec son message', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/ScheduledTasks`, () =>
				HttpResponse.json([
					task({
						Id: OTHER_ID,
						LastExecutionResult: {
							Status: 'Failed',
							ErrorMessage: 'Disque plein',
							LongErrorMessage: 'IOException: No space left on device',
							StartTimeUtc: '2026-12-02T04:00:00.0000000Z',
							EndTimeUtc: '2026-12-02T04:00:05.0000000Z'
						}
					})
				])
			)
		);
		const timer = createManualTimer();
		const store = createTasksStore({ client: createClient(), timer });

		await store.load();

		expect(store.tasks[0]?.LastExecutionResult?.Status).toBe('Failed');
		expect(store.tasks[0]?.LastExecutionResult?.ErrorMessage).toBe('Disque plein');
		store.destroy();
	});
});

describe('store du détail d’une tâche', () => {
	it('charge la tâche et son polling, puis le coupe quand elle se termine', async () => {
		let state: TaskInfo['State'] = 'Running';
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/ScheduledTasks/:taskId`, () =>
				HttpResponse.json(
					task({ State: state, CurrentProgressPercentage: state === 'Running' ? 63 : null })
				)
			)
		);
		const timer = createManualTimer();
		const store = createTaskStore({ client: createClient(), taskId: TASK_ID, timer });

		await store.load();
		expect(store.status).toBe('ready');
		expect(store.task?.State).toBe('Running');
		expect(store.polling).toBe(true);
		expect(timer.delays).toEqual([TASKS_POLL_INTERVAL_MS]);

		state = 'Idle';
		timer.runAll();
		await flush();

		expect(store.task?.State).toBe('Idle');
		expect(store.polling).toBe(false);
		expect(timer.pendingCount).toBe(0);
		store.destroy();
	});

	it('persiste les déclencheurs et recharge la tâche', async () => {
		let posted: unknown = null;
		const triggers: TaskTriggerInfo[] = [{ Type: 'StartupTrigger' }];
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/ScheduledTasks/:taskId`, () =>
				HttpResponse.json(task({ Triggers: posted ? (posted as TaskTriggerInfo[]) : task().Triggers }))
			),
			http.post(`${JELLYFIN_ORIGIN}/ScheduledTasks/:taskId/Triggers`, async ({ request }) => {
				posted = await request.json();
				return new HttpResponse(null, { status: 204 });
			})
		);
		const timer = createManualTimer();
		const store = createTaskStore({ client: createClient(), taskId: TASK_ID, timer });

		await store.load();
		await store.updateTriggers(triggers);

		expect(posted).toEqual(triggers);
		expect(store.task?.Triggers).toEqual(triggers);
		expect(timer.pendingCount).toBe(0);
		store.destroy();
	});

	it('expose l’erreur de chargement du détail', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/ScheduledTasks/:taskId`, () =>
				HttpResponse.json({ message: 'inconnue' }, { status: 404 })
			)
		);
		const timer = createManualTimer();
		const store = createTaskStore({ client: createClient(), taskId: TASK_ID, timer });

		await store.load();

		expect(store.status).toBe('error');
		expect(store.task).toBeNull();
		store.destroy();
	});
});

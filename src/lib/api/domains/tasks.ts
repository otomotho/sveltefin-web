/**
 * Domaine « tâches planifiées » : liste, détail, démarrage/arrêt et
 * déclencheurs (`/ScheduledTasks`).
 */
import type { TaskInfo, TaskTriggerInfo } from '@jellyfin/sdk/lib/generated-client/models';
import type { ApiContext, ApiRequestOptions } from '../types.js';
import { encodeSegment } from '../types.js';

import { lazyImport } from '../lazy-sdk.js';

const scheduledTaskApiSdk = lazyImport(
	() => import('@jellyfin/sdk/lib/utils/api/scheduled-task-api.js')
);

export interface TasksDomain {
	/**
	 * `GET /ScheduledTasks?isHidden=false` — tâches planifiées visibles du serveur.
	 * Même filtre que la liste de la référence (`useLiveTasks({ isHidden: false })`).
	 */
	getScheduledTasks(options?: ApiRequestOptions): Promise<TaskInfo[]>;
	/** `GET /ScheduledTasks/{id}` — détail d'une tâche planifiée. */
	getScheduledTask(taskId: string, options?: ApiRequestOptions): Promise<TaskInfo>;
	/** `POST /ScheduledTasks/Running/{id}` — démarre la tâche. */
	startScheduledTask(taskId: string, options?: ApiRequestOptions): Promise<void>;
	/** `DELETE /ScheduledTasks/Running/{id}` — arrête la tâche. */
	stopScheduledTask(taskId: string, options?: ApiRequestOptions): Promise<void>;
	/**
	 * `POST /ScheduledTasks/{id}/Triggers` — remplace la liste complète des
	 * déclencheurs. Le serveur reçoit le tableau nu, pas une enveloppe.
	 */
	updateScheduledTaskTriggers(
		taskId: string,
		triggers: readonly TaskTriggerInfo[],
		options?: ApiRequestOptions
	): Promise<void>;
}

export function createTasksDomain({ api, run }: ApiContext): TasksDomain {
	return {
		getScheduledTasks(requestOptions) {
			const params = { isHidden: false };

			return run(
				{
					method: 'GET',
					path: '/ScheduledTasks',
					query: params,
					send: async (signal) =>
						(await scheduledTaskApiSdk()).getScheduledTaskApi(api).getTasks(params, { signal })
				},
				requestOptions
			);
		},

		getScheduledTask(taskId, requestOptions) {
			return run(
				{
					method: 'GET',
					path: `/ScheduledTasks/${encodeSegment(taskId)}`,
					send: async (signal) =>
						(await scheduledTaskApiSdk()).getScheduledTaskApi(api).getTask({ taskId }, { signal })
				},
				requestOptions
			);
		},

		startScheduledTask(taskId, requestOptions) {
			return run(
				{
					method: 'POST',
					path: `/ScheduledTasks/Running/${encodeSegment(taskId)}`,
					send: async (signal) =>
						(await scheduledTaskApiSdk()).getScheduledTaskApi(api).startTask({ taskId }, { signal })
				},
				requestOptions
			);
		},

		stopScheduledTask(taskId, requestOptions) {
			return run(
				{
					method: 'DELETE',
					path: `/ScheduledTasks/Running/${encodeSegment(taskId)}`,
					send: async (signal) =>
						(await scheduledTaskApiSdk()).getScheduledTaskApi(api).stopTask({ taskId }, { signal })
				},
				requestOptions
			);
		},

		updateScheduledTaskTriggers(taskId, triggers, requestOptions) {
			const taskTriggerInfo = [...triggers];

			return run(
				{
					method: 'POST',
					path: `/ScheduledTasks/${encodeSegment(taskId)}/Triggers`,
					send: async (signal) =>
						(await scheduledTaskApiSdk())
							.getScheduledTaskApi(api)
							.updateTask({ taskId, taskTriggerInfo }, { signal })
				},
				requestOptions
			);
		}
	};
}

export type { TaskInfo, TaskTriggerInfo };

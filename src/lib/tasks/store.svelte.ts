/**
 * État des écrans `#/dashboard/tasks` et `#/dashboard/tasks/:id`.
 *
 * La référence (`jellyfin-web@6d967b1`) reçoit les tâches par WebSocket
 * (`ScheduledTasksInfo`) ; la couche Svelte n'a pas de canal temps réel pour
 * l'administration et le marché impose un polling borné. On reprend donc le
 * rythme du listener périodique de la référence — `PeriodicListenerInterval(0,
 * 1000)` côté SDK — et on l'arrête dès qu'aucune tâche ne tourne, comme demandé
 * par l'issue : aucun timer résiduel hors d'une exécution.
 *
 * Invariants :
 * - un seul timer à la fois ;
 * - aucun timer quand toutes les tâches sont au repos ;
 * - `destroy()` annule le timer et les requêtes en cours ;
 * - une réponse obsolète ne remplace jamais l'état courant (générations).
 */
import type { JellyfinApiClient, TaskInfo, TaskTriggerInfo } from '../api/index.js';
import { isTaskActive } from './model.js';

/** Cadence du listener périodique par défaut du SDK de la référence. */
export const TASKS_POLL_INTERVAL_MS = 1_000;

export interface TasksTimer {
	set(callback: () => void, delayMs: number): unknown;
	clear(handle: unknown): void;
}

const defaultTimer: TasksTimer = {
	set(callback, delayMs) {
		return globalThis.setTimeout(callback, delayMs);
	},
	clear(handle) {
		globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>);
	}
};

export type TasksApi = Pick<
	JellyfinApiClient,
	| 'getScheduledTasks'
	| 'getScheduledTask'
	| 'startScheduledTask'
	| 'stopScheduledTask'
	| 'updateScheduledTaskTriggers'
>;

export type TasksStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'error';
export type TaskStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface CreateTasksStoreOptions {
	readonly client?: TasksApi | null;
	readonly timer?: TasksTimer;
	readonly pollMs?: number;
}

export interface CreateTaskStoreOptions extends CreateTasksStoreOptions {
	readonly taskId: string;
}

function isAbortError(error: unknown): boolean {
	if (typeof error !== 'object' || error === null) return false;
	return (error as { kind?: unknown }).kind === 'aborted';
}

export class TasksStore {
	readonly #client: TasksApi | null;
	readonly #timer: TasksTimer;
	readonly #pollMs: number;
	readonly #controller = new AbortController();

	#status = $state.raw<TasksStatus>('idle');
	#tasks = $state.raw<TaskInfo[]>([]);
	#error = $state.raw<unknown>(null);
	#pollHandle: unknown = null;
	#generation = 0;
	#destroyed = false;

	constructor(options: CreateTasksStoreOptions = {}) {
		this.#client = options.client ?? null;
		this.#timer = options.timer ?? defaultTimer;
		this.#pollMs = options.pollMs ?? TASKS_POLL_INTERVAL_MS;
	}

	get status(): TasksStatus {
		return this.#status;
	}

	get tasks(): readonly TaskInfo[] {
		return this.#tasks;
	}

	get error(): unknown {
		return this.#error;
	}

	/** Vrai quand un timer de polling est armé. */
	get polling(): boolean {
		return this.#pollHandle !== null;
	}

	/** Charge la liste ; l'écran affiche le squelette pendant cet appel. */
	async load(): Promise<void> {
		await this.#fetch(true);
	}

	/** Recharge la liste sans repasser par l'état de chargement (retry manuel). */
	async refresh(): Promise<void> {
		await this.#fetch(false);
	}

	async startTask(taskId: string): Promise<void> {
		if (!this.#client) return;

		await this.#client.startScheduledTask(taskId, { signal: this.#controller.signal });
		// État optimiste : le POST peut rendre avant que le serveur ne publie
		// `Running`; on arme tout de suite le polling pour la progression.
		this.#tasks = this.#tasks.map((task) =>
			task.Id === taskId
				? { ...task, State: 'Running', CurrentProgressPercentage: task.CurrentProgressPercentage ?? 0 }
				: task
		);
		this.#status = this.#tasks.length > 0 ? 'ready' : 'empty';
		this.#schedulePoll();
		await this.#fetch(false);
	}

	async stopTask(taskId: string): Promise<void> {
		if (!this.#client) return;

		await this.#client.stopScheduledTask(taskId, { signal: this.#controller.signal });
		this.#tasks = this.#tasks.map((task) =>
			task.Id === taskId ? { ...task, State: 'Cancelling' } : task
		);
		this.#schedulePoll();
		await this.#fetch(false);
	}

	destroy(): void {
		this.#destroyed = true;
		this.#controller.abort();
		this.#clearPoll();
	}

	async #fetch(showLoading: boolean): Promise<void> {
		if (!this.#client || this.#destroyed) return;

		const generation = (this.#generation += 1);
		if (showLoading) this.#status = 'loading';

		try {
			const tasks = await this.#client.getScheduledTasks({ signal: this.#controller.signal });
			if (generation !== this.#generation || this.#destroyed) return;

			this.#tasks = tasks;
			this.#error = null;
			this.#status = tasks.length > 0 ? 'ready' : 'empty';
		} catch (caught) {
			if (isAbortError(caught) || this.#destroyed) return;
			if (generation !== this.#generation) return;

			this.#error = caught;
			if (this.#tasks.length === 0) this.#status = 'error';
			this.#clearPoll();
			return;
		}

		this.#schedulePoll();
	}

	#schedulePoll(): void {
		if (this.#destroyed) return;
		if (!this.#tasks.some(isTaskActive)) {
			this.#clearPoll();
			return;
		}
		if (this.#pollHandle !== null) return;

		this.#pollHandle = this.#timer.set(() => {
			this.#pollHandle = null;
			void this.#fetch(false);
		}, this.#pollMs);
	}

	#clearPoll(): void {
		if (this.#pollHandle === null) return;
		this.#timer.clear(this.#pollHandle);
		this.#pollHandle = null;
	}
}

export class TaskStore {
	readonly #client: TasksApi | null;
	readonly #timer: TasksTimer;
	readonly #pollMs: number;
	readonly #taskId: string;
	readonly #controller = new AbortController();

	#status = $state.raw<TaskStatus>('idle');
	#task = $state.raw<TaskInfo | null>(null);
	#error = $state.raw<unknown>(null);
	#pollHandle: unknown = null;
	#generation = 0;
	#destroyed = false;

	constructor(options: CreateTaskStoreOptions) {
		this.#client = options.client ?? null;
		this.#timer = options.timer ?? defaultTimer;
		this.#pollMs = options.pollMs ?? TASKS_POLL_INTERVAL_MS;
		this.#taskId = options.taskId;
	}

	get status(): TaskStatus {
		return this.#status;
	}

	get task(): TaskInfo | null {
		return this.#task;
	}

	get error(): unknown {
		return this.#error;
	}

	get polling(): boolean {
		return this.#pollHandle !== null;
	}

	async load(): Promise<void> {
		await this.#fetch(true);
	}

	async refresh(): Promise<void> {
		await this.#fetch(false);
	}

	async startTask(): Promise<void> {
		if (!this.#client) return;

		await this.#client.startScheduledTask(this.#taskId, { signal: this.#controller.signal });
		if (this.#task) {
			this.#task = {
				...this.#task,
				State: 'Running',
				CurrentProgressPercentage: this.#task.CurrentProgressPercentage ?? 0
			};
		}
		this.#schedulePoll();
		await this.#fetch(false);
	}

	async stopTask(): Promise<void> {
		if (!this.#client) return;

		await this.#client.stopScheduledTask(this.#taskId, { signal: this.#controller.signal });
		if (this.#task) this.#task = { ...this.#task, State: 'Cancelling' };
		this.#schedulePoll();
		await this.#fetch(false);
	}

	async updateTriggers(triggers: readonly TaskTriggerInfo[]): Promise<void> {
		if (!this.#client) return;

		await this.#client.updateScheduledTaskTriggers(this.#taskId, triggers, {
			signal: this.#controller.signal
		});
		await this.#fetch(false);
	}

	destroy(): void {
		this.#destroyed = true;
		this.#controller.abort();
		this.#clearPoll();
	}

	async #fetch(showLoading: boolean): Promise<void> {
		if (!this.#client || this.#destroyed) return;

		const generation = (this.#generation += 1);
		if (showLoading) this.#status = 'loading';

		try {
			const task = await this.#client.getScheduledTask(this.#taskId, {
				signal: this.#controller.signal
			});
			if (generation !== this.#generation || this.#destroyed) return;

			this.#task = task;
			this.#error = null;
			this.#status = 'ready';
		} catch (caught) {
			if (isAbortError(caught) || this.#destroyed) return;
			if (generation !== this.#generation) return;

			this.#error = caught;
			if (!this.#task) this.#status = 'error';
			this.#clearPoll();
			return;
		}

		this.#schedulePoll();
	}

	#schedulePoll(): void {
		if (this.#destroyed) return;
		if (!isTaskActive(this.#task)) {
			this.#clearPoll();
			return;
		}
		if (this.#pollHandle !== null) return;

		this.#pollHandle = this.#timer.set(() => {
			this.#pollHandle = null;
			void this.#fetch(false);
		}, this.#pollMs);
	}

	#clearPoll(): void {
		if (this.#pollHandle === null) return;
		this.#timer.clear(this.#pollHandle);
		this.#pollHandle = null;
	}
}

export function createTasksStore(options: CreateTasksStoreOptions = {}): TasksStore {
	return new TasksStore(options);
}

export function createTaskStore(options: CreateTaskStoreOptions): TaskStore {
	return new TaskStore(options);
}

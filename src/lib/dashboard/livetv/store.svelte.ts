/**
 * État de l'écran `#/dashboard/livetv` (#69).
 *
 * La référence (`routes/livetv/index.tsx`) charge deux requêtes en parallèle,
 * la configuration nommée `livetv` et les tâches visibles, puis invalide les
 * deux après une suppression ou le démarrage du rafraîchissement du guide.
 * Même modèle ici : une lecture groupée au montage, une relecture silencieuse
 * après chaque mutation (aucune carte fantôme), et `destroy()` qui annule la
 * requête en cours quand l'écran est quitté.
 */
import type {
	JellyfinApiClient,
	ListingsProviderInfo,
	LiveTvOptions,
	TaskInfo,
	TunerHostInfo
} from '#lib/api/index.js';

import { findRefreshGuideTask } from './model.js';

export type LiveTvAdminApi = Pick<
	JellyfinApiClient,
	| 'getNamedConfiguration'
	| 'getScheduledTasks'
	| 'startScheduledTask'
	| 'deleteTunerHost'
	| 'deleteListingProvider'
>;

export type LiveTvAdminStatus = 'idle' | 'loading' | 'ready' | 'error';
export type LiveTvAdminMutation = 'tuner' | 'provider' | 'refresh';

export interface CreateLiveTvAdminStoreOptions {
	readonly client?: LiveTvAdminApi | null;
}

export interface LoadOptions {
	/** Garde l'écran affiché pendant la relecture. */
	readonly silent?: boolean;
}

function isAbortError(error: unknown): boolean {
	if (typeof error !== 'object' || error === null) return false;
	return (error as { kind?: unknown }).kind === 'aborted';
}

export class LiveTvAdminStore {
	readonly #client: LiveTvAdminApi | null;
	readonly #controller = new AbortController();

	#status = $state.raw<LiveTvAdminStatus>('idle');
	#config = $state.raw<LiveTvOptions>({});
	#tasks = $state.raw<readonly TaskInfo[]>([]);
	#error = $state.raw<unknown>(null);
	#mutationError = $state.raw<LiveTvAdminMutation | null>(null);
	#busy = $state(false);
	#refreshing = $state(false);
	#generation = 0;
	#destroyed = false;

	constructor(options: CreateLiveTvAdminStoreOptions = {}) {
		this.#client = options.client ?? null;
	}

	get status(): LiveTvAdminStatus {
		return this.#status;
	}

	get config(): LiveTvOptions {
		return this.#config;
	}

	get tasks(): readonly TaskInfo[] {
		return this.#tasks;
	}

	get tuners(): readonly TunerHostInfo[] {
		return this.#config.TunerHosts ?? [];
	}

	get providers(): readonly ListingsProviderInfo[] {
		return this.#config.ListingProviders ?? [];
	}

	get hasTuners(): boolean {
		return this.tuners.length > 0;
	}

	get refreshTask(): TaskInfo | undefined {
		return findRefreshGuideTask(this.#tasks);
	}

	get error(): unknown {
		return this.#error;
	}

	get mutationError(): LiveTvAdminMutation | null {
		return this.#mutationError;
	}

	/** Vrai pendant une relecture silencieuse (écran conservé). */
	get busy(): boolean {
		return this.#busy;
	}

	get refreshing(): boolean {
		return this.#refreshing;
	}

	async load(options: LoadOptions = {}): Promise<void> {
		const client = this.#client;
		if (!client) {
			this.#error = new Error('Aucun client API disponible.');
			this.#status = 'error';
			return;
		}

		const generation = (this.#generation += 1);
		if (options.silent) this.#busy = true;
		else this.#status = 'loading';

		try {
			const [config, tasks] = await Promise.all([
				client.getNamedConfiguration<LiveTvOptions>('livetv', {
					signal: this.#controller.signal
				}),
				client.getScheduledTasks({ signal: this.#controller.signal })
			]);
			if (generation !== this.#generation || this.#destroyed) return;

			this.#config = config ?? {};
			this.#tasks = tasks ?? [];
			this.#error = null;
			this.#status = 'ready';
		} catch (caught) {
			if (isAbortError(caught) || this.#destroyed || generation !== this.#generation) return;

			this.#error = caught;
			this.#status = 'error';
		} finally {
			if (generation === this.#generation) this.#busy = false;
		}
	}

	/** Supprime un tuner puis relit la configuration. */
	async deleteTuner(id: string): Promise<boolean> {
		const client = this.#client;
		if (!client) return false;

		this.#mutationError = null;

		try {
			await client.deleteTunerHost(id, { signal: this.#controller.signal });
			await this.load({ silent: true });
			return true;
		} catch (caught) {
			if (!isAbortError(caught)) this.#mutationError = 'tuner';
			return false;
		}
	}

	/** Supprime un fournisseur de guide puis relit la configuration. */
	async deleteProvider(id: string): Promise<boolean> {
		const client = this.#client;
		if (!client) return false;

		this.#mutationError = null;

		try {
			await client.deleteListingProvider(id, { signal: this.#controller.signal });
			await this.load({ silent: true });
			return true;
		} catch (caught) {
			if (!isAbortError(caught)) this.#mutationError = 'provider';
			return false;
		}
	}

	/**
	 * Démarre la tâche `RefreshGuide` puis relit son état (la référence
	 * invalide la requête des tâches après `useStartTask`).
	 */
	async refreshGuide(): Promise<boolean> {
		const client = this.#client;
		const task = this.refreshTask;
		if (!client || !task?.Id) return false;

		this.#mutationError = null;
		this.#refreshing = true;

		try {
			await client.startScheduledTask(task.Id, { signal: this.#controller.signal });
			await this.load({ silent: true });
			return true;
		} catch (caught) {
			if (!isAbortError(caught)) this.#mutationError = 'refresh';
			return false;
		} finally {
			this.#refreshing = false;
		}
	}

	destroy(): void {
		this.#destroyed = true;
		this.#controller.abort();
		this.#busy = false;
		this.#refreshing = false;
		if (this.#status === 'loading') this.#status = 'idle';
	}
}

export function createLiveTvAdminStore(
	options: CreateLiveTvAdminStoreOptions = {}
): LiveTvAdminStore {
	return new LiveTvAdminStore(options);
}

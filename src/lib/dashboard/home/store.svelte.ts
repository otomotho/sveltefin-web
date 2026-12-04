/**
 * État de l'accueil du dashboard (issue 155).
 *
 * Chaque widget de la référence a sa propre requête (`useSystemInfo`,
 * `useItemCounts`, `useSystemStorage`, `useLogEntries` ×2). On charge les cinq
 * sections en parallèle et on conserve un statut indépendant : une section en
 * erreur ne doit jamais vider les autres. Les sessions live et les tâches ont
 * leur propre store parce qu'elles pollent.
 */
import { SvelteDate } from 'svelte/reactivity';

import type {
	ActivityLogEntry,
	ActivityLogEntryQueryResult,
	ItemCounts,
	JellyfinApiClient,
	SystemApiGetLogEntriesRequest,
	SystemInfo,
	SystemStorageDto
} from '#lib/api/index.js';

export type HomeApi = Pick<
	JellyfinApiClient,
	'getSystemInfo' | 'getItemCounts' | 'getSystemStorage' | 'getLogEntries'
>;

export type HomeSectionStatus = 'idle' | 'loading' | 'ready' | 'error';

/** Fenêtres de la référence : 24 h pour l'activité, 7 j pour les alertes. */
export const ACTIVITY_WINDOW_MS = 24 * 60 * 60 * 1_000;
export const ALERTS_WINDOW_MS = 7 * 24 * 60 * 60 * 1_000;
export const ACTIVITY_LIMIT = 7;
export const ALERTS_LIMIT = 4;

export interface CreateHomeStoreOptions {
	readonly client?: HomeApi | null;
	/** Horloge injectable en test ; `Date.now` sinon. */
	readonly now?: () => number;
}

function isAbortError(error: unknown): boolean {
	if (typeof error !== 'object' || error === null) return false;
	return (error as { kind?: unknown }).kind === 'aborted';
}

export function activityQuery(nowMs: number): SystemApiGetLogEntriesRequest {
	return {
		startIndex: 0,
		limit: ACTIVITY_LIMIT,
		minDate: new SvelteDate(nowMs - ACTIVITY_WINDOW_MS).toISOString(),
		hasUserId: true
	};
}

export function alertsQuery(nowMs: number): SystemApiGetLogEntriesRequest {
	return {
		startIndex: 0,
		limit: ALERTS_LIMIT,
		minDate: new SvelteDate(nowMs - ALERTS_WINDOW_MS).toISOString(),
		hasUserId: false
	};
}

export class HomeStore {
	readonly #client: HomeApi | null;
	readonly #now: () => number;
	readonly #controller = new AbortController();

	#systemInfoStatus = $state.raw<HomeSectionStatus>('idle');
	#systemInfo = $state.raw<SystemInfo | null>(null);
	#systemInfoError = $state.raw<unknown>(null);

	#countsStatus = $state.raw<HomeSectionStatus>('idle');
	#counts = $state.raw<ItemCounts | null>(null);
	#countsError = $state.raw<unknown>(null);

	#storageStatus = $state.raw<HomeSectionStatus>('idle');
	#storage = $state.raw<SystemStorageDto | null>(null);
	#storageError = $state.raw<unknown>(null);

	#activityStatus = $state.raw<HomeSectionStatus>('idle');
	#activityEntries = $state.raw<readonly ActivityLogEntry[]>([]);
	#activityError = $state.raw<unknown>(null);

	#alertsStatus = $state.raw<HomeSectionStatus>('idle');
	#alertsEntries = $state.raw<readonly ActivityLogEntry[]>([]);
	#alertsError = $state.raw<unknown>(null);

	#generation = 0;
	#destroyed = false;

	constructor(options: CreateHomeStoreOptions = {}) {
		this.#client = options.client ?? null;
		this.#now = options.now ?? Date.now;
	}

	get systemInfoStatus(): HomeSectionStatus {
		return this.#systemInfoStatus;
	}

	get systemInfo(): SystemInfo | null {
		return this.#systemInfo;
	}

	get systemInfoError(): unknown {
		return this.#systemInfoError;
	}

	get countsStatus(): HomeSectionStatus {
		return this.#countsStatus;
	}

	get counts(): ItemCounts | null {
		return this.#counts;
	}

	get countsError(): unknown {
		return this.#countsError;
	}

	get storageStatus(): HomeSectionStatus {
		return this.#storageStatus;
	}

	get storage(): SystemStorageDto | null {
		return this.#storage;
	}

	get storageError(): unknown {
		return this.#storageError;
	}

	get activityStatus(): HomeSectionStatus {
		return this.#activityStatus;
	}

	get activityEntries(): readonly ActivityLogEntry[] {
		return this.#activityEntries;
	}

	get activityError(): unknown {
		return this.#activityError;
	}

	get alertsStatus(): HomeSectionStatus {
		return this.#alertsStatus;
	}

	get alertsEntries(): readonly ActivityLogEntry[] {
		return this.#alertsEntries;
	}

	get alertsError(): unknown {
		return this.#alertsError;
	}

	async load(): Promise<void> {
		const client = this.#client;
		const generation = (this.#generation += 1);

		this.#systemInfoStatus = 'loading';
		this.#countsStatus = 'loading';
		this.#storageStatus = 'loading';
		this.#activityStatus = 'loading';
		this.#alertsStatus = 'loading';

		if (!client) {
			const error = new Error('Aucun client API disponible.');
			const failed: PromiseRejectedResult = { status: 'rejected', reason: error };
			this.#finish(generation, 'systemInfo', failed);
			this.#finish(generation, 'counts', failed);
			this.#finish(generation, 'storage', failed);
			this.#finish(generation, 'activity', failed);
			this.#finish(generation, 'alerts', failed);
			return;
		}

		const signal = this.#controller.signal;
		const nowMs = this.#now();

		const [systemInfo, counts, storage, activity, alerts] = await Promise.allSettled([
			client.getSystemInfo({ signal }),
			client.getItemCounts(undefined, { signal }),
			client.getSystemStorage({ signal }),
			client.getLogEntries(activityQuery(nowMs), { signal }),
			client.getLogEntries(alertsQuery(nowMs), { signal })
		] as const);

		this.#finish(generation, 'systemInfo', systemInfo);
		this.#finish(generation, 'counts', counts);
		this.#finish(generation, 'storage', storage);
		this.#finish(generation, 'activity', activity);
		this.#finish(generation, 'alerts', alerts);
	}

	destroy(): void {
		this.#destroyed = true;
		this.#controller.abort();
	}

	#finish(
		generation: number,
		section: 'systemInfo' | 'counts' | 'storage' | 'activity' | 'alerts',
		result: PromiseSettledResult<unknown>
	): void {
		if (generation !== this.#generation || this.#destroyed) return;
		if (result.status === 'rejected' && isAbortError(result.reason)) return;

		if (section === 'systemInfo') {
			if (result.status === 'fulfilled') {
				this.#systemInfo = result.value as SystemInfo;
				this.#systemInfoError = null;
				this.#systemInfoStatus = 'ready';
			} else {
				this.#systemInfoError = result.reason;
				this.#systemInfoStatus = 'error';
			}
			return;
		}

		if (section === 'counts') {
			if (result.status === 'fulfilled') {
				this.#counts = result.value as ItemCounts;
				this.#countsError = null;
				this.#countsStatus = 'ready';
			} else {
				this.#countsError = result.reason;
				this.#countsStatus = 'error';
			}
			return;
		}

		if (section === 'storage') {
			if (result.status === 'fulfilled') {
				this.#storage = result.value as SystemStorageDto;
				this.#storageError = null;
				this.#storageStatus = 'ready';
			} else {
				this.#storageError = result.reason;
				this.#storageStatus = 'error';
			}
			return;
		}

		if (section === 'activity') {
			if (result.status === 'fulfilled') {
				this.#activityEntries =
					(result.value as ActivityLogEntryQueryResult).Items ?? [];
				this.#activityError = null;
				this.#activityStatus = 'ready';
			} else {
				this.#activityError = result.reason;
				this.#activityStatus = 'error';
			}
			return;
		}

		if (result.status === 'fulfilled') {
			this.#alertsEntries =
				(result.value as ActivityLogEntryQueryResult).Items ?? [];
			this.#alertsError = null;
			this.#alertsStatus = 'ready';
		} else {
			this.#alertsError = result.reason;
			this.#alertsStatus = 'error';
		}
	}
}

export function createHomeStore(options: CreateHomeStoreOptions = {}): HomeStore {
	return new HomeStore(options);
}

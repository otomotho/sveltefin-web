/**
 * État de l'écran `#/dashboard/activity` (#55) : journal d'activité.
 *
 * La référence (`useLogEntries` + `useUsersDetails`) refait la requête quand la
 * page, le tri, les filtres ou la vue changent ; elle ne polle pas. On suit le
 * même modèle : une requête par interaction, utilisateurs chargés une seule
 * fois, et `destroy()` annule la requête en cours quand l'écran est quitté.
 */
import type {
	ActivityLogEntry,
	SystemApiGetLogEntriesRequest,
	UserDto,
	JellyfinApiClient
} from '#lib/api/index.js';

export type ActivityLogApi = Pick<JellyfinApiClient, 'getLogEntries' | 'getUsers'>;

export type ActivityStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'error';

export interface CreateActivityStoreOptions {
	readonly client?: ActivityLogApi | null;
}

export interface LoadOptions {
	/** Garde la table visible pendant la requête (`aria-busy`). */
	readonly silent?: boolean;
}

function isAbortError(error: unknown): boolean {
	if (typeof error !== 'object' || error === null) return false;
	return (error as { kind?: unknown }).kind === 'aborted';
}

export class ActivityStore {
	readonly #client: ActivityLogApi | null;
	readonly #controller = new AbortController();

	#status = $state.raw<ActivityStatus>('idle');
	#entries = $state.raw<readonly ActivityLogEntry[]>([]);
	#total = $state.raw(0);
	#usersById = $state.raw<Readonly<Record<string, UserDto>>>({});
	#userNames = $state.raw<readonly string[]>([]);
	#error = $state.raw<unknown>(null);
	#busy = $state(false);
	#usersLoaded = false;
	#generation = 0;
	#destroyed = false;

	constructor(options: CreateActivityStoreOptions = {}) {
		this.#client = options.client ?? null;
	}

	get status(): ActivityStatus {
		return this.#status;
	}

	get entries(): readonly ActivityLogEntry[] {
		return this.#entries;
	}

	get total(): number {
		return this.#total;
	}

	get usersById(): Readonly<Record<string, UserDto>> {
		return this.#usersById;
	}

	get userNames(): readonly string[] {
		return this.#userNames;
	}

	get error(): unknown {
		return this.#error;
	}

	/** Vrai pendant une recharge silencieuse (table conservée). */
	get busy(): boolean {
		return this.#busy;
	}

	async load(query: SystemApiGetLogEntriesRequest, options: LoadOptions = {}): Promise<void> {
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
			if (!this.#usersLoaded) {
				const users = await client.getUsers({ signal: this.#controller.signal });
				if (generation !== this.#generation || this.#destroyed) return;
				this.#storeUsers(users);
				this.#usersLoaded = true;
			}

			const result = await client.getLogEntries(query, { signal: this.#controller.signal });
			if (generation !== this.#generation || this.#destroyed) return;

			this.#entries = result.Items ?? [];
			this.#total = result.TotalRecordCount ?? 0;
			this.#error = null;
			this.#status = this.#entries.length > 0 ? 'ready' : 'empty';
		} catch (caught) {
			if (isAbortError(caught) || this.#destroyed) return;
			if (generation !== this.#generation) return;

			this.#error = caught;
			this.#status = 'error';
		} finally {
			if (generation === this.#generation) this.#busy = false;
		}
	}

	destroy(): void {
		this.#destroyed = true;
		this.#controller.abort();
		this.#busy = false;
		if (this.#entries.length === 0) this.#status = 'idle';
	}

	#storeUsers(users: readonly UserDto[]): void {
		const byId: Record<string, UserDto> = {};
		const names: string[] = [];

		for (const user of users) {
			if (user.Id) byId[user.Id] = user;
			if (user.Name) names.push(user.Name);
		}

		this.#usersById = byId;
		this.#userNames = names;
	}
}

export function createActivityStore(options: CreateActivityStoreOptions = {}): ActivityStore {
	return new ActivityStore(options);
}

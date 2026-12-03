/**
 * État de l'écran `#/dashboard/devices` (#64).
 *
 * La référence (`useDevices` + `useUsersDetails`) charge les appareils puis les
 * utilisateurs, et invalide la requête `Devices` après `updateDeviceOptions` /
 * `deleteDevice`. On suit le même modèle : une requête au montage, une recharge
 * après chaque mutation (aucune ligne fantôme), utilisateurs chargés une seule
 * fois, et `destroy()` annule la requête en cours quand l'écran est quitté.
 */
import type { DeviceInfoDto, JellyfinApiClient, UserDto } from '#lib/api/index.js';

import { customNameFor, hasNameChanged, isCurrentDevice } from './model.js';

export type DevicesApi = Pick<
	JellyfinApiClient,
	'getDevices' | 'getUsers' | 'updateDevice' | 'deleteDevice'
>;

export type DevicesStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'error';

export type DevicesMutationError = 'update' | 'delete';

export interface CreateDevicesStoreOptions {
	readonly client?: DevicesApi | null;
	/** Identifiant de cet appareil : il ne peut être supprimé (référence). */
	readonly currentDeviceId?: string | null;
}

export interface LoadOptions {
	/** Garde la table visible pendant la requête (`aria-busy`). */
	readonly silent?: boolean;
}

function isAbortError(error: unknown): boolean {
	if (typeof error !== 'object' || error === null) return false;
	return (error as { kind?: unknown }).kind === 'aborted';
}

export class DevicesStore {
	readonly #client: DevicesApi | null;
	readonly #currentDeviceId: string | null;
	readonly #controller = new AbortController();

	#status = $state.raw<DevicesStatus>('idle');
	#devices = $state.raw<readonly DeviceInfoDto[]>([]);
	#usersById = $state.raw<Readonly<Record<string, UserDto>>>({});
	#userNames = $state.raw<readonly string[]>([]);
	#error = $state.raw<unknown>(null);
	#mutationError = $state.raw<DevicesMutationError | null>(null);
	#busy = $state(false);
	#savingId = $state<string | null>(null);
	#deleting = $state(false);
	#usersLoaded = false;
	#generation = 0;
	#destroyed = false;

	constructor(options: CreateDevicesStoreOptions = {}) {
		this.#client = options.client ?? null;
		this.#currentDeviceId = options.currentDeviceId ?? null;
	}

	get status(): DevicesStatus {
		return this.#status;
	}

	get devices(): readonly DeviceInfoDto[] {
		return this.#devices;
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

	get mutationError(): DevicesMutationError | null {
		return this.#mutationError;
	}

	/** Vrai pendant une recharge silencieuse (table conservée). */
	get busy(): boolean {
		return this.#busy;
	}

	get savingId(): string | null {
		return this.#savingId;
	}

	get deleting(): boolean {
		return this.#deleting;
	}

	get currentDeviceId(): string | null {
		return this.#currentDeviceId;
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
			if (!this.#usersLoaded) {
				const users = await client.getUsers({ signal: this.#controller.signal });
				if (generation !== this.#generation || this.#destroyed) return;
				this.#storeUsers(users);
				this.#usersLoaded = true;
			}

			const result = await client.getDevices({}, { signal: this.#controller.signal });
			if (generation !== this.#generation || this.#destroyed) return;

			this.#devices = result.Items ?? [];
			this.#error = null;
			this.#status = this.#devices.length > 0 ? 'ready' : 'empty';
		} catch (caught) {
			if (isAbortError(caught) || this.#destroyed) return;
			if (generation !== this.#generation) return;

			this.#error = caught;
			this.#status = 'error';
		} finally {
			if (generation === this.#generation) this.#busy = false;
		}
	}

	/**
	 * Enregistre le nom personnalisé puis recharge la liste. Retourne `false`
	 * quand le nom est inchangé (aucune requête) ou quand la mutation échoue.
	 */
	async rename(id: string, input: string): Promise<boolean> {
		const client = this.#client;
		const device = this.#devices.find((entry) => entry.Id === id);
		if (!client || !device || !hasNameChanged(device, input)) return false;

		this.#mutationError = null;
		this.#savingId = id;

		try {
			await client.updateDevice(
				id,
				{ CustomName: customNameFor(input) },
				{ signal: this.#controller.signal }
			);
			await this.load({ silent: true });
			return true;
		} catch (caught) {
			if (!isAbortError(caught)) this.#mutationError = 'update';
			return false;
		} finally {
			this.#savingId = null;
		}
	}

	/** Supprime des appareils puis recharge la liste. */
	async remove(ids: readonly string[]): Promise<boolean> {
		const client = this.#client;
		if (!client || ids.length === 0) return false;

		this.#mutationError = null;
		this.#deleting = true;

		try {
			await client.deleteDevice(ids, { signal: this.#controller.signal });
			await this.load({ silent: true });
			return true;
		} catch (caught) {
			if (!isAbortError(caught)) this.#mutationError = 'delete';
			return false;
		} finally {
			this.#deleting = false;
		}
	}

	/** `DeleteAll` de la référence : tous sauf l'appareil courant. */
	async removeAll(): Promise<boolean> {
		const ids = this.#devices
			.filter((device) => device.Id && !isCurrentDevice(device, this.#currentDeviceId))
			.map((device) => device.Id as string);

		if (ids.length === 0) return false;

		return this.remove(ids);
	}

	destroy(): void {
		this.#destroyed = true;
		this.#controller.abort();
		this.#busy = false;
		if (this.#devices.length === 0) this.#status = 'idle';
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

export function createDevicesStore(options: CreateDevicesStoreOptions = {}): DevicesStore {
	return new DevicesStore(options);
}

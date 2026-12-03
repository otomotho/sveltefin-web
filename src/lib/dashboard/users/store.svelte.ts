/**
 * Store réactif de la liste des utilisateurs (#56).
 *
 * Une seule source de vérité pour la liste et les mutations (suppression,
 * création) : chaque mutation réussie recharge la liste, comme l'invalidation
 * de la référence. La protection du dernier administrateur est **locale** :
 * le serveur refuse aussi, mais l'erreur distante n'explique rien à l'écran.
 */
import type { JellyfinApiClient, UserDto, UserPolicy } from '#lib/api/index.js';

import { isLastAdministrator } from './model.js';

export type UsersStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface AddUserDraft {
	readonly name: string;
	readonly password: string;
}

export interface CreateUserAccess {
	readonly enableAllFolders: boolean;
	readonly enabledFolders: readonly string[];
	readonly enableAllChannels: boolean;
	readonly enabledChannels: readonly string[];
}

export type RemoveUserResult =
	| { readonly ok: true }
	| { readonly ok: false; readonly reason: 'last-administrator' | 'server' };

export type CreateUserResult =
	| { readonly ok: true; readonly user: UserDto }
	| { readonly ok: false; readonly reason: 'name-required' | 'server' };

export interface CreateUsersStoreOptions {
	readonly client: JellyfinApiClient | null;
}

export class UsersStore {
	readonly #client: JellyfinApiClient | null;

	#status = $state.raw<UsersStatus>('idle');
	#users = $state.raw<readonly UserDto[]>([]);
	#error = $state.raw<unknown>(null);
	#actionError = $state.raw<unknown>(null);
	#busy = $state(false);

	constructor(options: CreateUsersStoreOptions) {
		this.#client = options.client;
	}

	get status(): UsersStatus {
		return this.#status;
	}

	get users(): readonly UserDto[] {
		return this.#users;
	}

	get error(): unknown {
		return this.#error;
	}

	/** Erreur de la dernière mutation (suppression, création). */
	get actionError(): unknown {
		return this.#actionError;
	}

	get busy(): boolean {
		return this.#busy;
	}

	async load(): Promise<void> {
		if (!this.#client) {
			this.#status = 'error';
			this.#error = new Error('Aucun client API disponible.');
			return;
		}

		this.#status = 'loading';
		this.#error = null;

		try {
			this.#users = await this.#client.getUsers();
			this.#status = 'ready';
		} catch (error) {
			this.#error = error;
			this.#status = 'error';
		}
	}

	async remove(userId: string): Promise<RemoveUserResult> {
		if (isLastAdministrator(userId, this.#users)) {
			return { ok: false, reason: 'last-administrator' };
		}

		if (!this.#client) {
			this.#actionError = new Error('Aucun client API disponible.');
			return { ok: false, reason: 'server' };
		}

		this.#busy = true;
		this.#actionError = null;

		try {
			await this.#client.deleteUser(userId);
			await this.load();
			return { ok: true };
		} catch (error) {
			this.#actionError = error;
			return { ok: false, reason: 'server' };
		} finally {
			this.#busy = false;
		}
	}

	/**
	 * Création de la référence (`add.tsx`) : `createUserByName`, puis une
	 * politique initiale limitée aux accès dossiers/chaînes choisis.
	 */
	async create(draft: AddUserDraft, access: CreateUserAccess): Promise<CreateUserResult> {
		const name = draft.name.trim();
		if (name.length === 0) return { ok: false, reason: 'name-required' };

		if (!this.#client) {
			this.#actionError = new Error('Aucun client API disponible.');
			return { ok: false, reason: 'server' };
		}

		this.#busy = true;
		this.#actionError = null;

		try {
			const created = await this.#client.createUser({ name, password: draft.password });
			if (!created.Id) throw new Error('Identifiant utilisateur absent de la réponse.');

			const policy: UserPolicy = {
				...(created.Policy ?? { AuthenticationProviderId: '', PasswordResetProviderId: '' }),
				EnableAllFolders: access.enableAllFolders,
				EnabledFolders: access.enableAllFolders ? [] : [...access.enabledFolders],
				EnableAllChannels: access.enableAllChannels,
				EnabledChannels: access.enableAllChannels ? [] : [...access.enabledChannels]
			};

			await this.#client.updateUserPolicy(created.Id, policy);
			await this.load();
			return { ok: true, user: created };
		} catch (error) {
			this.#actionError = error;
			return { ok: false, reason: 'server' };
		} finally {
			this.#busy = false;
		}
	}
}

export function createUsersStore(options: CreateUsersStoreOptions): UsersStore {
	return new UsersStore(options);
}

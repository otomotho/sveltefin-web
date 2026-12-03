/**
 * État de l'écran `#/dashboard/keys` (#65).
 *
 * Règles de sécurité de l'écran :
 * - le secret d'une clé n'existe qu'en mémoire, dans `revealed`, et seulement
 *   entre la création et sa fermeture par l'utilisateur (aucune écriture dans
 *   `localStorage`/`sessionStorage`) ;
 * - la table ne rend jamais `AccessToken` ; il sert uniquement à révoquer ;
 * - une relecture de la liste ne révèle jamais une clé (le secret n'est pas
 *   relogé) : seule la différence entre deux lectures, juste après création,
 *   alimente le dialogue « affichée une fois ».
 */
import type { AuthenticationInfo, JellyfinApiClient } from '#lib/api/index.js';

import { findCreatedKey } from './model.js';

export type KeysApi = Pick<JellyfinApiClient, 'getKeys' | 'createKey' | 'revokeKey'>;

export type KeysStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'error';

export type KeysFailure = 'invalid-name' | 'create' | 'missing' | 'revoke';

export interface KeysActionResult {
	readonly ok: boolean;
	readonly reason?: KeysFailure;
}

export interface RevealedKey {
	/** Jeton complet, affiché une seule fois puis oublié. */
	readonly secret: string;
	readonly appName: string;
}

export interface CreateKeysStoreOptions {
	readonly client?: KeysApi | null;
}

export interface LoadOptions {
	/** Conserve la table pendant la requête (`aria-busy`). */
	readonly silent?: boolean;
}

function isAbortError(error: unknown): boolean {
	if (typeof error !== 'object' || error === null) return false;
	return (error as { kind?: unknown }).kind === 'aborted';
}

export class KeysStore {
	readonly #client: KeysApi | null;
	readonly #controller = new AbortController();

	#status = $state.raw<KeysStatus>('idle');
	#keys = $state.raw<readonly AuthenticationInfo[]>([]);
	#error = $state.raw<unknown>(null);
	#actionError = $state.raw<unknown>(null);
	#revealed = $state.raw<RevealedKey | null>(null);
	#busy = $state(false);
	#generation = 0;
	#destroyed = false;

	constructor(options: CreateKeysStoreOptions = {}) {
		this.#client = options.client ?? null;
	}

	get status(): KeysStatus {
		return this.#status;
	}

	get keys(): readonly AuthenticationInfo[] {
		return this.#keys;
	}

	get error(): unknown {
		return this.#error;
	}

	get actionError(): unknown {
		return this.#actionError;
	}

	get revealed(): RevealedKey | null {
		return this.#revealed;
	}

	get busy(): boolean {
		return this.#busy;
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
			const result = await client.getKeys({ signal: this.#controller.signal });
			if (generation !== this.#generation || this.#destroyed) return;
			this.#apply(result.Items ?? []);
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
	 * Crée une clé et révèle son secret une seule fois. Le nom est obligatoire
	 * (l'issue l'exige, contrairement au dialogue permissif de la référence) ;
	 * les doublons restent permis, comme la référence.
	 */
	async create(name: string): Promise<KeysActionResult> {
		const client = this.#client;
		const appName = name.trim();
		if (!appName) return { ok: false, reason: 'invalid-name' };
		if (!client) {
			this.#actionError = new Error('Aucun client API disponible.');
			return { ok: false, reason: 'create' };
		}

		const generation = (this.#generation += 1);
		const before = [...this.#keys];
		this.#busy = true;
		this.#actionError = null;

		try {
			await client.createKey(appName, { signal: this.#controller.signal });

			const result = await client.getKeys({ signal: this.#controller.signal });
			if (generation !== this.#generation || this.#destroyed) {
				return { ok: false, reason: 'create' };
			}

			const items = result.Items ?? [];
			this.#apply(items);

			const created = findCreatedKey(before, items, appName);
			if (!created?.AccessToken) return { ok: false, reason: 'missing' };

			this.#revealed = { secret: created.AccessToken, appName: created.AppName ?? appName };
			return { ok: true };
		} catch (caught) {
			if (isAbortError(caught) || this.#destroyed) return { ok: false, reason: 'create' };
			if (generation !== this.#generation) return { ok: false, reason: 'create' };

			this.#actionError = caught;
			return { ok: false, reason: 'create' };
		} finally {
			if (generation === this.#generation) this.#busy = false;
		}
	}

	/** Révoque la clé côté serveur puis relit la liste (le serveur est la vérité). */
	async revoke(entry: AuthenticationInfo): Promise<KeysActionResult> {
		const client = this.#client;
		const token = entry.AccessToken;
		if (!client || !token) {
			this.#actionError = new Error('Clé sans jeton : révocation impossible.');
			return { ok: false, reason: 'revoke' };
		}

		const generation = (this.#generation += 1);
		this.#busy = true;
		this.#actionError = null;

		try {
			await client.revokeKey(token, { signal: this.#controller.signal });

			const result = await client.getKeys({ signal: this.#controller.signal });
			if (generation !== this.#generation || this.#destroyed) {
				return { ok: false, reason: 'revoke' };
			}

			this.#apply(result.Items ?? []);
			if (this.#revealed?.secret === token) this.#revealed = null;
			return { ok: true };
		} catch (caught) {
			if (isAbortError(caught) || this.#destroyed) return { ok: false, reason: 'revoke' };
			if (generation !== this.#generation) return { ok: false, reason: 'revoke' };

			this.#actionError = caught;
			return { ok: false, reason: 'revoke' };
		} finally {
			if (generation === this.#generation) this.#busy = false;
		}
	}

	/** Oublie le secret : le dialogue « affichée une fois » est fermé. */
	clearRevealed(): void {
		this.#revealed = null;
	}

	destroy(): void {
		this.#destroyed = true;
		this.#controller.abort();
	}

	#apply(items: readonly AuthenticationInfo[]): void {
		this.#keys = items;
		this.#error = null;
		this.#status = items.length > 0 ? 'ready' : 'empty';
	}
}

export function createKeysStore(options: CreateKeysStoreOptions = {}): KeysStore {
	return new KeysStore(options);
}

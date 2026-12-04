import { SvelteMap, SvelteSet } from 'svelte/reactivity';

import { defaultStorage, type StorageLike } from '../connection/index.js';
import {
	resolveCustomPref,
	resolveUserConfigPref,
	storageKeyFor,
	type PrefDefinition
} from './keys.js';
import type { PrefsSyncAdapter, PrefsSyncEntry } from './sync.js';

export interface PrefChangeEvent {
	/** Clé de base (`skipForwardLength`, `homesection0`, …). */
	readonly pref: string;
	readonly value: unknown;
	readonly previous: unknown;
}

export interface CreatePrefsStoreOptions {
	/** Par défaut `localStorage`. */
	readonly storage?: StorageLike | null;
	/** Utilisateur courant ; `null` avant le login (clés non préfixées). */
	readonly userId?: string | null;
	/** Adaptateur serveur ; absent = mode local pur. */
	readonly sync?: PrefsSyncAdapter | null;
	/** Délai de regroupement des écritures serveur, 50 ms comme la référence. */
	readonly debounceMs?: number;
}

const DEFAULT_DEBOUNCE_MS = 50;

function sameValue(a: unknown, b: unknown): boolean {
	if (Object.is(a, b)) return true;
	if (typeof a === 'object' && a !== null && typeof b === 'object' && b !== null) {
		try {
			return JSON.stringify(a) === JSON.stringify(b);
		} catch {
			return false;
		}
	}
	return false;
}

/**
 * Store de préférences réactif (runes Svelte 5) au-dessus du `localStorage` de
 * `jellyfin-web`.
 *
 * Garanties :
 * - le chargement lit seulement : aucun `setItem` avant un `set()` explicite ;
 * - une valeur inconnue rend le défaut de la définition, sans exception ;
 * - les clés non gérées (autres modules, versions futures) ne sont jamais
 *   réécrites ni supprimées ;
 * - `set()` écrit la clé exacte de la référence puis regroupe les écritures
 *   serveur (`CustomPrefs`, `/Users/Configuration`) sur un délai de 50 ms.
 */
export class PrefsStore {
	readonly #storage: StorageLike | null;
	readonly #sync: PrefsSyncAdapter | null;
	readonly #debounceMs: number;
	readonly #listeners = new SvelteSet<(event: PrefChangeEvent) => void>();

	#userId: string | null;
	#cache = $state.raw<Record<string, unknown>>({});
	#version = $state(0);
	#syncError = $state.raw<unknown>(null);
	#pending = new SvelteMap<string, PrefsSyncEntry>();
	#timer: ReturnType<typeof setTimeout> | null = null;

	constructor(options: CreatePrefsStoreOptions = {}) {
		this.#storage = options.storage === undefined ? defaultStorage() : options.storage;
		this.#userId = options.userId ?? null;
		this.#sync = options.sync ?? null;
		this.#debounceMs = options.debounceMs ?? DEFAULT_DEBOUNCE_MS;
	}

	get userId(): string | null {
		return this.#userId;
	}

	/** Incrémenté à chaque changement effectif : lisible dans un `$effect`. */
	get version(): number {
		return this.#version;
	}

	get lastSyncError(): unknown {
		return this.#syncError;
	}

	/**
	 * Lit une préférence. Aucune écriture, aucun accès au serveur : les valeurs
	 * hydratées (`hydrate*`) l'emportent sur le stockage, comme `displayPrefs`
	 * dans la référence.
	 */
	get<T>(pref: PrefDefinition<T>): T {
		if (pref.readOnlyValue !== undefined) return pref.readOnlyValue;

		const key = this.#cacheKey(pref);
		if (Object.hasOwn(this.#cache, key)) return this.#cache[key] as T;

		return this.#readStorage(pref);
	}

	/**
	 * Écrit une préférence. Retourne la valeur appliquée (une préférence
	 * verrouillée ignore l'entrée). L'écriture locale est immédiate ; la
	 * synchronisation serveur est débouncée.
	 */
	set<T>(pref: PrefDefinition<T>, value: T): T {
		if (pref.readOnlyValue !== undefined) return pref.readOnlyValue;

		const key = this.#cacheKey(pref);
		const previous = this.get(pref);

		if (pref.target !== 'userConfig') {
			try {
				this.#storage?.setItem(key, pref.write(value));
			} catch {
				// Mode privé/quota : la valeur reste valable pour la session.
			}
		}

		if (!sameValue(previous, value)) {
			this.#cache = { ...this.#cache, [key]: value };
			this.#version += 1;
			this.#emit({ pref: pref.key, value, previous });
		}

		if (pref.target !== 'none') {
			this.#queue({
				name: pref.key,
				target: pref.target,
				value: pref.target === 'userConfig' ? value : pref.write(value)
			});
		}

		return value;
	}

	/**
	 * Applique les `CustomPrefs` du serveur (`GET /DisplayPreferences/usersettings`).
	 * Hydratation mémoire uniquement : rien n'est écrit dans `localStorage`.
	 */
	hydrateCustomPrefs(customPrefs: Readonly<Record<string, string | null | undefined>>): void {
		const changes: PrefChangeEvent[] = [];
		const next = { ...this.#cache };

		for (const [name, raw] of Object.entries(customPrefs)) {
			const pref = resolveCustomPref(name);
			if (!pref || pref.target !== 'customPrefs' || raw == null) continue;

			const previous = this.get(pref);
			const value = pref.read(typeof raw === 'string' ? raw : String(raw));
			if (sameValue(previous, value)) continue;

			next[this.#cacheKey(pref)] = value;
			changes.push({ pref: pref.key, value, previous });
		}

		this.#commit(next, changes);
	}

	/**
	 * Applique la `Configuration` utilisateur serveur (`GET /Users/{id}`).
	 * Hydratation mémoire uniquement : la référence ne la recopie jamais dans
	 * `localStorage`.
	 */
	hydrateUserConfiguration(config: Readonly<object>): void {
		const changes: PrefChangeEvent[] = [];
		const next = { ...this.#cache };

		for (const [name, raw] of Object.entries(config)) {
			const pref = resolveUserConfigPref(name);
			if (!pref || pref.target !== 'userConfig') continue;

			const previous = this.get(pref);
			const value = pref.decodeServer ? pref.decodeServer(raw) : pref.defaultValue;
			if (sameValue(previous, value)) continue;

			next[this.#cacheKey(pref)] = value;
			changes.push({ pref: pref.key, value, previous });
		}

		this.#commit(next, changes);
	}

	/** S'abonne aux changements effectifs ; retourne la fonction de désabonnement. */
	subscribe(listener: (event: PrefChangeEvent) => void): () => void {
		this.#listeners.add(listener);
		return () => {
			this.#listeners.delete(listener);
		};
	}

	/**
	 * Change d'utilisateur : vide le cache (les clés sont préfixées) et annule
	 * l'envoi serveur en attente, comme `setUserInfo` qui `clearTimeout`.
	 */
	setUser(userId: string | null): void {
		const next = userId ?? null;
		if (next === this.#userId) return;

		this.#cancelTimer();
		this.#pending.clear();
		this.#userId = next;
		this.#cache = {};
		this.#version += 1;
	}

	/** Envoie immédiatement les écritures serveur en attente. */
	async flush(): Promise<void> {
		this.#cancelTimer();

		const entries = [...this.#pending.values()];
		this.#pending.clear();
		if (entries.length === 0 || !this.#sync) return;

		try {
			await this.#sync.push(entries);
			this.#syncError = null;
		} catch (caught) {
			// Une panne serveur ne doit jamais perdre l'écriture locale.
			this.#syncError = caught;
		}
	}

	/** Arrête le minuteur (test/démontage) sans envoyer. */
	dispose(): void {
		this.#cancelTimer();
		this.#pending.clear();
		this.#listeners.clear();
	}

	#cacheKey<T>(pref: PrefDefinition<T>): string {
		return storageKeyFor(pref, this.#userId);
	}

	#readStorage<T>(pref: PrefDefinition<T>): T {
		// Pas de cache disque pour la configuration serveur ; `read(null)` clone
		// les tableaux/objets par défaut pour éviter les mutations partagées.
		if (pref.target === 'userConfig') return pref.read(null);

		let raw: string | null;
		try {
			raw = this.#storage?.getItem(this.#cacheKey(pref)) ?? null;
		} catch {
			raw = null;
		}

		return pref.read(raw);
	}

	#commit(next: Record<string, unknown>, changes: readonly PrefChangeEvent[]): void {
		if (changes.length === 0) return;

		this.#cache = next;
		this.#version += 1;
		for (const change of changes) this.#emit(change);
	}

	#emit(event: PrefChangeEvent): void {
		for (const listener of [...this.#listeners]) {
			try {
				listener(event);
			} catch {
				// Un abonné défaillant ne bloque pas les autres ni le store.
			}
		}
	}

	#queue(entry: PrefsSyncEntry): void {
		if (!this.#sync) return;

		this.#pending.set(entry.name, entry);
		this.#cancelTimer();
		this.#timer = setTimeout(() => {
			this.#timer = null;
			void this.flush();
		}, this.#debounceMs);
	}

	#cancelTimer(): void {
		if (this.#timer !== null) {
			clearTimeout(this.#timer);
			this.#timer = null;
		}
	}
}

export function createPrefsStore(options: CreatePrefsStoreOptions = {}): PrefsStore {
	return new PrefsStore(options);
}

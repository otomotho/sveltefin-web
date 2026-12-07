/**
 * État partagé des données utilisateur (favori, vu, note) — issue #43.
 *
 * La page détails gardait son propre état, les cartes lisaient le `UserData`
 * figé du serveur : une bascule ne se propageait donc nulle part. Ce store est
 * la source unique des états locaux, partagée par les cartes, les listes, la
 * page détails et l'OSD. Les actions sont optimistes : l'état bascule tout de
 * suite, puis revient en arrière si le serveur refuse, avec un message.
 *
 * ## Multi-onglets
 *
 * La référence ne synchronise pas ces bascules entre onglets (elle compte sur
 * les notifications WebSocket du serveur). Deux onglets ouverts sur la même
 * bibliothèque doivent pourtant rester d'accord sans attendre un rechargement :
 * le store publie donc ses bascules dans une clé `localStorage` par utilisateur
 * (`sveltefin.userdata.v1.<userId>`) et applique les `storage` events des
 * autres onglets. C'est une extension documentée, pas une clé de la référence.
 *
 * Seules les **surcharges** (bascules faites dans ce navigateur) sont stockées,
 * jamais le `BaseItemDto` complet : un état serveur plus récent reprend la main
 * dès qu'aucune surcharge locale n'existe pour l'item.
 */
import type { BaseItemDto, JellyfinApiClient, UserItemDataDto } from '../api/index.js';
import { defaultStorage, type StorageLike } from '../connection/index.js';

/** Clé `localStorage` (extension : la référence n'en a pas). */
export const USER_DATA_STORAGE_KEY = 'sveltefin.userdata.v1';

export type UserDataAction = 'favorite' | 'played' | 'rating';

export interface UserDataSnapshot {
	readonly IsFavorite: boolean;
	readonly Played: boolean;
	readonly Likes: boolean | null;
	/** Note numérique 1–10 (`null` = non noté), extension (issue 231). */
	readonly Rating: number | null;
}

export interface UserDataActionResult {
	readonly ok: boolean;
	readonly error?: unknown;
}

export interface UserDataActionError {
	readonly itemId: string;
	readonly action: UserDataAction;
	readonly error: unknown;
}

/** Sous-ensemble du client utilisé : les tests peuvent injecter un double. */
export type UserDataApi = Pick<
	JellyfinApiClient,
	'setFavorite' | 'setPlayed' | 'setUserItemRating'
>;

export interface CreateUserDataStoreOptions {
	readonly client?: UserDataApi | null;
	readonly userId?: string | null;
	/** Par défaut `localStorage`. */
	readonly storage?: StorageLike | null;
	/** Force la clé (tests, autre profil de stockage). */
	readonly storageKey?: string;
	/** Horloge injectable pour `datePlayed`. */
	readonly now?: () => Date;
}

export interface ConfigureUserDataStoreOptions {
	readonly client: UserDataApi | null;
	readonly userId: string | null;
	readonly storage?: StorageLike | null;
	readonly storageKey?: string;
	readonly now?: () => Date;
}

interface UserDataEntry {
	IsFavorite?: boolean;
	Played?: boolean;
	Likes?: boolean | null;
	Rating?: number | null;
}

interface PersistedUserData {
	version: 1;
	items: Record<string, UserDataEntry>;
}

export function userDataStorageKey(userId: string | null): string {
	return userId ? `${USER_DATA_STORAGE_KEY}.${userId}` : USER_DATA_STORAGE_KEY;
}

function normalizeBoolean(value: unknown): boolean {
	return value === true;
}

function normalizeLikes(value: unknown): boolean | null {
	return typeof value === 'boolean' ? value : null;
}

/**
 * Note 1–10 retenue seulement si finie ; `0`, `null` et l'absence signifient
 * « non noté ». Le serveur écrit 0 pour un retrait : on le ramène à `null`
 * pour que l'état local n'expose qu'une seule représentation.
 */
function normalizeRating(value: unknown): number | null {
	return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Relit une entrée stockée sans jamais faire confiance au JSON. */
function readEntry(value: unknown): UserDataEntry | null {
	if (!isRecord(value)) return null;

	const entry: UserDataEntry = {};
	if (typeof value.IsFavorite === 'boolean') entry.IsFavorite = value.IsFavorite;
	if (typeof value.Played === 'boolean') entry.Played = value.Played;
	if (value.Likes === null || typeof value.Likes === 'boolean') entry.Likes = value.Likes;
	if (value.Rating === null || typeof value.Rating === 'number') {
		entry.Rating = normalizeRating(value.Rating);
	}
	return Object.keys(entry).length > 0 ? entry : null;
}

function parsePersisted(raw: string | null): Record<string, UserDataEntry> {
	if (!raw) return {};

	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		return {};
	}
	if (!isRecord(parsed) || parsed.version !== 1 || !isRecord(parsed.items)) return {};

	const items: Record<string, UserDataEntry> = {};
	for (const [itemId, value] of Object.entries(parsed.items)) {
		const entry = readEntry(value);
		if (entry && itemId) items[itemId] = entry;
	}
	return items;
}

export class UserDataStore {
	#client = $state.raw<UserDataApi | null>(null);
	#userId = $state.raw<string | null>(null);
	#storage: StorageLike | null;
	#key: string;
	#now: () => Date;
	#entries = $state.raw<Record<string, UserDataEntry>>({});
	#pending = $state.raw<string[]>([]);
	#error = $state.raw<UserDataActionError | null>(null);
	#storageListener: ((event: StorageEvent) => void) | null = null;

	constructor(options: CreateUserDataStoreOptions = {}) {
		this.#storage = options.storage === undefined ? defaultStorage() : options.storage;
		this.#key = options.storageKey ?? userDataStorageKey(options.userId ?? null);
		// Horloge injectable, jamais un état réactif.
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		this.#now = options.now ?? (() => new Date());
		this.#client = options.client ?? null;
		this.#userId = options.userId ?? null;
		this.#entries = parsePersisted(this.#storage?.getItem(this.#key) ?? null);
		this.#listen();
	}

	get interactive(): boolean {
		return this.#client !== null && this.#userId !== null;
	}

	get error(): UserDataActionError | null {
		return this.#error;
	}

	get pendingIds(): readonly string[] {
		return this.#pending;
	}

	get storageKey(): string {
		return this.#key;
	}

	configure(options: ConfigureUserDataStoreOptions): void {
		const nextKey = options.storageKey ?? userDataStorageKey(options.userId);

		if (nextKey !== this.#key) {
			this.#key = nextKey;
			this.#entries = parsePersisted(this.#storage?.getItem(this.#key) ?? null);
		}
		if (options.storage !== undefined) this.#storage = options.storage;
		if (options.now) this.#now = options.now;
		this.#client = options.client;
		this.#userId = options.userId;
		this.#listen();
	}

	/** État affiché pour un item : surcharge locale, sinon `UserData` serveur. */
	snapshot(item: Pick<BaseItemDto, 'Id' | 'UserData'>): UserDataSnapshot {
		const entry = item.Id ? this.#entries[item.Id] : undefined;
		const userData = item.UserData;

		return {
			IsFavorite: entry?.IsFavorite ?? normalizeBoolean(userData?.IsFavorite),
			Played: entry?.Played ?? normalizeBoolean(userData?.Played),
			Likes:
				entry?.Likes !== undefined ? normalizeLikes(entry.Likes) : normalizeLikes(userData?.Likes),
			Rating:
				entry?.Rating !== undefined
					? normalizeRating(entry.Rating)
					: normalizeRating(userData?.Rating)
		};
	}

	isPending(itemId: string): boolean {
		return this.#pending.includes(itemId);
	}

	dismissError(): void {
		this.#error = null;
	}

	async toggleFavorite(item: Pick<BaseItemDto, 'Id' | 'UserData'>): Promise<UserDataActionResult> {
		const itemId = item.Id;
		if (!itemId || !this.interactive || this.isPending(itemId)) return { ok: false };

		const previous = this.#entries[itemId];
		const next = !this.snapshot(item).IsFavorite;

		this.#setEntry(itemId, { ...previous, IsFavorite: next });
		this.#startPending(itemId);

		try {
			const result = await this.#client!.setFavorite(itemId, this.#userId!, next);
			this.#merge(itemId, result);
			this.#persist();
			return { ok: true };
		} catch (error) {
			this.#restore(itemId, previous);
			this.#fail(itemId, 'favorite', error);
			return { ok: false, error };
		} finally {
			this.#endPending(itemId);
		}
	}

	async togglePlayed(item: Pick<BaseItemDto, 'Id' | 'UserData'>): Promise<UserDataActionResult> {
		const itemId = item.Id;
		if (!itemId || !this.interactive || this.isPending(itemId)) return { ok: false };

		const previous = this.#entries[itemId];
		const next = !this.snapshot(item).Played;

		this.#setEntry(itemId, { ...previous, Played: next });
		this.#startPending(itemId);

		try {
			const result = await this.#client!.setPlayed(
				itemId,
				this.#userId!,
				next,
				next ? this.#now().toISOString() : undefined
			);
			this.#merge(itemId, result);
			this.#persist();
			return { ok: true };
		} catch (error) {
			this.#restore(itemId, previous);
			this.#fail(itemId, 'played', error);
			return { ok: false, error };
		} finally {
			this.#endPending(itemId);
		}
	}

	/**
	 * Note utilisateur 1–10 (`null` = retirer, envoyé comme 0 au serveur).
	 * Optimiste : `Rating` bascule tout de suite, puis revient en arrière si le
	 * serveur refuse. Le serveur recalcule aussi `Likes` (≥ 6,5 ⇒ true) : la
	 * réponse fait foi et est fusionnée.
	 */
	async setRating(
		item: Pick<BaseItemDto, 'Id' | 'UserData'>,
		rating: number | null
	): Promise<UserDataActionResult> {
		const itemId = item.Id;
		if (!itemId || !this.interactive || this.isPending(itemId)) return { ok: false };

		const previous = this.#entries[itemId];
		this.#setEntry(itemId, { ...previous, Rating: normalizeRating(rating) });
		this.#startPending(itemId);

		try {
			const result = await this.#client!.setUserItemRating(itemId, this.#userId!, rating);
			this.#merge(itemId, result);
			this.#persist();
			return { ok: true };
		} catch (error) {
			this.#restore(itemId, previous);
			this.#fail(itemId, 'rating', error);
			return { ok: false, error };
		} finally {
			this.#endPending(itemId);
		}
	}

	/** Détache l'écoute `storage` (tests, démontage explicite). */
	dispose(): void {
		if (this.#storageListener && typeof window !== 'undefined') {
			window.removeEventListener('storage', this.#storageListener);
		}
		this.#storageListener = null;
	}

	#listen(): void {
		if (this.#storageListener || typeof window === 'undefined') return;

		this.#storageListener = (event: StorageEvent) => {
			if (event.key !== null && event.key !== this.#key) return;
			// Un autre onglet publie l'état complet : on le relit tel quel.
			this.#entries = parsePersisted(event.newValue);
		};
		window.addEventListener('storage', this.#storageListener);
	}

	#setEntry(itemId: string, entry: UserDataEntry): void {
		this.#entries = { ...this.#entries, [itemId]: entry };
	}

	#restore(itemId: string, previous: UserDataEntry | undefined): void {
		const entries = { ...this.#entries };
		if (previous) entries[itemId] = previous;
		else delete entries[itemId];
		this.#entries = entries;
	}

	#merge(itemId: string, result: UserItemDataDto | undefined): void {
		const entry = { ...this.#entries[itemId] };
		if (typeof result?.IsFavorite === 'boolean') entry.IsFavorite = result.IsFavorite;
		if (typeof result?.Played === 'boolean') entry.Played = result.Played;
		if (result?.Likes === null || typeof result?.Likes === 'boolean') entry.Likes = result.Likes;
		// Le serveur renvoie 0 pour un retrait : l'état local garde `null`.
		if (result && (result.Rating === null || typeof result.Rating === 'number')) {
			entry.Rating = normalizeRating(result.Rating);
		}
		this.#setEntry(itemId, entry);
	}

	#startPending(itemId: string): void {
		this.#error = null;
		if (!this.#pending.includes(itemId)) this.#pending = [...this.#pending, itemId];
	}

	#endPending(itemId: string): void {
		this.#pending = this.#pending.filter((id) => id !== itemId);
	}

	#fail(itemId: string, action: UserDataAction, error: unknown): void {
		this.#error = { itemId, action, error };
		this.#persist();
	}

	#persist(): void {
		if (!this.#storage) return;

		const payload: PersistedUserData = { version: 1, items: this.#entries };
		try {
			this.#storage.setItem(this.#key, JSON.stringify(payload));
		} catch {
			// Quota plein ou stockage indisponible : l'état mémoire reste valable.
		}
	}
}

export function createUserDataStore(options: CreateUserDataStoreOptions = {}): UserDataStore {
	return new UserDataStore(options);
}

let defaultStore: UserDataStore | null = null;

/**
 * Store partagé : cartes, listes, détails et OSD lisent le même état. Les
 * pages le configurent avec leur client et l'utilisateur courant au montage.
 */
export function getUserDataStore(): UserDataStore {
	defaultStore ??= createUserDataStore();
	return defaultStore;
}

/** Remplace le store par défaut (injection, tests) ; `null` réinitialise. */
export function setUserDataStore(store: UserDataStore | null): void {
	defaultStore?.dispose();
	defaultStore = store;
}

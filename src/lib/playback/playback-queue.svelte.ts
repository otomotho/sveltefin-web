/**
 * File de lecture audio (M3, issue #38).
 *
 * La référence (`jellyfin-web@6d967b1`, `playqueue.js` +
 * `src/components/playback/playqueuemanager.js`) garde la file **en mémoire**
 * seulement : aucune clé `localStorage` ne la restaure. Ce module ajoute donc
 * l'extension documentée ci-dessous, il ne copie pas une clé existante.
 *
 * ## Persistance
 *
 * Clé `sveltefin.playback.queue.v1`, suffixée de l'identifiant utilisateur
 * (`sveltefin.playback.queue.v1.<userId>`) quand il est connu : deux comptes du
 * même navigateur ne partagent jamais leur file. Le format versionné :
 *
 * ```json
 * {
 *   "version": 1,
 *   "items": ["id-1", "id-2"],
 *   "index": 1,
 *   "repeat": "none" | "one" | "all",
 *   "shuffle": true,
 *   "positionTicks": 420000000
 * }
 * ```
 *
 * Seuls les identifiants sont stockés (pas les `BaseItemDto`) : une piste
 * modifiée ou supprimée côté serveur est relue au moment de la lecture, jamais
 * servie depuis un cache périmé. Une valeur corrompue, d'une autre version ou
 * hors bornes rend une file vide, sans jamais casser le démarrage.
 *
 * ## Aléatoire
 *
 * Le mode aléatoire utilise un sac : chaque piste non encore jouée du cycle est
 * candidate, puisée sans remise. Aucune piste n'est oubliée ni rejouée avant
 * épuisement ; en `repeat all`, un nouveau cycle complet démarre et évite de
 * rejouer immédiatement la dernière piste. Le générateur est injectable pour
 * les tests statistiques.
 *
 * ## Répétition
 *
 * `none` s'arrête après la dernière piste, `all` boucle, `one` rejoue la piste
 * courante. `next({ force: true })` ignore `one` : c'est ce qu'utilise le
 * lecteur quand une piste est indisponible, pour pouvoir passer à la suivante.
 */
import type { BaseItemDto } from '../api/index.js';
import type { StorageLike } from '../connection/index.js';

/** Clé `localStorage` (extension, la référence n'en a pas). */
export const PLAYBACK_QUEUE_STORAGE_KEY = 'sveltefin.playback.queue.v1';

export type RepeatMode = 'none' | 'one' | 'all';

export type QueueInput = string | BaseItemDto;

export interface PlaybackQueueItem {
	readonly itemId: string;
	readonly item?: BaseItemDto;
}

export interface PlaybackQueueOptions {
	/** Stockage `localStorage`-compatible ; `null` désactive la persistance. */
	readonly storage?: StorageLike | null;
	/** Suffixe la clé pour isoler les comptes. */
	readonly userId?: string | null;
	/** Générateur aléatoire injectable (`Math.random` par défaut). */
	readonly random?: () => number;
	/** Force la clé (tests, autre profil de stockage). */
	readonly storageKey?: string;
}

export interface ReplaceQueueOptions {
	readonly startIndex?: number;
	readonly shuffle?: boolean;
}

export interface NextQueueOptions {
	/** Ignore `repeat one` (piste indisponible). */
	readonly force?: boolean;
}

interface Entry {
	readonly uid: string;
	readonly itemId: string;
	readonly item?: BaseItemDto;
}

interface PersistedQueue {
	version: number;
	items: string[];
	index: number;
	repeat: RepeatMode;
	shuffle: boolean;
	positionTicks: number;
}

const REPEAT_MODES: readonly RepeatMode[] = ['none', 'one', 'all'];
const HISTORY_LIMIT = 200;

let nextUid = 1;

function newUid(): string {
	const uid = `queue-entry-${nextUid}`;
	nextUid += 1;
	return uid;
}

function toEntry(input: QueueInput): Entry | null {
	if (typeof input === 'string') {
		return input ? { uid: newUid(), itemId: input } : null;
	}
	if (!input.Id) return null;
	return { uid: newUid(), itemId: input.Id, item: input };
}

function clampIndex(index: number, length: number): number {
	if (length === 0) return -1;
	return Math.min(Math.max(Math.trunc(index), 0), length - 1);
}

export class PlaybackQueue {
	readonly #storage: StorageLike | null;
	readonly #key: string;
	readonly #random: () => number;

	#entries = $state.raw<Entry[]>([]);
	#index = $state(-1);
	#repeat = $state<RepeatMode>('none');
	#shuffled = $state(false);
	#positionTicks = $state(0);

	/** Pistes du cycle aléatoire en cours (tableau : la règle Svelte interdit
	 * les `Set` mutables hors `SvelteSet`, et cet état n'a pas besoin d'être
	 * réactif — il pilote seulement le tirage). */
	#visited: string[] = [];
	/** Pistes réellement jouées, pour `previous` en aléatoire. */
	#history: string[] = [];

	constructor(options: PlaybackQueueOptions = {}) {
		this.#storage = options.storage ?? null;
		this.#random = options.random ?? Math.random;
		this.#key =
			options.storageKey ??
			(options.userId
				? `${PLAYBACK_QUEUE_STORAGE_KEY}.${options.userId}`
				: PLAYBACK_QUEUE_STORAGE_KEY);

		this.restore();
	}

	get items(): readonly PlaybackQueueItem[] {
		return this.#entries.map((entry) =>
			entry.item ? { itemId: entry.itemId, item: entry.item } : { itemId: entry.itemId }
		);
	}

	get length(): number {
		return this.#entries.length;
	}

	get index(): number {
		return this.#index;
	}

	get current(): PlaybackQueueItem | null {
		return this.#currentEntry() ?? null;
	}

	get currentItemId(): string | null {
		return this.#currentEntry()?.itemId ?? null;
	}

	get repeat(): RepeatMode {
		return this.#repeat;
	}

	get shuffled(): boolean {
		return this.#shuffled;
	}

	get positionTicks(): number {
		return this.#positionTicks;
	}

	/** Ajoute en fin de file ; la file vide sélectionne le premier ajout. */
	enqueue(inputs: readonly QueueInput[]): number {
		const added = inputs.map(toEntry).filter((entry): entry is Entry => entry !== null);
		if (added.length === 0) return 0;

		this.#entries = [...this.#entries, ...added];
		if (this.#index < 0) this.#index = 0;
		this.persist();
		return added.length;
	}

	/** Ajoute juste après la piste courante (ou en tête d'une file vide). */
	enqueueNext(inputs: readonly QueueInput[]): number {
		const added = inputs.map(toEntry).filter((entry): entry is Entry => entry !== null);
		if (added.length === 0) return 0;

		const at = this.#index < 0 ? 0 : this.#index + 1;
		const entries = [...this.#entries];
		entries.splice(at, 0, ...added);
		this.#entries = entries;
		if (this.#index < 0) this.#index = 0;
		this.persist();
		return added.length;
	}

	/** Remplace la file, comme `play({ items })` de la référence. */
	replace(inputs: readonly QueueInput[], options: ReplaceQueueOptions = {}): void {
		const entries = inputs.map(toEntry).filter((entry): entry is Entry => entry !== null);

		this.#entries = entries;
		this.#index = entries.length === 0 ? -1 : clampIndex(options.startIndex ?? 0, entries.length);
		this.#repeat = 'none';
		this.#shuffled = options.shuffle ?? false;
		this.#positionTicks = 0;
		this.#history = [];
		this.#resetVisited();

		this.persist();
	}

	/** Retire la piste à cet index ou de cet identifiant ; retourne la piste retirée. */
	remove(target: number | string): PlaybackQueueItem | null {
		const position =
			typeof target === 'number'
				? target
				: this.#entries.findIndex((entry) => entry.itemId === target);

		if (!Number.isInteger(position) || position < 0 || position >= this.#entries.length) {
			return null;
		}

		const entries = [...this.#entries];
		const [removed] = entries.splice(position, 1);
		this.#entries = entries;

		if (entries.length === 0) {
			this.#index = -1;
		} else if (position < this.#index) {
			this.#index -= 1;
		} else if (position === this.#index) {
			this.#index = Math.min(this.#index, entries.length - 1);
			if (this.#shuffled) {
				this.#history = [];
				this.#resetVisited();
			}
		}

		if (removed) {
			this.#visited = this.#visited.filter((uid) => uid !== removed.uid);
			this.#history = this.#history.filter((uid) => uid !== removed.uid);
		}

		this.persist();
		return removed ? { itemId: removed.itemId, item: removed.item } : null;
	}

	/** Déplace une piste ; l'élément courant reste le même. */
	move(from: number, to: number): boolean {
		const length = this.#entries.length;
		if (
			!Number.isInteger(from) ||
			!Number.isInteger(to) ||
			from < 0 ||
			from >= length ||
			to < 0 ||
			to >= length ||
			from === to
		) {
			return false;
		}

		const currentUid = this.#currentEntry()?.uid ?? null;
		const entries = [...this.#entries];
		const [moved] = entries.splice(from, 1);
		if (!moved) return false;
		entries.splice(to, 0, moved);

		this.#entries = entries;
		if (currentUid) {
			const position = entries.findIndex((entry) => entry.uid === currentUid);
			if (position >= 0) this.#index = position;
		}

		this.persist();
		return true;
	}

	/** Vide la file ; `keepCurrent` conserve la piste en cours (en tête). */
	clear(keepCurrent = false): void {
		const current = this.#currentEntry();
		this.#entries = keepCurrent && current ? [current] : [];
		this.#index = this.#entries.length > 0 ? 0 : -1;
		this.#positionTicks = 0;
		this.#history = [];
		this.#resetVisited();

		this.persist();
	}

	/**
	 * Sélectionne une piste. `-1` vide la sélection sans toucher la file ; un
	 * index hors bornes est ignoré. En aléatoire, le choix ouvre un nouveau cycle.
	 */
	setIndex(index: number): boolean {
		if (!Number.isInteger(index)) return false;
		if (index < 0) {
			this.#index = -1;
			this.#positionTicks = 0;
			this.persist();
			return true;
		}
		if (index >= this.#entries.length) return false;

		this.#index = index;
		this.#positionTicks = 0;
		if (this.#shuffled) {
			this.#history = [];
			this.#resetVisited();
		}

		this.persist();
		return true;
	}

	/** Piste suivante selon le mode ; `null` quand la file est terminée. */
	next(options: NextQueueOptions = {}): PlaybackQueueItem | null {
		const current = this.#currentEntry();
		if (!current) return null;

		if (!options.force && this.#repeat === 'one') {
			this.#positionTicks = 0;
			this.persist();
			return this.#toQueueItem(current);
		}

		if (this.#shuffled) return this.#nextShuffled(current, options.force === true);

		let index = this.#index + 1;
		if (index >= this.#entries.length) {
			if (this.#repeat !== 'all') return null;
			index = 0;
		}

		this.#index = index;
		this.#positionTicks = 0;
		this.persist();
		return this.#toQueueItem(this.#entries[index]!);
	}

	/** Piste précédente ; au début, boucle seulement en `repeat all`. */
	previous(): PlaybackQueueItem | null {
		const current = this.#currentEntry();
		if (!current) return null;

		if (this.#shuffled) return this.#previousShuffled(current);

		let index = this.#index - 1;
		if (index < 0) {
			if (this.#repeat !== 'all') return null;
			index = this.#entries.length - 1;
		}

		this.#index = index;
		this.#positionTicks = 0;
		this.persist();
		return this.#toQueueItem(this.#entries[index]!);
	}

	setRepeat(mode: RepeatMode): void {
		if (!REPEAT_MODES.includes(mode)) {
			throw new TypeError(`invalid repeat mode: ${String(mode)}`);
		}
		if (this.#repeat === mode) return;

		this.#repeat = mode;
		this.persist();
	}

	/** `none` → `all` → `one` → `none`, l'ordre des boutons de la référence. */
	cycleRepeat(): RepeatMode {
		const order: readonly RepeatMode[] = ['none', 'all', 'one'];
		const position = order.indexOf(this.#repeat);
		this.setRepeat(order[(position + 1) % order.length]!);
		return this.#repeat;
	}

	setShuffle(enabled: boolean): void {
		if (this.#shuffled === enabled) return;

		this.#shuffled = enabled;
		this.#history = [];
		this.#resetVisited();
		this.persist();
	}

	toggleShuffle(): boolean {
		this.setShuffle(!this.#shuffled);
		return this.#shuffled;
	}

	/**
	 * Position de la piste courante. La persistance est explicite (`persist`) :
	 * `timeupdate` met à jour la mémoire sans écrire à chaque événement.
	 */
	setPositionTicks(ticks: number | null, persist = false): void {
		this.#positionTicks =
			typeof ticks === 'number' && Number.isFinite(ticks) && ticks > 0 ? Math.round(ticks) : 0;
		if (persist) this.persist();
	}

	/** Écrit l'état courant ; une file vide supprime la clé. */
	persist(): void {
		if (!this.#storage) return;

		if (this.#entries.length === 0 || this.#index < 0) {
			this.#storage.removeItem(this.#key);
			return;
		}

		const payload: PersistedQueue = {
			version: 1,
			items: this.#entries.map((entry) => entry.itemId),
			index: this.#index,
			repeat: this.#repeat,
			shuffle: this.#shuffled,
			positionTicks: this.#positionTicks
		};

		try {
			this.#storage.setItem(this.#key, JSON.stringify(payload));
		} catch {
			// Stockage plein ou désactivé : la file reste utilisable en mémoire.
		}
	}

	/** Relit la file persistée ; `false` si absente, invalide ou d'une autre version. */
	restore(): boolean {
		if (!this.#storage) return false;

		let raw: string | null;
		try {
			raw = this.#storage.getItem(this.#key);
		} catch {
			return false;
		}
		if (!raw) return false;

		try {
			const parsed = JSON.parse(raw) as Partial<PersistedQueue> | null;
			if (!parsed || parsed.version !== 1) return false;
			if (!Array.isArray(parsed.items) || parsed.items.length === 0) return false;
			if (!parsed.items.every((itemId) => typeof itemId === 'string' && itemId.length > 0)) {
				return false;
			}
			if (
				typeof parsed.index !== 'number' ||
				!Number.isInteger(parsed.index) ||
				parsed.index < 0 ||
				parsed.index >= parsed.items.length
			) {
				return false;
			}
			if (!REPEAT_MODES.includes(parsed.repeat as RepeatMode)) return false;

			this.#entries = parsed.items.map((itemId) => ({ uid: newUid(), itemId }));
			this.#index = parsed.index;
			this.#repeat = parsed.repeat as RepeatMode;
			this.#shuffled = parsed.shuffle === true;
			this.#positionTicks =
				typeof parsed.positionTicks === 'number' &&
				Number.isFinite(parsed.positionTicks) &&
				parsed.positionTicks > 0
					? Math.round(parsed.positionTicks)
					: 0;
			this.#history = [];
			this.#resetVisited();
			return true;
		} catch {
			return false;
		}
	}

	#currentEntry(): Entry | null {
		return this.#index >= 0 ? (this.#entries[this.#index] ?? null) : null;
	}

	#toQueueItem(entry: Entry): PlaybackQueueItem {
		return entry.item ? { itemId: entry.itemId, item: entry.item } : { itemId: entry.itemId };
	}

	/** Le cycle commence sur la piste en cours : elle ne sera pas rejouée. */
	#resetVisited(): void {
		const current = this.#currentEntry();
		this.#visited = this.#shuffled && current ? [current.uid] : [];
	}

	#isVisited(uid: string): boolean {
		return this.#visited.includes(uid);
	}

	#markVisited(uid: string): void {
		if (!this.#isVisited(uid)) this.#visited.push(uid);
	}

	#pick(candidates: readonly Entry[]): Entry | null {
		if (candidates.length === 0) return null;
		const position = Math.min(
			Math.floor(this.#random() * candidates.length),
			candidates.length - 1
		);
		return candidates[position] ?? null;
	}

	#nextShuffled(current: Entry, force: boolean): PlaybackQueueItem | null {
		this.#markVisited(current.uid);

		let candidates = this.#entries.filter((entry) => !this.#isVisited(entry.uid));

		if (candidates.length === 0) {
			if (this.#repeat !== 'all' && !force) return null;

			if (this.#repeat !== 'all') {
				// `force` (piste indisponible) ne doit pas relancer le cycle :
				// la piste suivante est simplement la suivante non visitée.
				return null;
			}

			const pool = this.#entries.filter((entry) => entry.uid !== current.uid);
			if (pool.length === 0) {
				// File d'un seul élément : `next` la rejoue (repeat all).
				this.#visited = [current.uid];
				this.#positionTicks = 0;
				this.persist();
				return this.#toQueueItem(current);
			}

			// Nouveau cycle : aucune répétition immédiate.
			this.#visited = [];
			candidates = pool;
		}

		const picked = this.#pick(candidates);
		if (!picked) return null;

		this.#markVisited(picked.uid);
		this.#remember(current.uid);

		const position = this.#entries.findIndex((entry) => entry.uid === picked.uid);
		if (position < 0) return null;

		this.#index = position;
		this.#positionTicks = 0;
		this.persist();
		return this.#toQueueItem(picked);
	}

	#previousShuffled(current: Entry): PlaybackQueueItem | null {
		while (this.#history.length > 0) {
			const uid = this.#history.pop();
			const position = this.#entries.findIndex((entry) => entry.uid === uid);
			if (position < 0) continue;

			this.#index = position;
			this.#positionTicks = 0;
			this.persist();
			return this.#toQueueItem(this.#entries[position]!);
		}

		if (this.#repeat !== 'all') return null;

		const pool = this.#entries.filter((entry) => entry.uid !== current.uid);
		if (pool.length === 0) return null;

		const picked = this.#pick(pool);
		if (!picked) return null;

		this.#history = [];
		this.#markVisited(picked.uid);
		this.#index = this.#entries.findIndex((entry) => entry.uid === picked.uid);
		this.#positionTicks = 0;
		this.persist();
		return this.#toQueueItem(picked);
	}

	#remember(uid: string): void {
		this.#history.push(uid);
		if (this.#history.length > HISTORY_LIMIT) this.#history.shift();
	}
}

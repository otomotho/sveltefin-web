/**
 * État d'une grille de bibliothèque paginée par `getItems`.
 *
 * Le store ne connaît que la requête (types inclus, récursivité) et le tri :
 * les pages `#/movies`, `#/mixed`, `#/homevideos` et les futurs écrans (#21,
 * #22, #27, #30) le réutilisent tel quel.
 *
 * Invariants :
 * - une seule requête à la fois ; un `loadMore()` concurrent ne double pas la page ;
 * - aucune page dupliquée (déduplication par `Id`) ;
 * - une erreur de page suivante conserve les items déjà affichés (`pageError`) ;
 * - un changement de tri repart de `StartIndex: 0` et ignore une réponse périmée.
 */
import type {
	BaseItemDto,
	BaseItemDtoQueryResult,
	ItemSortBy,
	JellyfinApiClient
} from '../api/index.js';
import {
	GRID_PAGE_SIZE,
	buildMediaGridRequest,
	type MediaGridQuery,
	type MediaGridSort
} from './routes.js';

export type MediaGridApi = Pick<JellyfinApiClient, 'getItems'>;
export type MediaGridStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'error';

/**
 * Source d'une page, quel que soit l'endpoint (`/Items`, `/Persons`, `/Genres`…).
 * Le store ne connaît que cette fonction : la grille, la pagination et les états
 * restent communs à toutes les bibliothèques.
 */
export type MediaGridPageFetcher = (
	startIndex: number,
	sort: MediaGridSort
) => Promise<BaseItemDtoQueryResult>;

export interface CreateMediaGridStoreOptions {
	readonly client?: MediaGridApi | null;
	readonly userId?: string | null;
	readonly query?: MediaGridQuery;
	/** Source explicite ; prioritaire sur `client`/`userId`/`query`. */
	readonly fetchPage?: MediaGridPageFetcher;
	readonly initialSort?: MediaGridSort;
	readonly onSortChange?: (sort: MediaGridSort) => void;
}

const DEFAULT_SORT: MediaGridSort = { sortBy: ['SortName'], sortOrder: 'Ascending' };

function sameSort(left: MediaGridSort, right: MediaGridSort): boolean {
	return (
		left.sortOrder === right.sortOrder &&
		left.sortBy.length === right.sortBy.length &&
		left.sortBy.every((value, index) => value === right.sortBy[index])
	);
}

export class MediaGridStore {
	readonly #fetchPage: MediaGridPageFetcher | null;
	readonly #onSortChange: ((sort: MediaGridSort) => void) | undefined;

	#status = $state.raw<MediaGridStatus>('idle');
	#items = $state.raw<BaseItemDto[]>([]);
	#total = $state.raw<number | null>(null);
	#error = $state.raw<unknown>(null);
	#pageError = $state.raw<unknown>(null);
	#loadingMore = $state.raw(false);
	#sort = $state.raw<MediaGridSort>(DEFAULT_SORT);
	#lastPageLength = 0;
	#generation = 0;

	constructor(options: CreateMediaGridStoreOptions) {
		const client = options.client ?? null;
		const userId = options.userId ?? null;
		const query = options.query;

		this.#fetchPage =
			options.fetchPage ??
			(client && userId && query
				? (startIndex, sort) =>
						client.getItems(buildMediaGridRequest(query, userId, sort, startIndex))
				: null);
		this.#sort = options.initialSort ?? DEFAULT_SORT;
		this.#onSortChange = options.onSortChange;
	}

	get status(): MediaGridStatus {
		return this.#status;
	}

	get items(): readonly BaseItemDto[] {
		return this.#items;
	}

	get total(): number | null {
		return this.#total;
	}

	get error(): unknown {
		return this.#error;
	}

	/** Erreur de page suivante : la grille affichée reste valide. */
	get pageError(): unknown {
		return this.#pageError;
	}

	get loadingMore(): boolean {
		return this.#loadingMore;
	}

	get sort(): MediaGridSort {
		return this.#sort;
	}

	get sortBy(): readonly ItemSortBy[] {
		return this.#sort.sortBy;
	}

	get sortOrder(): MediaGridSort['sortOrder'] {
		return this.#sort.sortOrder;
	}

	get hasMore(): boolean {
		if (this.#status !== 'ready') return false;
		if (this.#total !== null) return this.#items.length < this.#total;
		return this.#lastPageLength === GRID_PAGE_SIZE;
	}

	/** Premier chargement, ou rechargement après une erreur bloquante. */
	async load(): Promise<void> {
		if (this.#status === 'loading') return;

		const generation = ++this.#generation;
		this.#status = 'loading';
		this.#items = [];
		this.#total = null;
		this.#lastPageLength = 0;
		this.#error = null;
		this.#pageError = null;
		this.#loadingMore = false;

		await this.#loadFirst(generation);
	}

	/** Page suivante. Sans effet si une requête est déjà en cours ou en fin de liste. */
	async loadMore(): Promise<void> {
		if (this.#status !== 'ready' || !this.hasMore || this.#loadingMore || this.#pageError) {
			return;
		}

		const fetcher = this.#fetchPage;
		if (!fetcher) return;

		const generation = this.#generation;
		const startIndex = this.#items.length;
		this.#loadingMore = true;

		try {
			const result = await fetcher(startIndex, this.#sort);
			if (generation !== this.#generation) return;
			this.#append(result.Items ?? []);
			this.#total = result.TotalRecordCount ?? this.#total;
			this.#lastPageLength = result.Items?.length ?? 0;
			this.#pageError = null;
		} catch (caught) {
			if (generation === this.#generation) this.#pageError = caught;
		} finally {
			if (generation === this.#generation) this.#loadingMore = false;
		}
	}

	/** Réessaie uniquement la page en erreur, sans perdre les pages précédentes. */
	async retryPage(): Promise<void> {
		if (!this.#pageError) return;
		this.#pageError = null;
		await this.loadMore();
	}

	/** Réessaie le premier chargement après une erreur bloquante. */
	async retry(): Promise<void> {
		await this.load();
	}

	/** Applique un tri, le notifie (préférences) et repart de la première page. */
	async setSort(sort: MediaGridSort): Promise<void> {
		if (sameSort(this.#sort, sort)) return;

		this.#sort = sort;
		this.#onSortChange?.(sort);
		this.#generation += 1;
		this.#items = [];
		this.#total = null;
		this.#lastPageLength = 0;
		this.#error = null;
		this.#pageError = null;
		this.#loadingMore = false;
		this.#status = 'idle';

		await this.load();
	}

	async #loadFirst(generation: number): Promise<void> {
		const fetcher = this.#fetchPage;

		if (!fetcher) {
			if (generation === this.#generation) {
				this.#status = 'error';
				this.#error = null;
			}
			return;
		}

		try {
			const result = await fetcher(0, this.#sort);
			if (generation !== this.#generation) return;

			const items = result.Items ?? [];
			this.#items = items;
			this.#total = result.TotalRecordCount ?? null;
			this.#lastPageLength = items.length;
			this.#status = items.length === 0 ? 'empty' : 'ready';
		} catch (caught) {
			if (generation !== this.#generation) return;
			this.#status = 'error';
			this.#error = caught;
		}
	}

	#append(items: readonly BaseItemDto[]): void {
		const seen = this.#items
			.map((item) => item.Id)
			.filter((id): id is string => typeof id === 'string');
		const next = [...this.#items];

		for (const item of items) {
			if (item.Id && seen.includes(item.Id)) continue;
			if (item.Id) seen.push(item.Id);
			next.push(item);
		}

		this.#items = next;
	}
}

export function createMediaGridStore(options: CreateMediaGridStoreOptions): MediaGridStore {
	return new MediaGridStore(options);
}

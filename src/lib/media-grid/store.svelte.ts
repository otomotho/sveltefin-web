/**
 * État d'une grille de bibliothèque paginée par `getItems`.
 *
 * Le store ne connaît que la requête (types inclus, récursivité), le tri et les
 * filtres : les pages `#/movies`, `#/mixed`, `#/homevideos` et les écrans
 * musicaux le réutilisent tel quel.
 *
 * Invariants :
 * - une seule requête à la fois ; un `loadMore()` concurrent ne double pas la page ;
 * - aucune page dupliquée (déduplication par `Id`) ;
 * - une erreur de page suivante conserve les items déjà affichés (`pageError`) ;
 * - un changement de tri ou de filtre repart de `StartIndex: 0` et ignore une
 *   réponse périmée ;
 * - `initialStartIndex` recharge les pages 0 → N : un lien partagé retrouve
 *   exactement la même vue paginée, pas seulement la dernière page.
 */
import type {
	BaseItemDto,
	BaseItemDtoQueryResult,
	ItemSortBy,
	JellyfinApiClient
} from '../api/index.js';
import { haveSameFilters, type MediaGridFilters } from './filters.js';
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
	sort: MediaGridSort,
	filters?: MediaGridFilters,
	nameStartsWith?: string | null
) => Promise<BaseItemDtoQueryResult>;

export interface CreateMediaGridStoreOptions {
	readonly client?: MediaGridApi | null;
	readonly userId?: string | null;
	readonly query?: MediaGridQuery;
	/** Source explicite ; prioritaire sur `client`/`userId`/`query`. */
	readonly fetchPage?: MediaGridPageFetcher;
	/** Filtre alphabétique initial (`NameStartsWith`), lu depuis le hash. */
	readonly initialNameStartsWith?: string | null;
	readonly initialSort?: MediaGridSort;
	readonly initialFilters?: MediaGridFilters;
	/** Origine de page à restaurer (`startIndex` du hash). */
	readonly initialStartIndex?: number;
	readonly onSortChange?: (sort: MediaGridSort) => void;
	readonly onFiltersChange?: (filters: MediaGridFilters) => void;
	/** Appelé à chaque page chargée avec l'origine de la dernière page. */
	readonly onPageChange?: (startIndex: number) => void;
}

const DEFAULT_SORT: MediaGridSort = { sortBy: ['SortName'], sortOrder: 'Ascending' };

function sameSort(left: MediaGridSort, right: MediaGridSort): boolean {
	return (
		left.sortOrder === right.sortOrder &&
		left.sortBy.length === right.sortBy.length &&
		left.sortBy.every((value, index) => value === right.sortBy[index])
	);
}

function pageStartFor(index: number): number {
	if (index <= 0) return 0;
	return Math.floor((index - 1) / GRID_PAGE_SIZE) * GRID_PAGE_SIZE;
}

function normalizeStartIndex(startIndex: number | undefined): number {
	if (!Number.isFinite(startIndex ?? NaN) || (startIndex ?? 0) <= 0) return 0;
	return pageStartFor((startIndex as number) + 1);
}

export class MediaGridStore {
	readonly #fetchPage: MediaGridPageFetcher | null;
	readonly #onSortChange: ((sort: MediaGridSort) => void) | undefined;
	readonly #onFiltersChange: ((filters: MediaGridFilters) => void) | undefined;
	readonly #onPageChange: ((startIndex: number) => void) | undefined;

	#status = $state.raw<MediaGridStatus>('idle');
	#items = $state.raw<BaseItemDto[]>([]);
	#total = $state.raw<number | null>(null);
	#error = $state.raw<unknown>(null);
	#pageError = $state.raw<unknown>(null);
	#loadingMore = $state.raw(false);
	#sort = $state.raw<MediaGridSort>(DEFAULT_SORT);
	#filters = $state.raw<MediaGridFilters>({});
	#nameStartsWith = $state.raw<string | null>(null);
	#lastPageLength = 0;
	#generation = 0;
	#requestedStartIndex: number;

	constructor(options: CreateMediaGridStoreOptions) {
		const client = options.client ?? null;
		const userId = options.userId ?? null;
		const query = options.query;

		this.#fetchPage =
			options.fetchPage ??
			(client && userId && query
				? (startIndex, sort, filters, nameStartsWith) =>
						client.getItems(
							buildMediaGridRequest(query, userId, sort, startIndex, filters, undefined, nameStartsWith)
						)
				: null);
		this.#sort = options.initialSort ?? DEFAULT_SORT;
		this.#filters = options.initialFilters ? { ...options.initialFilters } : {};
		this.#nameStartsWith = options.initialNameStartsWith ?? null;
		this.#requestedStartIndex = normalizeStartIndex(options.initialStartIndex);
		this.#onSortChange = options.onSortChange;
		this.#onFiltersChange = options.onFiltersChange;
		this.#onPageChange = options.onPageChange;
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

	get filters(): MediaGridFilters {
		return this.#filters;
	}

	/** Sélection alphabétique courante (`NameStartsWith`), `null` = tout. */
	get nameStartsWith(): string | null {
		return this.#nameStartsWith;
	}

	/** Origine de la dernière page chargée : valeur écrite dans `startIndex`. */
	get startIndex(): number {
		return pageStartFor(this.#items.length);
	}

	get hasMore(): boolean {
		if (this.#status !== 'ready') return false;
		if (this.#total !== null) return this.#items.length < this.#total;
		return this.#lastPageLength === GRID_PAGE_SIZE;
	}

	/** Premier chargement, ou rechargement après une erreur bloquante. */
	async load(): Promise<void> {
		if (this.#status === 'loading') return;
		await this.#loadFrom(this.#requestedStartIndex);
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
			const result = await fetcher(startIndex, this.#sort, this.#filters, this.#nameStartsWith);
			if (generation !== this.#generation) return;
			this.#append(result.Items ?? []);
			this.#total = result.TotalRecordCount ?? this.#total;
			this.#lastPageLength = result.Items?.length ?? 0;
			this.#pageError = null;
			this.#onPageChange?.(this.startIndex);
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
		this.#status = 'idle';
		await this.load();
	}

	/** Applique un tri, le notifie (préférences) et repart de la première page. */
	async setSort(sort: MediaGridSort): Promise<void> {
		if (sameSort(this.#sort, sort)) return;

		this.#sort = sort;
		this.#onSortChange?.(sort);
		await this.#reloadFrom(0);
	}

	/** Applique des filtres, les notifie et repart de la première page. */
	async setFilters(filters: MediaGridFilters): Promise<void> {
		if (haveSameFilters(this.#filters, filters)) return;

		this.#filters = { ...filters };
		this.#onFiltersChange?.(this.#filters);
		await this.#reloadFrom(0);
	}

	/** Applique une lettre (ou retire le filtre), notifie et repart de zéro. */
	async setNameStartsWith(value: string | null): Promise<void> {
		const next = value ?? null;
		if (next === this.#nameStartsWith) return;

		this.#nameStartsWith = next;
		await this.#reloadFrom(0);
	}

	async #reloadFrom(startIndex: number): Promise<void> {
		this.#generation += 1;
		this.#items = [];
		this.#total = null;
		this.#lastPageLength = 0;
		this.#error = null;
		this.#pageError = null;
		this.#loadingMore = false;
		this.#status = 'idle';
		await this.#loadFrom(startIndex);
	}

	async #loadFrom(targetStartIndex: number): Promise<void> {
		const generation = ++this.#generation;
		const target = normalizeStartIndex(targetStartIndex);
		this.#requestedStartIndex = target;
		this.#status = 'loading';
		this.#items = [];
		this.#total = null;
		this.#lastPageLength = 0;
		this.#error = null;
		this.#pageError = null;
		this.#loadingMore = false;

		const fetcher = this.#fetchPage;
		if (!fetcher) {
			this.#status = 'error';
			this.#error = null;
			return;
		}

		let items: BaseItemDto[] = [];
		let total: number | null = null;
		let lastPageLength: number | undefined;
		let pageStart = 0;

		try {
			for (;;) {
				const result = await fetcher(pageStart, this.#sort, this.#filters, this.#nameStartsWith);
				if (generation !== this.#generation) return;

				const page = result.Items ?? [];
				items = [...items, ...page];
				total = result.TotalRecordCount ?? total;
				lastPageLength = page.length;
				this.#onPageChange?.(pageStartFor(items.length));

				if (page.length === 0) break;
				if (page.length < GRID_PAGE_SIZE) break;
				if (total !== null && items.length >= total) break;
				if (pageStart >= target) break;

				pageStart = items.length;
			}

			this.#items = items;
			this.#total = total;
			this.#lastPageLength = lastPageLength ?? 0;
			this.#status = items.length === 0 ? 'empty' : 'ready';
		} catch (caught) {
			if (generation !== this.#generation) return;
			this.#items = [];
			this.#total = null;
			this.#lastPageLength = 0;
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

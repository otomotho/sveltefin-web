/**
 * État de l'écran `#/search`.
 *
 * Deux modes, comme la référence :
 * - terme vide → suggestions (`getItems` favoris + aléatoire) ;
 * - terme non vide après debounce → sections de résultats.
 *
 * Invariants :
 * - une frappe ne déclenche qu'un palier de debounce (500 ms) ;
 * - le terme est nettoyé (`trim`) : un terme vide ou blanc ne part jamais ;
 * - chaque nouveau terme annule la requête précédente (`AbortSignal`) ;
 * - une réponse obsolète (génération dépassée) ne remplace jamais la récente ;
 * - la recherche est immédiate au montage quand l'URL porte déjà `query`.
 */
import type { BaseItemDto, JellyfinApiClient } from '../api/index.js';
import {
	SEARCH_DEBOUNCE_MS,
	assembleSections,
	buildArtistSearchRequest,
	buildMainSearchRequest,
	buildPeopleSearchRequest,
	buildStudioSearchRequest,
	buildSuggestionsRequest,
	buildVideoSearchRequest,
	itemTypesForCollectionType,
	searchPeopleEnabled,
	searchVideosEnabled,
	type SearchSection
} from './model.js';
import { defaultSearchTimer, type SearchTimer } from './timer.js';

export type SearchApi = Pick<JellyfinApiClient, 'getItems' | 'getPersons' | 'getStudios'>;

export type SearchStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'error';
export type SuggestionsStatus = 'idle' | 'loading' | 'ready' | 'error';
export type SearchMode = 'initial' | 'results';

export interface CreateSearchStoreOptions {
	readonly client: SearchApi | null;
	readonly userId: string | null;
	readonly parentId?: string | null;
	readonly collectionType?: string | null;
	readonly initialQuery?: string;
	readonly debounceMs?: number;
	readonly timer?: SearchTimer;
}

function isAbortError(error: unknown): boolean {
	if (typeof error !== 'object' || error === null) return false;
	const kind = (error as { kind?: unknown }).kind;
	return kind === 'aborted';
}

export class SearchStore {
	readonly #client: SearchApi | null;
	readonly #userId: string | null;
	readonly #parentId: string | null;
	readonly #collectionType: string | null;
	readonly #debounceMs: number;
	readonly #timer: SearchTimer;

	#query = $state('');
	#term = $state('');
	#sections = $state.raw<SearchSection[]>([]);
	#status = $state.raw<SearchStatus>('idle');
	#error = $state.raw<unknown>(null);

	#suggestions = $state.raw<BaseItemDto[]>([]);
	#suggestionsStatus = $state.raw<SuggestionsStatus>('idle');
	#suggestionsError = $state.raw<unknown>(null);
	#suggestionsRequested = false;

	#timerHandle: unknown = undefined;
	#controller: AbortController | null = null;
	#generation = 0;
	#lastTerm = '';
	#destroyed = false;

	constructor(options: CreateSearchStoreOptions) {
		this.#client = options.client;
		this.#userId = options.userId;
		this.#parentId = options.parentId ?? null;
		this.#collectionType = options.collectionType ?? null;
		this.#debounceMs = options.debounceMs ?? SEARCH_DEBOUNCE_MS;
		this.#timer = options.timer ?? defaultSearchTimer;
		this.#query = options.initialQuery ?? '';
		// L'URL porte déjà un terme : l'écran démarre en mode résultats, sans
		// afficher les suggestions le temps d'un rendu.
		this.#term = this.#query.trim();
	}

	get query(): string {
		return this.#query;
	}

	/** Terme effectivement recherché (après debounce et `trim`). */
	get term(): string {
		return this.#term;
	}

	get mode(): SearchMode {
		return this.#term.length === 0 ? 'initial' : 'results';
	}

	get status(): SearchStatus {
		return this.#status;
	}

	get error(): unknown {
		return this.#error;
	}

	get sections(): readonly SearchSection[] {
		return this.#sections;
	}

	get suggestions(): readonly BaseItemDto[] {
		return this.#suggestions;
	}

	get suggestionsStatus(): SuggestionsStatus {
		return this.#suggestionsStatus;
	}

	get suggestionsError(): unknown {
		return this.#suggestionsError;
	}

	/** Démarrage de l'écran : suggestions, ou recherche immédiate si l'URL porte `query`. */
	load(): void {
		const initial = this.#query.trim();
		if (initial.length === 0) {
			void this.#loadSuggestions();
			return;
		}

		this.#term = initial;
		void this.#runSearch(initial);
	}

	/** Met à jour le champ ; le terme est débouncé, un terme vide repart des suggestions. */
	setQuery(value: string): void {
		if (value === this.#query) return;
		this.#query = value;
		this.#schedule();
	}

	/** Relance la recherche en cours (ou les suggestions) sans attendre le debounce. */
	async retry(): Promise<void> {
		if (this.#term.length > 0) {
			this.#lastTerm = '';
			await this.#runSearch(this.#term);
			return;
		}

		await this.#loadSuggestions(true);
	}

	async retrySuggestions(): Promise<void> {
		await this.#loadSuggestions(true);
	}

	destroy(): void {
		this.#destroyed = true;
		this.#cancelTimer();
		this.#abortSearch();
	}

	#schedule(): void {
		this.#cancelTimer();

		const trimmed = this.#query.trim();
		if (trimmed.length === 0) {
			this.#resetToInitial();
			return;
		}

		this.#timerHandle = this.#timer.set(() => {
			this.#timerHandle = undefined;
			const term = this.#query.trim();
			if (term.length === 0) {
				this.#resetToInitial();
				return;
			}
			// Un second palier sur le même terme ne doit pas relancer les requêtes.
			if (term === this.#lastTerm && this.#status === 'ready') return;
			void this.#runSearch(term);
		}, this.#debounceMs);
	}

	#cancelTimer(): void {
		if (this.#timerHandle === undefined) return;
		this.#timer.clear(this.#timerHandle);
		this.#timerHandle = undefined;
	}

	#abortSearch(): void {
		this.#controller?.abort();
		this.#controller = null;
	}

	#resetToInitial(): void {
		this.#cancelTimer();
		this.#abortSearch();
		this.#generation += 1;
		this.#term = '';
		this.#lastTerm = '';
		this.#sections = [];
		this.#status = 'idle';
		this.#error = null;

		if (!this.#suggestionsRequested) void this.#loadSuggestions();
	}

	async #loadSuggestions(force = false): Promise<void> {
		if (this.#destroyed) return;
		if (!force && (this.#suggestionsRequested || this.#suggestionsStatus === 'loading')) return;

		const client = this.#client;
		const userId = this.#userId;

		if (!client || !userId) {
			this.#suggestionsStatus = 'error';
			this.#suggestionsError = null;
			this.#suggestionsRequested = true;
			return;
		}

		this.#suggestionsRequested = true;
		this.#suggestionsStatus = 'loading';
		this.#suggestionsError = null;

		try {
			const result = await client.getItems(buildSuggestionsRequest(userId, this.#parentId));
			if (this.#destroyed) return;
			this.#suggestions = result.Items ?? [];
			this.#suggestionsStatus = 'ready';
		} catch (caught) {
			if (this.#destroyed) return;
			this.#suggestionsStatus = 'error';
			this.#suggestionsError = caught;
		}
	}

	async #runSearch(term: string): Promise<void> {
		const client = this.#client;
		const userId = this.#userId;

		this.#cancelTimer();

		if (!client || !userId) {
			this.#term = term;
			this.#status = 'error';
			this.#error = null;
			return;
		}

		this.#abortSearch();
		const controller = new AbortController();
		this.#controller = controller;
		const generation = ++this.#generation;

		this.#term = term;
		this.#lastTerm = term;
		this.#status = 'loading';
		this.#error = null;

		const context = { userId, searchTerm: term, parentId: this.#parentId };
		const itemTypes = itemTypesForCollectionType(this.#collectionType);
		const peopleEnabled = searchPeopleEnabled(this.#collectionType);
		const videosEnabled = searchVideosEnabled(this.#collectionType);
		const signal = controller.signal;

		try {
			const [main, artists, people, studios, videos] = await Promise.all([
				client.getItems(buildMainSearchRequest(context, itemTypes), { signal }),
				peopleEnabled ? client.getPersons(buildArtistSearchRequest(context), { signal }) : null,
				peopleEnabled ? client.getPersons(buildPeopleSearchRequest(context), { signal }) : null,
				peopleEnabled ? client.getStudios(buildStudioSearchRequest(context), { signal }) : null,
				videosEnabled ? client.getItems(buildVideoSearchRequest(context), { signal }) : null
			]);

			if (generation !== this.#generation || controller.signal.aborted) return;

			const sections = assembleSections({ main, artists, people, studios, videos, itemTypes });
			this.#sections = sections;
			this.#status = sections.length === 0 ? 'empty' : 'ready';
		} catch (caught) {
			if (generation !== this.#generation || controller.signal.aborted || isAbortError(caught)) {
				return;
			}
			this.#status = 'error';
			this.#error = caught;
		}
	}
}

export function createSearchStore(options: CreateSearchStoreOptions): SearchStore {
	return new SearchStore(options);
}

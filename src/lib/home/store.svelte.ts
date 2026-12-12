/**
 * État de l'accueil : vues de l'utilisateur puis chargement progressif de chaque
 * section, indépendamment les unes des autres.
 *
 * Une section en erreur n'empêche ni l'affichage ni le chargement des autres ;
 * une section vide est simplement sans éléments (la page la masque).
 */
import type { BaseItemDto, JellyfinApiClient } from '../api/index.js';
import { prefs } from '../prefs/index.js';
import type { LayoutMode } from '../layout/detect.js';
import {
	latestRequest,
	nextUpRequest,
	resolveHomeSections,
	resumeRequest,
	type HomeSectionSpec,
	type SectionPrefs
} from './sections.js';

export type HomeApi = Pick<
	JellyfinApiClient,
	'getViews' | 'getResumeItems' | 'getNextUp' | 'getLatestMedia'
>;

export type HomePageStatus = 'idle' | 'loading' | 'ready' | 'error' | 'empty';
export type HomeSectionStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface HomeSectionState {
	/** Clé stable de rendu (`rang:identifiant`). */
	readonly key: string;
	readonly spec: HomeSectionSpec;
	readonly status: HomeSectionStatus;
	readonly items: readonly BaseItemDto[];
	readonly error: unknown;
}

export interface CreateHomeStoreOptions {
	readonly client: HomeApi | null;
	readonly userId: string | null;
	readonly prefs: SectionPrefs;
	readonly layout?: LayoutMode;
	readonly latestItemsExcludes?: readonly string[];
	readonly now?: () => Date;
}

function withStatus(
	sections: readonly HomeSectionState[],
	index: number,
	patch: Partial<Omit<HomeSectionState, 'key' | 'spec'>>
): HomeSectionState[] {
	return sections.map((section, current) =>
		current === index ? { ...section, ...patch } : section
	);
}

export class HomeStore {
	readonly #client: HomeApi | null;
	readonly #userId: string | null;
	readonly #prefs: SectionPrefs;
	readonly #layout: LayoutMode | undefined;
	readonly #latestItemsExcludes: readonly string[];
	readonly #now: () => Date;

	#status = $state.raw<HomePageStatus>('idle');
	#error = $state.raw<unknown>(null);
	#views = $state.raw<BaseItemDto[]>([]);
	#sections = $state.raw<HomeSectionState[]>([]);
	#loadPromise: Promise<void> | null = null;

	constructor(options: CreateHomeStoreOptions) {
		this.#client = options.client;
		this.#userId = options.userId;
		this.#prefs = options.prefs;
		this.#layout = options.layout;
		this.#latestItemsExcludes = options.latestItemsExcludes ?? [];
		// Horloge injectable, jamais un état réactif.
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		this.#now = options.now ?? (() => new Date());
	}

	get status(): HomePageStatus {
		return this.#status;
	}

	get error(): unknown {
		return this.#error;
	}

	get sections(): readonly HomeSectionState[] {
		return this.#sections;
	}

	get views(): readonly BaseItemDto[] {
		return this.#views;
	}

	/**
	 * Item du billboard : la première reprise sinon le dernier film ajouté.
	 * L'ordre des sections suit les préférences de l'utilisateur ; on ne retient
	 * que des items réellement chargés (jamais un placeholder).
	 */
	get billboard(): BaseItemDto | null {
		const firstOf = (section: HomeSectionState | undefined): BaseItemDto | null =>
			section && section.status === 'ready' ? (section.items[0] ?? null) : null;

		const resume = this.#sections.find(
			(section) =>
				section.spec.kind === 'resume' &&
				section.spec.mediaType === 'Video' &&
				section.status === 'ready' &&
				section.items.length > 0
		);
		if (resume) return resume.items[0] ?? null;

		const latestMovies = this.#sections.find(
			(section) =>
				section.spec.kind === 'latest' &&
				section.spec.view.CollectionType === 'movies' &&
				section.status === 'ready' &&
				section.items.length > 0
		);

		return firstOf(latestMovies);
	}

	get isLoading(): boolean {
		return this.#status === 'loading';
	}

	/** Charge les vues puis toutes les sections en parallèle. Ne jette jamais. */
	async load(): Promise<void> {
		if (this.#loadPromise) return this.#loadPromise;
		this.#loadPromise = this.#load().finally(() => {
			this.#loadPromise = null;
		});
		return this.#loadPromise;
	}

	/** Relance uniquement la section identifiée (bouton « Réessayer »). */
	async retry(key: string): Promise<void> {
		const index = this.#sections.findIndex((section) => section.key === key);
		if (index < 0) return;

		await this.#loadSection(index);
	}

	async #load(): Promise<void> {
		const client = this.#client;
		const userId = this.#userId;

		if (!client || !userId) {
			this.#status = 'error';
			this.#error = null;
			this.#sections = [];
			return;
		}

		this.#status = 'loading';
		this.#error = null;
		this.#sections = [];

		let views: BaseItemDto[];
		try {
			const result = await client.getViews({ userId });
			views = result.Items ?? [];
		} catch (caught) {
			this.#status = 'error';
			this.#error = caught;
			return;
		}

		if (views.length === 0) {
			this.#status = 'empty';
			this.#views = [];
			return;
		}

		this.#views = views;

		// L'exclusion des bibliothèques dans « derniers ajouts » vient de la
		// configuration utilisateur du serveur (`LatestItemsExcludes`). Le prop
		// explicite garde la priorité (tests, TV) ; sinon on relit la préférence
		// hydratée depuis `/Users/{id}` avant le chargement.
		const excludes =
			this.#latestItemsExcludes.length > 0
				? this.#latestItemsExcludes
				: this.#prefs.get(prefs.latestItemsExcludes);
		const specs = resolveHomeSections({
			prefs: this.#prefs,
			views,
			layout: this.#layout,
			latestItemsExcludes: excludes
		});

		this.#sections = specs.map((spec, index) => ({
			key: `${index}:${spec.id}`,
			spec,
			status: 'idle',
			items: [],
			error: null
		}));

		// Chaque section démarre sans attendre les autres ; `Promise.all` ne sert
		// qu'à savoir quand la page est complète.
		await Promise.all(specs.map((_, index) => this.#loadSection(index)));

		this.#status = 'ready';
	}

	async #loadSection(index: number): Promise<void> {
		const client = this.#client;
		const section = this.#sections[index];
		if (!client || !section || !this.#userId) return;

		this.#sections = withStatus(this.#sections, index, {
			status: 'loading',
			error: null
		});

		try {
			const items = await this.#fetchSection(client, section.spec);
			this.#sections = withStatus(this.#sections, index, {
				status: 'ready',
				items
			});
		} catch (caught) {
			this.#sections = withStatus(this.#sections, index, {
				status: 'error',
				error: caught
			});
		}
	}

	async #fetchSection(client: HomeApi, spec: HomeSectionSpec): Promise<BaseItemDto[]> {
		const userId = this.#userId as string;

		switch (spec.kind) {
			case 'libraryTiles':
			case 'libraryButtons':
				// Les vues sont déjà chargées : la section les réutilise sans requête.
				return this.#views;
			case 'resume': {
				const result = await client.getResumeItems(resumeRequest(userId, spec.mediaType));
				return result.Items ?? [];
			}
			case 'nextUp': {
				const result = await client.getNextUp(
					nextUpRequest(userId, {
						now: this.#now(),
						maxDays: this.#readNumber(prefs.maxDaysForNextUp),
						enableRewatching: this.#readBoolean(prefs.enableRewatchingInNextUp)
					})
				);
				return result.Items ?? [];
			}
			case 'latest':
				return client.getLatestMedia(latestRequest(userId, spec.view));
		}
	}

	#readNumber(pref: typeof prefs.maxDaysForNextUp): number {
		return this.#prefs.get(pref);
	}

	#readBoolean(pref: typeof prefs.enableRewatchingInNextUp): boolean {
		return this.#prefs.get(pref);
	}
}

export function createHomeStore(options: CreateHomeStoreOptions): HomeStore {
	return new HomeStore(options);
}

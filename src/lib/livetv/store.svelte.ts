/**
 * État de l'écran `#/livetv`.
 *
 * Chargement en trois temps, comme la référence (`src/components/guide/guide.js`) :
 *
 * 1. `GET /LiveTv/GuideInfo` et `GET /LiveTv/Channels` en parallèle ;
 * 2. si aucune chaîne n'est configurée, l'écran s'arrête en `empty` — aucune
 *    requête de programmes n'est envoyée (serveur sans tuner) ;
 * 3. sinon les programmes de la journée sélectionnée sont chargés avec les
 *    bornes exactes du guide (voir `window.ts`).
 *
 * Invariants :
 * - une seule génération à la fois : changer de jour annule la requête
 *   précédente et une réponse obsolète ne remplace jamais l'état courant ;
 * - `GuideInfo` indisponible n'est pas une erreur : les jours retombent sur
 *   aujourd'hui + 7 jours ;
 * - aucune boucle ni polling : seuls `load()`, `selectDate()` et `refresh()`
 *   déclenchent des requêtes.
 */
import type { BaseItemDto, GuideInfo, JellyfinApiClient } from '../api/index.js';
import {
	buildRecommendedProgramsRequest,
	buildUpcomingProgramsRequest,
	SUGGESTION_SECTIONS,
	type SuggestionSectionKey
} from './suggestions.js';
import {
	buildChannelsRequest,
	buildGuideProgramsRequest,
	currentProgram,
	guideDays,
	guideWindow,
	isSameDay,
	nextProgram,
	normalizeGuideStart
} from './window.js';

export type LiveTvApi = Pick<
	JellyfinApiClient,
	'getLiveTvChannels' | 'getLiveTvPrograms' | 'getLiveTvGuideInfo' | 'getLiveTvRecommendedPrograms'
>;

export type LiveTvStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'error';
export type LiveTvProgramsStatus = 'idle' | 'loading' | 'ready' | 'error';
export type SuggestionStatus = 'idle' | 'loading' | 'ready' | 'error';

/** Une section de l'onglet « Programmes » et son état indépendant. */
export interface SuggestionSectionState {
	readonly key: SuggestionSectionKey;
	readonly status: SuggestionStatus;
	readonly items: readonly BaseItemDto[];
	readonly error: unknown;
}

function emptySections(): SuggestionSectionState[] {
	return SUGGESTION_SECTIONS.map((section) => ({
		key: section.key,
		status: 'idle',
		items: [],
		error: null
	}));
}

export interface LiveTvChannelEntry {
	readonly channel: BaseItemDto;
	readonly current: BaseItemDto | null;
	readonly next: BaseItemDto | null;
}

export interface CreateLiveTvStoreOptions {
	readonly client?: LiveTvApi | null;
	readonly userId?: string | null;
	/** Horloge injectable en test ; `Date.now` sinon. */
	readonly now?: () => number;
	/**
	 * Nombre d'éléments par section (`getLimit()` de la référence : 9 desktop,
	 * 24 mobile). Fixé par l'écran, qui connaît son palier de largeur.
	 */
	readonly suggestionsLimit?: number;
}

function isAbortError(error: unknown): boolean {
	if (typeof error !== 'object' || error === null) return false;
	return (error as { kind?: unknown }).kind === 'aborted';
}

/** Dates fraîches hors état réactif : l'état ne stocke que des timestamps. */
function dateFrom(timestamp: number): Date {
	return new Date(timestamp);
}

export class LiveTvStore {
	readonly #client: LiveTvApi | null;
	readonly #userId: string | null;
	readonly #now: () => number;
	readonly #suggestionsLimit: number;

	#status = $state.raw<LiveTvStatus>('idle');
	#error = $state.raw<unknown>(null);
	#channels = $state.raw<BaseItemDto[]>([]);
	#guideInfo = $state.raw<GuideInfo | null>(null);
	#suggestions = $state.raw<SuggestionSectionState[]>(emptySections());
	#programs = $state.raw<BaseItemDto[]>([]);
	#programsStatus = $state.raw<LiveTvProgramsStatus>('idle');
	#programsError = $state.raw<unknown>(null);
	#selectedDate = $state.raw(0);
	#windowStart = $state.raw(0);

	#controller: AbortController | null = null;
	/**
	 * Cycle de vie propre aux sections d'accueil : changer de jour dans le guide
	 * annule `#controller`, mais pas ces requêtes (elles ne dépendent pas de la
	 * date). Sans ça, un changement de jour pendant leur vol laisserait les
	 * sections en squelette pour toujours.
	 */
	#suggestionsController: AbortController | null = null;
	#generation = 0;
	#programIndexSource: readonly BaseItemDto[] | null = null;
	#programIndex: Record<string, BaseItemDto[]> = Object.create(null);

	constructor(options: CreateLiveTvStoreOptions = {}) {
		this.#client = options.client ?? null;
		this.#userId = options.userId ?? null;
		this.#now = options.now ?? (() => Date.now());
		this.#suggestionsLimit = options.suggestionsLimit ?? 9;

		const today = normalizeGuideStart(dateFrom(this.#now()));
		this.#selectedDate = today.getTime();
		this.#windowStart = today.getTime();
	}

	get status(): LiveTvStatus {
		return this.#status;
	}

	get error(): unknown {
		return this.#error;
	}

	get channels(): readonly BaseItemDto[] {
		return this.#channels;
	}

	get guideInfo(): GuideInfo | null {
		return this.#guideInfo;
	}

	/** Sections de l'onglet « Programmes » (état par section, en parallèle). */
	get suggestions(): readonly SuggestionSectionState[] {
		return this.#suggestions;
	}

	get programs(): readonly BaseItemDto[] {
		return this.#programs;
	}

	get programsStatus(): LiveTvProgramsStatus {
		return this.#programsStatus;
	}

	get programsError(): unknown {
		return this.#programsError;
	}

	get selectedDate(): Date {
		return dateFrom(this.#selectedDate);
	}

	get windowStart(): Date {
		return dateFrom(this.#windowStart);
	}

	get window(): ReturnType<typeof guideWindow> {
		return guideWindow(dateFrom(this.#windowStart));
	}

	get days(): Date[] {
		return guideDays(this.#guideInfo, dateFrom(this.#now()));
	}

	get hasChannels(): boolean {
		return this.#channels.length > 0;
	}

	nowMs(): number {
		return this.#now();
	}

	/** Programme en cours et suivant de chaque chaîne, à l'instant courant. */
	get entries(): LiveTvChannelEntry[] {
		const now = this.#now();
		return this.#channels.map((channel) => {
			const programs = this.#channelPrograms(channel.Id ?? '');
			return {
				channel,
				current: currentProgram(programs, now),
				next: nextProgram(programs, now)
			};
		});
	}

	/** Programmes triés d'une chaîne (grille du guide). */
	programsFor(channelId: string): BaseItemDto[] {
		return this.#channelPrograms(channelId);
	}

	/**
	 * Index par chaîne construit une fois par réponse : le guide interroge une
	 * ligne par chaîne, un filtrage O(P) par ligne serait quadratique avec 500
	 * chaînes (`guide.js:263`).
	 */
	#channelPrograms(channelId: string): BaseItemDto[] {
		if (this.#programIndexSource !== this.#programs) {
			const byChannel: Record<string, BaseItemDto[]> = Object.create(null);
			for (const program of this.#programs) {
				const key = program.ChannelId;
				if (!key) continue;
				if (byChannel[key]) byChannel[key].push(program);
				else byChannel[key] = [program];
			}
			for (const list of Object.values(byChannel)) {
				list.sort((left, right) => Date.parse(left.StartDate ?? '') - Date.parse(right.StartDate ?? ''));
			}
			this.#programIndexSource = this.#programs;
			this.#programIndex = byChannel;
		}

		return this.#programIndex[channelId] ?? [];
	}

	isSelectedDay(date: Date): boolean {
		return isSameDay(date, dateFrom(this.#selectedDate));
	}

	/** Charge les chaînes, le guide et la journée à l'instant présent. */
	async load(): Promise<void> {
		const client = this.#client;
		const userId = this.#userId;

		if (!client || !userId) {
			this.#status = 'error';
			this.#error = new Error('Session indisponible pour Live TV.');
			return;
		}

		const generation = ++this.#generation;
		this.#controller?.abort();
		const controller = new AbortController();
		this.#controller = controller;

		this.#suggestionsController?.abort();
		const suggestionsController = new AbortController();
		this.#suggestionsController = suggestionsController;

		this.#status = 'loading';
		this.#error = null;
		this.#programs = [];
		this.#programsStatus = 'idle';
		this.#programsError = null;
		this.#suggestions = emptySections();

		try {
			// GuideInfo tolérant : son échec ne bloque pas les chaînes.
			const guidePromise = client
				.getLiveTvGuideInfo({ signal: controller.signal })
				.catch(() => null);
			const channelsPromise = client.getLiveTvChannels(buildChannelsRequest(userId), {
				signal: controller.signal
			});

			const [guideInfo, channelsResult] = await Promise.all([guidePromise, channelsPromise]);
			if (generation !== this.#generation) return;

			this.#guideInfo = guideInfo;
			this.#channels = channelsResult.Items ?? [];
			this.#selectedDate = this.#initialDate();
			this.#windowStart = this.#selectedDate;

			if (this.#channels.length === 0) {
				this.#status = 'empty';
				this.#programsStatus = 'idle';
				return;
			}

			// Les sections d'accueil et le guide sont indépendants : on n'attend
			// pas l'un pour afficher l'autre, et un échec de section ne bloque
			// pas la page (l'état est porté par la section).
			this.#status = 'ready';
			await Promise.all([
				this.#loadSuggestions(suggestionsController.signal),
				this.#loadPrograms(controller.signal, generation)
			]);
		} catch (error) {
			if (generation !== this.#generation || isAbortError(error)) return;
			this.#status = 'error';
			this.#error = error;
		}
	}

	/** Change de journée dans le guide et recharge uniquement les programmes. */
	async selectDate(date: Date): Promise<void> {
		const client = this.#client;
		const userId = this.#userId;
		if (!client || !userId || this.#channels.length === 0) return;

		const generation = ++this.#generation;
		this.#controller?.abort();
		const controller = new AbortController();
		this.#controller = controller;

		this.#selectedDate = normalizeGuideStart(date).getTime();
		this.#windowStart = this.#selectedDate;
		this.#programsError = null;

		try {
			await this.#loadPrograms(controller.signal, generation);
		} catch (error) {
			if (generation !== this.#generation || isAbortError(error)) return;
			this.#programsStatus = 'error';
			this.#programsError = error;
		}
	}

	/** Recharge chaînes et programmes (bouton Actualiser). */
	refresh(): Promise<void> {
		return this.load();
	}

	retry(): Promise<void> {
		return this.load();
	}

	destroy(): void {
		this.#generation += 1;
		this.#controller?.abort();
		this.#controller = null;
		this.#suggestionsController?.abort();
		this.#suggestionsController = null;
	}

	#initialDate(): number {
		const days = guideDays(this.#guideInfo, dateFrom(this.#now()));
		const today = normalizeGuideStart(dateFrom(this.#now()));
		const first = days[0];
		if (first && today < first) return normalizeGuideStart(first).getTime();
		// Un guide périmé ne doit pas ouvrir une journée passée : on reste sur aujourd'hui.
		return today.getTime();
	}

	async #loadPrograms(signal: AbortSignal, generation: number): Promise<void> {
		const client = this.#client;
		const userId = this.#userId;
		if (!client || !userId) return;

		this.#programsStatus = 'loading';
		this.#programsError = null;

		try {
			const result = await client.getLiveTvPrograms(
				buildGuideProgramsRequest({
					userId,
					channelIds: this.#channels.flatMap((channel) => (channel.Id ? [channel.Id] : [])),
					start: dateFrom(this.#selectedDate)
				}),
				{ signal }
			);
			if (generation !== this.#generation) return;

			this.#programs = result.Items ?? [];
			this.#programsStatus = 'ready';
		} catch (error) {
			if (generation !== this.#generation || isAbortError(error)) return;
			this.#programsStatus = 'error';
			this.#programsError = error;
		}
	}

	/**
	 * Charge les six sections de l'onglet « Programmes ». Une requête par
	 * section, en parallèle ; chaque section porte son propre état pour qu'un
	 * filtre vide ou en erreur n'efface pas les autres.
	 */
	async #loadSuggestions(signal: AbortSignal): Promise<void> {
		const client = this.#client;
		const userId = this.#userId;
		if (!client || !userId) return;

		const limit = this.#suggestionsLimit;
		this.#suggestions = SUGGESTION_SECTIONS.map((section) => ({
			key: section.key,
			status: 'loading',
			items: [],
			error: null
		}));

		const results = await Promise.all(
			SUGGESTION_SECTIONS.map(async (section): Promise<Omit<SuggestionSectionState, 'key'>> => {
				try {
					const result =
						section.key === 'onnow'
							? await client.getLiveTvRecommendedPrograms(
									buildRecommendedProgramsRequest(userId, limit),
									{ signal }
								)
							: await client.getLiveTvPrograms(
									buildUpcomingProgramsRequest(userId, section.key, limit),
									{ signal }
								);
					return { status: 'ready', items: result.Items ?? [], error: null };
				} catch (error) {
					if (isAbortError(error)) return { status: 'loading', items: [], error: null };
					return { status: 'error', items: [], error };
				}
			})
		);

		if (signal.aborted) return;

		this.#suggestions = SUGGESTION_SECTIONS.map((section, index) => ({
			key: section.key,
			...results[index]!
		}));
	}
}

export function createLiveTvStore(options: CreateLiveTvStoreOptions = {}): LiveTvStore {
	return new LiveTvStore(options);
}

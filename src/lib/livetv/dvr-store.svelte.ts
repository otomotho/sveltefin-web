/**
 * État des trois onglets DVR de `#/livetv`.
 *
 * Un état indépendant par collection (chargement, erreur, items), comme
 * `livetvsuggested.js` qui ne charge un onglet qu'à son activation et rafraîchit
 * au plus toutes les 5 minutes : ici le chargement est paresseux (à la première
 * activation) et forcé après une action ou par le bouton Actualiser.
 *
 * Les actions reprennent les enchaînements de la référence :
 * - créer un minuteur : `GET /LiveTv/Timers/Defaults?programId=` puis
 *   `POST /LiveTv/Timers` avec l'objet renvoyé (`recordinghelper.js:82-95`) ;
 * - créer une série : mêmes defaults puis `POST /LiveTv/SeriesTimers` ;
 * - annuler : `DELETE /LiveTv/Timers/{id}` ou `DELETE /LiveTv/SeriesTimers/{id}` ;
 * - supprimer un enregistrement : `DELETE /Items/{id}` (`deleteHelper.js`).
 */
import type {
	BaseItemDto,
	JellyfinApiClient,
	SeriesTimerInfoDto,
	TimerInfoDto
} from '../api/index.js';
import {
	buildRecordingsRequest,
	buildSeriesTimersRequest,
	buildTimersRequest
} from './dvr.js';

export type DvrApi = Pick<
	JellyfinApiClient,
	| 'getLiveTvRecordings'
	| 'getLiveTvTimers'
	| 'getLiveTvSeriesTimers'
	| 'createLiveTvTimer'
	| 'createLiveTvSeriesTimer'
	| 'cancelLiveTvTimer'
	| 'cancelLiveTvSeriesTimer'
	| 'getNewLiveTvTimerDefaults'
	| 'getLiveTvProgram'
	| 'deleteItem'
>;

export type DvrStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface DvrStoreOptions {
	readonly client?: DvrApi | null;
	readonly userId?: string | null;
}

function isAbortError(error: unknown): boolean {
	if (typeof error !== 'object' || error === null) return false;
	return (error as { kind?: unknown }).kind === 'aborted';
}

export class DvrStore {
	readonly #client: DvrApi | null;
	readonly #userId: string | null;

	#recordings = $state.raw<BaseItemDto[]>([]);
	#recordingsStatus = $state.raw<DvrStatus>('idle');
	#recordingsError = $state.raw<unknown>(null);

	#timers = $state.raw<TimerInfoDto[]>([]);
	#timersStatus = $state.raw<DvrStatus>('idle');
	#timersError = $state.raw<unknown>(null);

	#seriesTimers = $state.raw<SeriesTimerInfoDto[]>([]);
	#seriesTimersStatus = $state.raw<DvrStatus>('idle');
	#seriesTimersError = $state.raw<unknown>(null);

	#recordingsController: AbortController | null = null;
	#timersController: AbortController | null = null;
	#seriesTimersController: AbortController | null = null;
	#destroyed = false;

	constructor(options: DvrStoreOptions = {}) {
		this.#client = options.client ?? null;
		this.#userId = options.userId ?? null;
	}

	get recordings(): readonly BaseItemDto[] {
		return this.#recordings;
	}

	get recordingsStatus(): DvrStatus {
		return this.#recordingsStatus;
	}

	get recordingsError(): unknown {
		return this.#recordingsError;
	}

	get timers(): readonly TimerInfoDto[] {
		return this.#timers;
	}

	get timersStatus(): DvrStatus {
		return this.#timersStatus;
	}

	get timersError(): unknown {
		return this.#timersError;
	}

	get seriesTimers(): readonly SeriesTimerInfoDto[] {
		return this.#seriesTimers;
	}

	get seriesTimersStatus(): DvrStatus {
		return this.#seriesTimersStatus;
	}

	get seriesTimersError(): unknown {
		return this.#seriesTimersError;
	}

	async loadRecordings(force = false): Promise<void> {
		if (this.#destroyed) return;
		if (!force && (this.#recordingsStatus === 'loading' || this.#recordingsStatus === 'ready')) {
			return;
		}
		const client = this.#client;
		const userId = this.#userId;
		if (!client || !userId) {
			this.#recordingsStatus = 'error';
			this.#recordingsError = new Error('Session indisponible pour Live TV.');
			return;
		}

		this.#recordingsController?.abort();
		const controller = new AbortController();
		this.#recordingsController = controller;
		this.#recordingsStatus = 'loading';
		this.#recordingsError = null;

		try {
			const result = await client.getLiveTvRecordings(buildRecordingsRequest(userId), {
				signal: controller.signal
			});
			if (controller.signal.aborted || this.#destroyed) return;
			this.#recordings = result.Items ?? [];
			this.#recordingsStatus = 'ready';
		} catch (error) {
			if (controller.signal.aborted || this.#destroyed || isAbortError(error)) return;
			this.#recordingsStatus = 'error';
			this.#recordingsError = error;
		}
	}

	async loadTimers(force = false): Promise<void> {
		if (this.#destroyed) return;
		if (!force && (this.#timersStatus === 'loading' || this.#timersStatus === 'ready')) return;
		const client = this.#client;
		if (!client) {
			this.#timersStatus = 'error';
			this.#timersError = new Error('Session indisponible pour Live TV.');
			return;
		}

		this.#timersController?.abort();
		const controller = new AbortController();
		this.#timersController = controller;
		this.#timersStatus = 'loading';
		this.#timersError = null;

		try {
			const result = await client.getLiveTvTimers(buildTimersRequest(), {
				signal: controller.signal
			});
			if (controller.signal.aborted || this.#destroyed) return;
			this.#timers = result.Items ?? [];
			this.#timersStatus = 'ready';
		} catch (error) {
			if (controller.signal.aborted || this.#destroyed || isAbortError(error)) return;
			this.#timersStatus = 'error';
			this.#timersError = error;
		}
	}

	async loadSeriesTimers(force = false): Promise<void> {
		if (this.#destroyed) return;
		if (
			!force &&
			(this.#seriesTimersStatus === 'loading' || this.#seriesTimersStatus === 'ready')
		) {
			return;
		}
		const client = this.#client;
		if (!client) {
			this.#seriesTimersStatus = 'error';
			this.#seriesTimersError = new Error('Session indisponible pour Live TV.');
			return;
		}

		this.#seriesTimersController?.abort();
		const controller = new AbortController();
		this.#seriesTimersController = controller;
		this.#seriesTimersStatus = 'loading';
		this.#seriesTimersError = null;

		try {
			const result = await client.getLiveTvSeriesTimers(buildSeriesTimersRequest(), {
				signal: controller.signal
			});
			if (controller.signal.aborted || this.#destroyed) return;
			this.#seriesTimers = result.Items ?? [];
			this.#seriesTimersStatus = 'ready';
		} catch (error) {
			if (controller.signal.aborted || this.#destroyed || isAbortError(error)) return;
			this.#seriesTimersStatus = 'error';
			this.#seriesTimersError = error;
		}
	}

	/** `GET /LiveTv/Programs/{id}` : porte `TimerId`, `Status` et `SeriesTimerId`. */
	async getProgram(programId: string): Promise<BaseItemDto | null> {
		const client = this.#client;
		const userId = this.#userId;
		if (!client || !userId) return null;
		return client.getLiveTvProgram(programId, { userId });
	}

	/** Programme un enregistrement ponctuel (defaults puis `POST /LiveTv/Timers`). */
	async createTimerForProgram(programId: string): Promise<void> {
		const client = this.#requireClient();
		const defaults = await client.getNewLiveTvTimerDefaults({ programId });
		// La référence passe l'objet `TimerDefaults` (un `SeriesTimerInfoDto`)
		// directement à `createLiveTvTimer` : le serveur accepte la sur-ensemble.
		await client.createLiveTvTimer(defaults as TimerInfoDto);
		this.#timersStatus = 'idle';
	}

	/** Suit une série (`POST /LiveTv/SeriesTimers`) depuis un programme. */
	async createSeriesTimerForProgram(programId: string): Promise<void> {
		const client = this.#requireClient();
		const defaults = await client.getNewLiveTvTimerDefaults({ programId });
		await client.createLiveTvSeriesTimer(defaults);
		this.#seriesTimersStatus = 'idle';
	}

	async cancelTimer(timerId: string): Promise<void> {
		const client = this.#requireClient();
		await client.cancelLiveTvTimer(timerId);
		this.#timersStatus = 'idle';
		this.#seriesTimersStatus = 'idle';
	}

	async cancelSeriesTimer(timerId: string): Promise<void> {
		const client = this.#requireClient();
		await client.cancelLiveTvSeriesTimer(timerId);
		this.#seriesTimersStatus = 'idle';
		this.#timersStatus = 'idle';
		if (this.#recordingsStatus === 'ready') this.#recordingsStatus = 'idle';
	}

	async deleteRecording(recordingId: string): Promise<void> {
		const client = this.#requireClient();
		await client.deleteItem(recordingId);
		this.#recordingsStatus = 'idle';
	}

	destroy(): void {
		this.#destroyed = true;
		this.#recordingsController?.abort();
		this.#timersController?.abort();
		this.#seriesTimersController?.abort();
		this.#recordingsController = null;
		this.#timersController = null;
		this.#seriesTimersController = null;
	}

	#requireClient(): DvrApi {
		if (!this.#client) throw new Error('Session indisponible pour Live TV.');
		return this.#client;
	}
}

export function createDvrStore(options: DvrStoreOptions = {}): DvrStore {
	return new DvrStore(options);
}

/**
 * Reporting de lecture (#36) : le serveur doit voir exactement ce que voit
 * `jellyfin-web@6d967b1`.
 *
 * Référence (`src/components/playback/playbackmanager.js`) :
 * - `reportPlaybackStart` au démarrage, `reportPlaybackProgress` sur les
 *   événements et à intervalle régulier, `reportPlaybackStopped` avec
 *   `PositionTicks` à la fin (lignes 3411, 3592, 3806) ;
 * - **intervalle de 10 000 ms** : ligne 3372
 *   `player._progressInterval = setInterval(onPlayerProgressInterval.bind(player), 10000);` ;
 * - les événements natifs `timeupdate`, `pause`, `unpause`, `ended` sont reliés
 *   au même `sendProgressUpdate` (lignes 3682, 3687, 3692, 3592) ; un seek
 *   n'a pas d'événement dédié dans la référence — il est couvert par le
 *   `timeupdate` qui suit immédiatement. On envoie donc aussi un Progress sur
 *   `seeked`, avec `EventName: 'seek'`, pour que la nouvelle position arrive
 *   sans attendre les 10 s.
 *
 * Seuil « vu » : **c'est le serveur qui décide**, pas le client. Il marque
 * `Played` quand `PositionTicks / RunTimeTicks > MaxResumePct` (90 par défaut,
 * `ServerConfiguration.MaxResumePct`, `UserDataManager.UpdatePlayState`) ou à
 * moins d'une seconde de la fin. Le client se contente de rapporter fidèlement
 * la position, y compris sur `Progress` : à 95 %, le serveur marque l'item vu.
 */
import type {
	PlaybackProgressReport,
	PlaybackStartInfo,
	PlaybackStopInfo,
	PlayMethod
} from '../api/index.js';

/** Ticks Jellyfin (100 ns). */
const TICKS_PER_SECOND = 10_000_000;

/**
 * Même cadence que la référence : `playbackmanager.js:3372` (10 000 ms).
 * Le timer est un `setTimeout` récursif et non un `setInterval` : une requête
 * lente ne peut pas empiler les suivantes.
 */
export const PROGRESS_INTERVAL_MS = 10_000;

/**
 * `ServerConfiguration.MaxResumePct` par défaut : au-delà de ce pourcentage,
 * le serveur marque l'item vu. La comparaison est stricte (`>`), comme
 * `UserDataManager.UpdatePlayState` (Emby.Server.Implementations).
 */
export const PLAYED_THRESHOLD_PERCENT = 90;

export interface ProgressScheduler {
	set(callback: () => void, delayMs: number): unknown;
	clear(handle: unknown): void;
}

/** Ordonnanceur réel ; les tests injectent une horloge simulée. */
export const defaultProgressScheduler: ProgressScheduler = {
	set(callback, delayMs) {
		return globalThis.setTimeout(callback, delayMs);
	},
	clear(handle) {
		globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>);
	}
};

/** Sous-ensemble du client API utilisé par le reporting (injectable en test). */
export interface PlaybackReporterClient {
	reportPlaybackStart(info: PlaybackStartInfo): Promise<void>;
	reportPlaybackProgress(info: PlaybackProgressReport): Promise<void>;
	reportPlaybackStopped(info: PlaybackStopInfo): Promise<void>;
}

export interface PlaybackReporterOptions {
	readonly client: PlaybackReporterClient;
	readonly itemId: string;
	readonly mediaSourceId?: string | null;
	readonly playSessionId?: string | null;
	readonly playMethod?: PlayMethod;
	readonly runTimeTicks?: number | null;
	readonly scheduler?: ProgressScheduler;
	readonly intervalMs?: number;
	/** Horloge murale en ms, pour `PlaybackStartTimeTicks` comme la référence. */
	readonly now?: () => number;
	readonly onError?: (error: unknown) => void;
}

function clampTicks(ticks: number | null | undefined): number {
	if (ticks == null || !Number.isFinite(ticks) || ticks <= 0) return 0;
	return Math.round(ticks);
}

/** Secondes du média → ticks Jellyfin, jamais négatifs ni NaN. */
export function secondsToTicks(seconds: number | null | undefined): number {
	if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) return 0;
	return Math.round(seconds * TICKS_PER_SECOND);
}

/** Le serveur marque « vu » au-delà de 90 % ; utilitaire de documentation/tests. */
export function playedThresholdReached(
	positionTicks: number | null | undefined,
	runTimeTicks: number | null | undefined
): boolean {
	if (!runTimeTicks || runTimeTicks <= 0) return false;
	return clampTicks(positionTicks) / runTimeTicks > PLAYED_THRESHOLD_PERCENT / 100;
}

/**
 * État de reporting d'une lecture : démarre une fois, envoie les rapports sans
 * jamais bloquer ni faire échouer la lecture, et s'arrête définitivement sur
 * `Stopped` (aucune requête ensuite, y compris après le démontage du lecteur).
 */
export class PlaybackReporter {
	readonly #client: PlaybackReporterClient;
	readonly #itemId: string;
	#mediaSourceId: string | null;
	#playSessionId: string | null;
	#playMethod: PlayMethod | undefined;
	readonly #runTimeTicks: number | null;
	readonly #scheduler: ProgressScheduler;
	readonly #intervalMs: number;
	readonly #now: () => number;
	readonly #onError: (error: unknown) => void;

	#started = false;
	#stopped = false;
	#positionTicks = 0;
	#handle: unknown = null;

	constructor(options: PlaybackReporterOptions) {
		this.#client = options.client;
		this.#itemId = options.itemId;
		this.#mediaSourceId = options.mediaSourceId ?? null;
		this.#playSessionId = options.playSessionId ?? null;
		this.#playMethod = options.playMethod;
		this.#runTimeTicks = options.runTimeTicks ?? null;
		this.#scheduler = options.scheduler ?? defaultProgressScheduler;
		this.#intervalMs = options.intervalMs ?? PROGRESS_INTERVAL_MS;
		this.#now = options.now ?? (() => Date.now());
		this.#onError = options.onError ?? (() => undefined);
	}

	/** Vrai entre `start` et `stop` : les rapports sont acceptés. */
	get active(): boolean {
		return this.#started && !this.#stopped;
	}

	/** Vrai dès que `Playing` a été envoyé (même si l'envoi a échoué). */
	get started(): boolean {
		return this.#started;
	}

	get runTimeTicks(): number | null {
		return this.#runTimeTicks;
	}

	get positionTicks(): number {
		return this.#positionTicks;
	}

	/** Dernière position connue (alimentée par `timeupdate`, sans requête). */
	setPosition(positionTicks: number | null | undefined): void {
		this.#positionTicks = clampTicks(positionTicks);
	}

	/**
	 * Met à jour la cible du flux sans redémarrer la session : un changement de
	 * piste (#35) ré-ouvre le flux mais reste la même lecture pour le serveur.
	 */
	setStream(stream: {
		readonly mediaSourceId?: string | null;
		readonly playSessionId?: string | null;
		readonly playMethod?: PlayMethod;
	}): void {
		if (stream.mediaSourceId !== undefined) this.#mediaSourceId = stream.mediaSourceId;
		if (stream.playSessionId !== undefined) this.#playSessionId = stream.playSessionId;
		if (stream.playMethod !== undefined) this.#playMethod = stream.playMethod;
	}

	async start(positionTicks: number | null | undefined = 0): Promise<void> {
		if (this.#started || this.#stopped) return;

		this.#started = true;
		this.#positionTicks = clampTicks(positionTicks);

		const sending = this.#send('start', {
			...this.#base(),
			PlaybackStartTimeTicks: this.#now() * 10_000,
			IsPaused: false
		});

		// Comme la référence, le timer démarre sans attendre la réponse :
		// un `Stopped` arrivé entre-temps l'aura déjà coupé.
		if (!this.#stopped) this.#schedule();

		await sending;
	}

	async progress(
		positionTicks: number | null | undefined,
		eventName?: string
	): Promise<void> {
		if (!this.active) return;

		this.#positionTicks = clampTicks(positionTicks);

		const info: PlaybackProgressReport = {
			...this.#base(),
			EventName: eventName,
			IsPaused: eventName === 'pause'
		};

		await this.#send('progress', info);
	}

	/** Envoie `Stopped` une seule fois et coupe définitivement le timer. */
	async stop(positionTicks: number | null | undefined): Promise<void> {
		this.#clear();

		if (!this.#started || this.#stopped) return;

		this.#stopped = true;
		this.#positionTicks = clampTicks(positionTicks);

		await this.#send('stopped', this.#base());
	}

	#base(): PlaybackStartInfo {
		return {
			ItemId: this.#itemId,
			MediaSourceId: this.#mediaSourceId,
			PlaySessionId: this.#playSessionId,
			PositionTicks: this.#positionTicks,
			CanSeek: true,
			PlayMethod: this.#playMethod
		};
	}

	#schedule(): void {
		this.#clear();
		this.#handle = this.#scheduler.set(() => {
			this.#handle = null;
			if (!this.active) return;

			// Réarme immédiatement, comme `setInterval` : la cadence ne dépend
			// pas de la durée de la requête précédente.
			const position = this.#positionTicks;
			this.#schedule();
			void this.progress(position, 'timeupdate');
		}, this.#intervalMs);
	}

	#clear(): void {
		if (this.#handle != null) {
			this.#scheduler.clear(this.#handle);
			this.#handle = null;
		}
	}

	async #send(
		kind: 'start' | 'progress' | 'stopped',
		info: PlaybackStartInfo | PlaybackProgressReport | PlaybackStopInfo
	): Promise<void> {
		try {
			if (kind === 'start') {
				await this.#client.reportPlaybackStart(info as PlaybackStartInfo);
			} else if (kind === 'progress') {
				await this.#client.reportPlaybackProgress(info as PlaybackProgressReport);
			} else {
				await this.#client.reportPlaybackStopped(info as PlaybackStopInfo);
			}
		} catch (error) {
			// Un rapport perdu ne doit jamais interrompre la lecture.
			this.#onError(error);
		}
	}
}

export interface AttachPlaybackReportingOptions {
	/** Appelé après `Stopped`, quand la lecture est allée au bout (enchaînement). */
	readonly onEnded?: (() => void) | undefined;
	/**
	 * `false` quand le reporter appartient à la page et survit au lecteur
	 * (changement de piste #35) : le détachement transmet la position mais
	 * n'envoie pas `Stopped`, sinon la lecture serait coupée puis relancée.
	 */
	readonly stopOnDetach?: boolean;
}

function durationTicks(element: HTMLMediaElement, fallback: number): number {
	const duration = element.duration;
	if (Number.isFinite(duration) && duration > 0) return secondsToTicks(duration);
	return fallback;
}

/**
 * Relie un média natif au reporter, avec les mêmes événements que la
 * référence. Retourne un détacheur qui rapporte l'arrêt à la position
 * courante et ne laisse aucun timer actif.
 */
export function attachPlaybackReporting(
	element: HTMLMediaElement,
	reporter: PlaybackReporter,
	options: AttachPlaybackReportingOptions = {}
): () => void {
	const position = () => secondsToTicks(element.currentTime);

	const onPlaying = () => {
		void reporter.start(position());
	};
	const onTimeUpdate = () => {
		reporter.setPosition(position());
	};
	const onPause = () => {
		void reporter.progress(position(), 'pause');
	};
	const onUnpause = () => {
		void reporter.progress(position(), 'unpause');
	};
	const onSeeked = () => {
		void reporter.progress(position(), 'seek');
	};
	const onEnded = () => {
		const end = durationTicks(element, reporter.runTimeTicks ?? position());
		void reporter.stop(end);
		options.onEnded?.();
	};

	element.addEventListener('playing', onPlaying);
	element.addEventListener('timeupdate', onTimeUpdate);
	element.addEventListener('pause', onPause);
	element.addEventListener('play', onUnpause);
	element.addEventListener('seeked', onSeeked);
	element.addEventListener('ended', onEnded);

	let detached = false;
	return () => {
		if (detached) return;
		detached = true;

		element.removeEventListener('playing', onPlaying);
		element.removeEventListener('timeupdate', onTimeUpdate);
		element.removeEventListener('pause', onPause);
		element.removeEventListener('play', onUnpause);
		element.removeEventListener('seeked', onSeeked);
		element.removeEventListener('ended', onEnded);

		reporter.setPosition(position());
		if (options.stopOnDetach !== false) void reporter.stop(position());
	};
}

/** Données de reporting transmises par la page aux lecteurs. */
export type PlaybackReportingConfig = PlaybackReporterOptions & {
	readonly onEnded?: (() => void) | undefined;
	/**
	 * Reporter possédé par la page. Les lecteurs s'y rattachent sans l'arrêter
	 * au démontage, pour qu'un changement de piste ne produise ni `Stopped` ni
	 * second `Playing`.
	 */
	readonly reporter?: PlaybackReporter;
};

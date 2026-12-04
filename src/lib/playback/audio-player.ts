/**
 * Lecteur audio natif (M3, issue #38).
 *
 * Reproduction de `jellyfin-web@6d967b1`
 * (`src/plugins/htmlAudioPlayer/plugin.js`) : un `<audio>` unique, le flux
 * `/Audio/{id}/universal` construit par `$lib/playback/audio.js`, la position
 * de reprise appliquée au chargement des métadonnées, `ended` qui enchaîne sur
 * la piste suivante de la file.
 *
 * Différences assumées avec la référence :
 * - le fondu de volume (`fade`) et la normalisation Web Audio ne sont pas
 *   repris : le composant de la barre (#47) exposera le volume, et le fondu
 *   n'apporte rien à la lecture continue demandée ici ;
 * - HLS audio n'est pas géré (la référence ne s'en sert que pour Safari/TV) ;
 * - une erreur de chargement ou un 404 saute à la piste suivante au lieu de
 *   s'arrêter, sans jamais casser la file. Le compteur de pannes consécutives
 *   évite une boucle infinie quand toutes les pistes sont indisponibles.
 *
 * Le reporting (#36) est réutilisé tel quel : un `PlaybackReporter` par piste,
 * démarré sur `playing`, arrêté sur `ended`/changement de piste. Il n'y a donc
 * jamais deux sessions ouvertes pour le même item.
 */
import type { BaseItemDto } from '../api/index.js';
import {
	PlaybackReporter,
	attachPlaybackReporting,
	secondsToTicks,
	type ProgressScheduler
} from './reporting.js';

export type AudioStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'error';

/** Sous-ensemble de `PlaybackQueue` utilisé par le lecteur (injectable en test). */
export interface AudioQueueItem {
	readonly itemId: string;
	readonly item?: BaseItemDto;
}

export interface AudioQueue {
	readonly current: AudioQueueItem | null;
	readonly length: number;
	readonly positionTicks: number;
	next(options?: { readonly force?: boolean }): AudioQueueItem | null;
	previous(): AudioQueueItem | null;
	setPositionTicks(ticks: number | null, persist?: boolean): void;
}

export interface AudioPlayerOptions {
	readonly queue: AudioQueue;
	/** Élément `<audio>` monté par le composant. */
	readonly element: HTMLAudioElement;
	/**
	 * URL du flux pour un item, à la position demandée (ticks). `null` déclare
	 * la piste indisponible : le lecteur passe à la suivante.
	 */
	readonly streamUrl: (itemId: string, startTicks: number) => string | null;
	/** Reporting #36 ; absent en test unitaire ou si rien n'est à rapporter. */
	readonly createReporter?: (item: BaseItemDto | null, itemId: string) => PlaybackReporter | null;
	readonly scheduler?: ProgressScheduler;
	readonly onStatusChange?: (status: AudioStatus, player: AudioPlayer) => void;
	/**
	 * Progression pour la barre now-playing (#49) : position et durée en ticks,
	 * publiées sur les événements du média (pas de polling côté UI).
	 */
	readonly onProgress?: (positionTicks: number, durationTicks: number) => void;
}

const TICKS_PER_SECOND = 10_000_000;
/** Codes `MediaError` de la référence : seul ABORTED n'est pas une erreur. */
const MEDIA_ERR_ABORTED = 1;

export class AudioPlayer {
	readonly #queue: AudioQueue;
	readonly #element: HTMLAudioElement;
	readonly #streamUrl: AudioPlayerOptions['streamUrl'];
	readonly #createReporter: AudioPlayerOptions['createReporter'];
	readonly #onStatusChange: AudioPlayerOptions['onStatusChange'];
	readonly #onProgress: AudioPlayerOptions['onProgress'];

	#status: AudioStatus = 'idle';
	#currentSrc: string | null = null;
	#loadedItemId: string | null = null;
	#pendingStartTicks = 0;
	/** Pannes consécutives : évite de boucler quand toutes les pistes échouent. */
	#failures = 0;

	#reporter: PlaybackReporter | null = null;
	#detachReporting: (() => void) | null = null;
	#onEnded: (() => void) | null = null;

	readonly #listeners: Array<readonly [string, EventListener]>;

	constructor(options: AudioPlayerOptions) {
		this.#queue = options.queue;
		this.#element = options.element;
		this.#streamUrl = options.streamUrl;
		this.#createReporter = options.createReporter;
		this.#onStatusChange = options.onStatusChange;
		this.#onProgress = options.onProgress;

		const onLoadedMetadata = (): void => {
			this.#applyPendingPosition();
			this.#reportProgress();
		};
		const onPlaying = (): void => {
			this.#failures = 0;
			this.#setStatus('playing');
			this.#reportProgress();
		};
		const onPause = (): void => {
			if (this.#status !== 'playing') return;
			this.#queue.setPositionTicks(this.#positionTicks(), true);
			this.#setStatus('paused');
			this.#reportProgress();
		};
		const onTimeUpdate = (): void => {
			this.#queue.setPositionTicks(this.#positionTicks());
			this.#reportProgress();
		};
		const onError = (): void => {
			// Un `stop`/`finish` retire la source : l'événement d'erreur qui peut
			// suivre ne doit pas relancer la piste suivante.
			if (!this.#loadedItemId) return;

			const code = this.#element.error?.code ?? 0;
			// ABORTED : changement de source ou arrêt volontaire, pas une panne.
			if (code === MEDIA_ERR_ABORTED) return;
			this.#skipCurrent();
		};

		this.#listeners = [
			['loadedmetadata', onLoadedMetadata],
			['playing', onPlaying],
			['pause', onPause],
			['timeupdate', onTimeUpdate],
			['error', onError]
		];

		for (const [name, listener] of this.#listeners) {
			this.#element.addEventListener(name, listener);
		}
	}

	get element(): HTMLAudioElement {
		return this.#element;
	}

	get status(): AudioStatus {
		return this.#status;
	}

	/** Volume 0–1 de l'élément média (barre #49). */
	get volume(): number {
		return this.#element.volume;
	}

	get muted(): boolean {
		return this.#element.muted;
	}

	setVolume(volume: number): void {
		this.#element.volume = Math.min(1, Math.max(0, volume));
	}

	setMuted(muted: boolean): void {
		this.#element.muted = muted;
	}

	toggleMute(): boolean {
		this.setMuted(!this.#element.muted);
		return this.#element.muted;
	}

	/** Démarre la piste courante, ou reprend la lecture après une pause. */
	play(): void {
		const current = this.#queue.current;
		if (!current) {
			this.#setStatus('idle');
			return;
		}

		if (this.#loadedItemId === current.itemId && this.#currentSrc) {
			void Promise.resolve(this.#element.play()).catch(() => undefined);
			return;
		}

		// La position persistée n'appartient qu'à la piste courante.
		this.#load(current, this.#queue.positionTicks);
	}

	pause(): void {
		this.#element.pause();
	}

	toggle(): void {
		if (this.#element.paused) this.play();
		else this.pause();
	}

	/** Piste suivante de la file. */
	next(): void {
		this.#detach(true);
		const next = this.#queue.next();
		if (!next) {
			this.#finish('idle');
			return;
		}
		this.#load(next, 0);
	}

	/** Piste précédente de la file ; au début, ne fait rien. */
	previous(): void {
		const previous = this.#queue.previous();
		if (!previous) return;

		this.#detach(true);
		this.#load(previous, 0);
	}

	seek(positionTicks: number): void {
		const ticks =
			Number.isFinite(positionTicks) && positionTicks > 0 ? Math.round(positionTicks) : 0;
		this.#element.currentTime = ticks / TICKS_PER_SECOND;
		this.#queue.setPositionTicks(ticks, true);
		this.#reportProgress();
	}

	stop(): void {
		const position = this.#positionTicks();
		this.#detach(true);
		this.#element.pause();
		this.#queue.setPositionTicks(position, true);
		this.#finish('idle');
	}

	destroy(): void {
		this.#detach(true);
		for (const [name, listener] of this.#listeners) {
			this.#element.removeEventListener(name, listener);
		}
		this.#finish('idle');
	}

	#load(entry: AudioQueueItem, startTicks: number): void {
		this.#detach(true);

		const url = this.#streamUrl(entry.itemId, startTicks);
		if (!url) {
			this.#skipCurrent();
			return;
		}

		this.#loadedItemId = entry.itemId;
		this.#currentSrc = url;
		this.#pendingStartTicks =
			Number.isFinite(startTicks) && startTicks > 0 ? Math.round(startTicks) : 0;
		this.#setStatus('loading');

		const reporter = this.#createReporter?.(entry.item ?? null, entry.itemId) ?? null;
		if (reporter) {
			this.#reporter = reporter;
			this.#detachReporting = attachPlaybackReporting(this.#element, reporter, {
				// Le lecteur possède le reporter : il envoie `Stopped` lui-même
				// avant de charger la piste suivante.
				stopOnDetach: false
			});
		}

		// Enregistré après le reporting : `ended` arrête d'abord la session,
		// puis enchaîne — comme `onPlaybackStopped` de la référence.
		this.#onEnded = () => this.#advanceFromEnded();
		this.#element.addEventListener('ended', this.#onEnded);

		this.#element.src = url;
		// Une nouvelle piste repart de zéro ; la reprise éventuelle est appliquée
		// sur `loadedmetadata` (le navigateur borne la valeur à la durée réelle).
		if (this.#pendingStartTicks === 0) {
			try {
				this.#element.currentTime = 0;
			} catch {
				// Certains navigateurs refusent avant les métadonnées.
			}
		}
		this.#reportProgress();
		try {
			this.#element.load();
		} catch {
			// Un navigateur sans `load()` implicite démarre quand même sur `play`.
		}
		void Promise.resolve(this.#element.play()).catch(() => undefined);
	}

	#advanceFromEnded(): void {
		const durationTicks = secondsToTicks(this.#element.duration);
		if (durationTicks > 0) this.#queue.setPositionTicks(durationTicks, true);

		this.#detach(false);
		const next = this.#queue.next();
		if (!next) {
			this.#finish('idle');
			return;
		}
		this.#load(next, 0);
	}

	/** Piste indisponible : passe à la suivante sans casser la file. */
	#skipCurrent(): void {
		this.#failures += 1;
		this.#detach(true);

		if (this.#failures >= Math.max(this.#queue.length, 1)) {
			this.#finish('error');
			return;
		}

		const next = this.#queue.next({ force: true });
		if (!next) {
			this.#finish('error');
			return;
		}

		this.#load(next, 0);
	}

	/** Détache le reporting ; `sendStopped` envoie la position au serveur. */
	#detach(sendStopped: boolean): void {
		if (this.#onEnded) {
			this.#element.removeEventListener('ended', this.#onEnded);
			this.#onEnded = null;
		}

		const reporter = this.#reporter;
		const detach = this.#detachReporting;
		this.#reporter = null;
		this.#detachReporting = null;

		if (!reporter) return;

		detach?.();
		if (sendStopped) void reporter.stop(this.#positionTicks());
	}

	#applyPendingPosition(): void {
		if (this.#pendingStartTicks <= 0) return;

		const seconds = this.#pendingStartTicks / TICKS_PER_SECOND;
		const duration = this.#element.duration;
		this.#element.currentTime =
			Number.isFinite(duration) && duration > 0 ? Math.min(seconds, duration) : seconds;
		this.#pendingStartTicks = 0;
	}

	#positionTicks(): number {
		return secondsToTicks(this.#element.currentTime);
	}

	/** Publie l'état média courant à la barre (événements seulement). */
	#reportProgress(): void {
		if (!this.#onProgress) return;
		this.#onProgress(secondsToTicks(this.#element.currentTime), secondsToTicks(this.#element.duration));
	}

	#finish(status: AudioStatus): void {
		this.#currentSrc = null;
		this.#loadedItemId = null;
		this.#pendingStartTicks = 0;
		try {
			this.#element.removeAttribute('src');
			this.#element.load();
		} catch {
			// Élément déjà démonté.
		}
		this.#setStatus(status);
	}

	#setStatus(status: AudioStatus): void {
		if (this.#status === status) return;
		this.#status = status;
		this.#onStatusChange?.(status, this);
	}
}

/**
 * Contrôleur réactif de l'écran de veille (#42).
 *
 * Le composant ne fait que l'affichage : ce contrôleur tient le délai, la
 * décision (même logique que `screensavermanager.js`), et l'état visible.
 * L'ordonnanceur et l'horloge sont injectables : les tests avancent le temps
 * sans attendre et vérifient qu'aucun intervalle ne survit au démontage.
 */
import {
	SCREENSAVER_POLL_MS,
	shouldShowScreensaver,
	type ScreensaverVariant
} from './screensaver.js';

export interface ScreensaverScheduler {
	setInterval(callback: () => void, delayMs: number): unknown;
	clearInterval(handle: unknown): void;
	now(): number;
}

/** Ordonnanceur réel ; les tests injectent une horloge simulée. */
export const defaultScreensaverScheduler: ScreensaverScheduler = {
	setInterval(callback, delayMs) {
		return globalThis.setInterval(callback, delayMs);
	},
	clearInterval(handle) {
		globalThis.clearInterval(handle as ReturnType<typeof setInterval>);
	},
	now() {
		return Date.now();
	}
};

export interface ScreensaverControllerOptions {
	/** Délai courant en ms, relu à chaque sonde (préférence `screensaverTime`). */
	readonly delayMs: () => number;
	/** Plugin courant, relu à chaque sonde (préférence `screensaver`). */
	readonly plugin: () => ScreensaverVariant | null;
	/** Vrai tant qu'une vidéo joue (et non simplement qu'elle est chargée). */
	readonly videoPlaying: () => boolean;
	readonly scheduler?: ScreensaverScheduler;
	readonly pollMs?: number;
}

export class ScreensaverController {
	/** L'overlay est monté. */
	visible = $state(false);
	/** Contenu affiché ; `null` quand l'overlay est masqué. */
	variant = $state<ScreensaverVariant | null>(null);

	readonly #delayMs: () => number;
	readonly #plugin: () => ScreensaverVariant | null;
	readonly #videoPlaying: () => boolean;
	readonly #scheduler: ScreensaverScheduler;
	readonly #pollMs: number;

	#handle: unknown = null;
	#lastActivity: number;
	#lastFunctional: number;
	#videoWasPlaying = false;

	constructor(options: ScreensaverControllerOptions) {
		this.#delayMs = options.delayMs;
		this.#plugin = options.plugin;
		this.#videoPlaying = options.videoPlaying;
		this.#scheduler = options.scheduler ?? defaultScreensaverScheduler;
		this.#pollMs = options.pollMs ?? SCREENSAVER_POLL_MS;

		const now = this.#scheduler.now();
		this.#lastActivity = now;
		this.#lastFunctional = now;
	}

	/** Démarre la sonde ; idempotent. Retourne l'arrêt. */
	start(): () => void {
		if (this.#handle !== null) return () => this.dispose();

		this.#handle = this.#scheduler.setInterval(() => this.poll(), this.#pollMs);
		return () => this.dispose();
	}

	/** Une entrée utilisateur masque l'overlay et réarme le délai complet. */
	noteActivity(): void {
		this.#lastActivity = this.#scheduler.now();
		if (this.visible) this.hide();
	}

	/**
	 * Événement fonctionnel (arrêt de lecture) : la référence repart de zéro
	 * pour ne pas afficher l'écran de veille à l'instant où le film se termine
	 * (`screensavermanager.js:35-40`).
	 */
	noteFunctionalEvent(): void {
		this.#lastFunctional = this.#scheduler.now();
	}

	/** Masque l'overlay sans toucher aux délais. */
	hide(): void {
		this.visible = false;
		this.variant = null;
	}

	/** Une sonde : la décision de `onInterval`, sans effet de bord DOM. */
	poll(): void {
		const now = this.#scheduler.now();
		const playing = this.#videoPlaying();

		if (this.#videoWasPlaying && !playing) this.#lastFunctional = now;
		this.#videoWasPlaying = playing;

		if (
			!shouldShowScreensaver({
				now,
				lastActivity: this.#lastActivity,
				lastFunctional: this.#lastFunctional,
				delayMs: this.#delayMs(),
				videoPlaying: playing,
				visible: this.visible
			})
		) {
			return;
		}

		const variant = this.#plugin();
		if (!variant) return;

		this.variant = variant;
		this.visible = true;
	}

	/** Arrête la sonde ; idempotent. */
	dispose(): void {
		if (this.#handle !== null) {
			this.#scheduler.clearInterval(this.#handle);
			this.#handle = null;
		}
	}
}

/**
 * Suivi d'inactivité partagé (#42).
 *
 * La référence mesure l'inactivité avec `inputManager.idleTime()`
 * (`jellyfin-web@6d967b1`, `src/scripts/inputManager.js:19-21`) : le temps
 * écoulé depuis la dernière entrée. L'écran de veille s'en sert pour son délai
 * (`screensavermanager.js:15-18`) et still-watching pour son seuil d'inactivité.
 *
 * Le module est autonome (aucune rune) : le contrôleur de veille et la page de
 * lecture peuvent le lire sans dépendre d'un composant monté. Les écouteurs sont
 * posés en capture pour voir l'entrée même quand un composant appelle
 * `preventDefault()`.
 */

/** Toute entrée qui vaut « l'utilisateur est là » : souris, clavier, tactile. */
export const IDLE_EVENTS = Object.freeze([
	'pointerdown',
	'pointermove',
	'mousedown',
	'mousemove',
	'keydown',
	'touchstart',
	'touchmove',
	'wheel'
] as const);

export type IdleEvent = (typeof IDLE_EVENTS)[number];

export interface IdleTrackerOptions {
	/** Fenêtre écoutée ; `window` par défaut. */
	readonly window?: Window | null;
	/** Horloge injectable pour les tests (horloge simulée). */
	readonly now?: () => number;
}

function defaultWindow(): Window | null {
	return typeof window === 'undefined' ? null : window;
}

function defaultNow(): number {
	return Date.now();
}

export class IdleTracker {
	readonly #window: Window | null;
	readonly #now: () => number;
	readonly #listeners = new Set<() => void>();

	#lastInput: number;
	#running = false;
	readonly #onActivity = (): void => this.noteActivity();

	constructor(options: IdleTrackerOptions = {}) {
		this.#window = options.window === undefined ? defaultWindow() : options.window;
		this.#now = options.now ?? defaultNow;
		this.#lastInput = this.#now();
	}

	/** Dernière entrée (ms epoch). */
	get lastInput(): number {
		return this.#lastInput;
	}

	/** Temps écoulé depuis la dernière entrée, jamais négatif. */
	idleMs(): number {
		return Math.max(0, this.#now() - this.#lastInput);
	}

	/** Enregistre une entrée (événement DOM ou commande externe). */
	noteActivity(): void {
		this.#lastInput = this.#now();
		for (const listener of [...this.#listeners]) listener();
	}

	/** Prévient à chaque entrée ; retourne le désabonnement. */
	onActivity(listener: () => void): () => void {
		this.#listeners.add(listener);
		return () => {
			this.#listeners.delete(listener);
		};
	}

	/** Commence l'écoute ; idempotent. Retourne l'arrêt. */
	start(): () => void {
		if (this.#running) return () => this.stop();

		this.#running = true;
		this.#lastInput = this.#now();
		for (const event of IDLE_EVENTS) {
			this.#window?.addEventListener(event, this.#onActivity, { capture: true, passive: true });
		}

		return () => this.stop();
	}

	/** Retire les écouteurs ; idempotent. */
	stop(): void {
		if (!this.#running) return;
		this.#running = false;

		for (const event of IDLE_EVENTS) {
			this.#window?.removeEventListener(event, this.#onActivity, { capture: true });
		}
	}
}

let defaultTracker: IdleTracker | null = null;

/** Tracker applicatif partagé ; créé au premier accès. */
export function getIdleTracker(): IdleTracker {
	defaultTracker ??= new IdleTracker();
	return defaultTracker;
}

/** Remplace le tracker (tests, aperçus) ; `null` le réinitialise. */
export function setIdleTracker(tracker: IdleTracker | null): void {
	defaultTracker = tracker;
}

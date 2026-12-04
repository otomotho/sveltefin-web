// Service d'entrées centralisé : un seul écouteur clavier, des handlers par
// portée, et le branchement Media Session.
//
// Contrats tenus ici :
// - aucune interception quand le focus est dans un champ texte, sauf `back`
//   (Échap/Retour) qui reste global ;
// - un handler enregistré deux fois ne s'exécute qu'une fois ;
// - le démontage rend le handler inerte, sans fuite entre deux navigations ;
// - `inputMode` réutilise `detectLayoutMode` (#17 ne duplique pas la détection) ;
// - le lecteur réel (M3) fournit ses `PlaybackCommands`, le service ne fait que
//   les relier aux actions système.

import { SvelteMap } from 'svelte/reactivity';

import { detectLayoutMode, type LayoutMode } from '../layout/detect.js';

import {
	isEditableTarget,
	isSingleLineTextInput,
	resolveInputAction,
	type InputAction,
	type InputKeyScope
} from './keymap.js';
import {
	applyMediaMetadata,
	bindMediaSession,
	type MediaSessionBinding,
	type MediaSessionLike,
	type MediaSessionMetadata,
	type PlaybackCommands
} from './media-session.js';

export type InputScope = 'route' | 'player';
export type InputEventSource = 'keyboard' | 'external' | 'media-session';

export interface InputActionEvent {
	readonly action: InputAction;
	readonly source: InputEventSource;
	readonly originalEvent?: KeyboardEvent;
}

/**
 * Un handler retourne `false` pour rendre la main au handler suivant (voire au
 * comportement natif) ; `undefined` ou `true` consomment l'action.
 */
export type InputHandler = (event: InputActionEvent) => boolean | void;

export interface InputServiceOptions {
	/** Fenêtre écoutée ; par défaut la fenêtre globale. */
	readonly window?: Window | null;
	/** Session à piloter ; `undefined` = `navigator.mediaSession`, `null` = aucune. */
	readonly mediaSession?: MediaSessionLike | null;
	/** Commandes du lecteur ; sans elles, aucune action système n'est reliée. */
	readonly playback?: PlaybackCommands | null;
	readonly seekStepSeconds?: number;
}

function defaultWindow(): Window | null {
	return typeof window === 'undefined' ? null : window;
}

function defaultMediaSession(): MediaSessionLike | null {
	if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return null;
	return navigator.mediaSession as unknown as MediaSessionLike;
}

export class InputService {
	readonly #window: Window | null;
	readonly #seekStepSeconds: number | undefined;

	#mediaSession: MediaSessionLike | null;
	#playback: PlaybackCommands | null;
	#mediaBinding: MediaSessionBinding | null = null;
	#metadata: MediaSessionMetadata | null = null;

	#inputMode = $state<LayoutMode>('desktop');
	#running = false;
	#dispose = (): void => this.stop();

	readonly #handlers = new SvelteMap<InputScope, SvelteMap<InputHandler, number>>([
		['route', new SvelteMap()],
		['player', new SvelteMap()]
	]);

	constructor(options: InputServiceOptions = {}) {
		this.#window = options.window === undefined ? defaultWindow() : options.window;
		this.#mediaSession =
			options.mediaSession === undefined ? defaultMediaSession() : options.mediaSession;
		this.#playback = options.playback ?? null;
		this.#seekStepSeconds = options.seekStepSeconds;
		this.refreshInputMode();
	}

	/** Mode de layout courant, aligné sur `detectLayoutMode`. */
	get inputMode(): LayoutMode {
		return this.#inputMode;
	}

	get mediaSession(): MediaSessionLike | null {
		return this.#mediaSession;
	}

	get playback(): PlaybackCommands | null {
		return this.#playback;
	}

	/**
	 * Recalcule `inputMode` (au démarrage et sur `resize`). Les paramètres
	 * explicites servent aux tests ; en production la fenêtre fait foi.
	 */
	refreshInputMode(viewportWidth?: number, userAgent?: string): LayoutMode {
		const width = viewportWidth ?? this.#window?.innerWidth ?? 1024;
		const ua = userAgent ?? this.#window?.navigator.userAgent ?? '';
		this.#inputMode = detectLayoutMode(width, ua);
		return this.#inputMode;
	}

	/** Démarre l'écoute ; idempotent. Retourne l'arrêt. */
	start(): () => void {
		if (this.#running) return this.#dispose;
		this.#running = true;

		this.refreshInputMode();
		this.#window?.addEventListener('keydown', this.#onKeyDown);
		this.#window?.addEventListener('resize', this.#onResize);
		this.#bindMediaSession();

		return this.#dispose;
	}

	/** Arrête l'écoute et retire les handlers Media Session ; idempotent. */
	stop(): void {
		if (!this.#running) return;
		this.#running = false;

		this.#window?.removeEventListener('keydown', this.#onKeyDown);
		this.#window?.removeEventListener('resize', this.#onResize);
		this.#unbindMediaSession();
	}

	/**
	 * Enregistre un handler pour une portée. Retourne une fonction de retrait
	 * idempotente ; le même handler enregistré deux fois ne s'exécute qu'une fois.
	 */
	register(scope: InputScope, handler: InputHandler): () => void {
		const handlers = this.#handlers.get(scope);
		if (!handlers) throw new Error(`Portée d'entrées inconnue : ${scope}`);

		handlers.set(handler, (handlers.get(handler) ?? 0) + 1);
		let active = true;

		return () => {
			if (!active) return;
			active = false;

			const count = handlers.get(handler) ?? 0;
			if (count <= 1) handlers.delete(handler);
			else handlers.set(handler, count - 1);
		};
	}

	/**
	 * Distribue une action hors clavier (télécommande, gamepad, adaptateur
	 * natif). Retourne vrai si un handler l'a consommée.
	 */
	dispatch(action: InputAction, source: InputEventSource = 'external'): boolean {
		return this.#dispatch({ action, source });
	}

	/** Remplace les commandes du lecteur (M3) ; rebranche les actions système. */
	setPlaybackCommands(commands: PlaybackCommands | null): void {
		this.#playback = commands;
		if (this.#running) this.#bindMediaSession();
	}

	/** Remplace la session système ; rebranche les actions si besoin. */
	setMediaSession(session: MediaSessionLike | null): void {
		this.#mediaSession = session;
		if (this.#running) this.#bindMediaSession();
	}

	/** Publie (ou efface) les métadonnées du média courant. */
	setMediaSessionMetadata(metadata: MediaSessionMetadata | null): void {
		this.#metadata = metadata;
		if (this.#mediaBinding) this.#mediaBinding.setMetadata(metadata);
		else if (this.#mediaSession) applyMediaMetadata(this.#mediaSession, metadata);
	}

	#onKeyDown = (event: KeyboardEvent): void => {
		if (event.defaultPrevented) return;

		const hasPlayer = (this.#handlers.get('player')?.size ?? 0) > 0;
		const scope: InputKeyScope = hasPlayer ? 'player' : 'global';
		const action = resolveInputAction(event, scope);
		if (!action) return;

		// Le focus dans un champ garde la main sur la saisie ; seul Retour/Échap
		// reste un raccourci global explicite. En TV, Haut/Bas quitte un champ
		// monoligne (la référence capture ces flèches), jamais un `select`/`textarea`.
		if (action !== 'back' && isEditableTarget(event.target)) {
			const leavesTextField =
				this.#inputMode === 'tv' &&
				(action === 'up' || action === 'down') &&
				isSingleLineTextInput(event.target);
			if (!leavesTextField) return;
		}

		const consumed = this.#dispatch({
			action,
			source: 'keyboard',
			originalEvent: event
		});

		if (consumed) event.preventDefault();
	};

	#onResize = (): void => {
		this.refreshInputMode();
	};

	#dispatch(event: InputActionEvent): boolean {
		for (const scope of ['player', 'route'] as const) {
			const handlers = this.#handlers.get(scope);
			if (!handlers || handlers.size === 0) continue;

			for (const handler of Array.from(handlers.keys())) {
				if (!handlers.has(handler)) continue;
				if (handler(event) === false) continue;
				return true;
			}
		}

		return false;
	}

	#bindMediaSession(): void {
		this.#unbindMediaSession();
		if (!this.#mediaSession || !this.#playback) return;

		const binding = bindMediaSession(this.#mediaSession, this.#playback, {
			seekStepSeconds: this.#seekStepSeconds
		});
		if (this.#metadata) binding.setMetadata(this.#metadata);
		this.#mediaBinding = binding;
	}

	#unbindMediaSession(): void {
		this.#mediaBinding?.dispose();
		this.#mediaBinding = null;
	}
}

export function createInputService(options: InputServiceOptions = {}): InputService {
	return new InputService(options);
}

let defaultService: InputService | null = null;

/** Service applicatif partagé, monté une seule fois par le shell. */
export function getInputService(options: InputServiceOptions = {}): InputService {
	defaultService ??= createInputService(options);
	return defaultService;
}

/** Remplace le service par défaut (tests, aperçus) ; `null` le réinitialise. */
export function setInputService(service: InputService | null): void {
	defaultService = service;
}

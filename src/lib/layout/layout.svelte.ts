// Observateur du layout courant, réactif dans les composants Svelte.
//
// La détection est pure (`detect.ts`) ; cette classe ne fait que suivre la largeur
// de la fenêtre, le user-agent et un éventuel forçage `?layout=` pour que le
// shell réagisse au redimensionnement.

import { parseLayoutOverride, resolveLayoutMode, type LayoutMode } from './detect.js';

function initialWidth(): number {
	return typeof window === 'undefined' ? 1024 : window.innerWidth;
}

function initialUserAgent(): string {
	return typeof navigator === 'undefined' ? '' : navigator.userAgent;
}

function initialOverride(): LayoutMode | null {
	if (typeof window === 'undefined') return null;
	return parseLayoutOverride(window.location.search);
}

export class LayoutObserver {
	width = $state(initialWidth());
	userAgent = $state(initialUserAgent());
	/** Forçage explicite (`?layout=tv`) ; `null` = détection automatique. */
	override = $state<LayoutMode | null>(initialOverride());

	get mode(): LayoutMode {
		return resolveLayoutMode(this.width, this.userAgent, this.override);
	}

	start(target: Window = window): () => void {
		const update = (): void => {
			this.width = target.innerWidth;
			this.userAgent = target.navigator.userAgent;
			this.override = parseLayoutOverride(target.location.search);
		};

		update();
		target.addEventListener('resize', update);
		return () => target.removeEventListener('resize', update);
	}
}

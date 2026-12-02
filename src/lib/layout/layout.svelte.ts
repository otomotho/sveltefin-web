// Observateur du layout courant, réactif dans les composants Svelte.
//
// La détection est pure (`detect.ts`) ; cette classe ne fait que suivre la largeur
// de la fenêtre et le user-agent pour que le shell réagisse au redimensionnement.

import { detectLayoutMode, type LayoutMode } from './detect.js';

function initialWidth(): number {
	return typeof window === 'undefined' ? 1024 : window.innerWidth;
}

function initialUserAgent(): string {
	return typeof navigator === 'undefined' ? '' : navigator.userAgent;
}

export class LayoutObserver {
	width = $state(initialWidth());
	userAgent = $state(initialUserAgent());

	get mode(): LayoutMode {
		return detectLayoutMode(this.width, this.userAgent);
	}

	start(target: Window = window): () => void {
		const update = (): void => {
			this.width = target.innerWidth;
			this.userAgent = target.navigator.userAgent;
		};

		update();
		target.addEventListener('resize', update);
		return () => target.removeEventListener('resize', update);
	}
}

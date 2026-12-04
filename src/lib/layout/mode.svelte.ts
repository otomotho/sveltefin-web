// Mode de layout courant, partagé hors du shell.
//
// Le shell observateur (`LayoutObserver`) calcule le mode ; les composants qui
// ne reçoivent pas de prop `layout` (lecteur, OSD) lisent ce store réactif. Une
// seule source de vérité : pas de media query dispersée.
//
// `presentation` distingue le mode détecté (une fenêtre de 1920 px) d'un vrai
// appareil TV ou d'un forçage : l'échelle et la navigation TV ne s'activent que
// dans le second cas.

import type { LayoutMode } from './detect.js';

class LayoutModeStore {
	#mode = $state<LayoutMode>('desktop');
	#presentation = $state(false);

	get mode(): LayoutMode {
		return this.#mode;
	}

	get isTelevision(): boolean {
		return this.#mode === 'tv';
	}

	/** Vrai quand l'échelle et la navigation TV sont actives. */
	get televisionPresentation(): boolean {
		return this.#presentation;
	}

	set(mode: LayoutMode, presentation = false): void {
		this.#mode = mode;
		this.#presentation = presentation;
	}
}

export const layoutMode = new LayoutModeStore();

// Point d'accès synchrone au store i18n pour les composants.
//
// Ce module minuscule reste dans le bundle initial ; le store complet (catalogues,
// formats, surcouche) est chargé par `+layout.ts` avant le premier rendu. Les composants
// n'importent jamais `store.svelte.ts` directement, sinon les 109 chargeurs de locale et
// les formats reviendraient dans le bundle de démarrage.

import type { I18nStore } from './store.svelte.js';

let current: I18nStore | null = null;

/** Store courant ; lève si le layout n'a pas encore appelé `init()`. */
export function getI18nStore(): I18nStore {
	if (!current) {
		throw new Error('i18n non initialisée : appeler getI18nStore().init() depuis +layout.ts');
	}
	return current;
}

/** Réservé au module d'entrée (`index.ts`) et aux tests. */
export function registerI18nStore(store: I18nStore): void {
	current = store;
}

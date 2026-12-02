// L'application est une SPA statique : aucune page n'est rendue côté serveur (ADR-0001).
// La locale est chargée avant le premier rendu : seule la locale négociée et en-us sont
// téléchargées (import dynamique), pas les 109 catalogues.
import { getI18nStore } from '#lib/i18n/index.js';

export const ssr = false;

export async function load() {
	await getI18nStore().init();
	return {};
}

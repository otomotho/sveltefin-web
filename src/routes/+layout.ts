// L'application est une SPA statique : aucune page n'est rendue côté serveur (ADR-0001).
// La locale est chargée avant le premier rendu : seule la locale négociée et en-us sont
// téléchargées (import dynamique), pas les 109 catalogues. Le module i18n complet est
// lui-même un chunk séparé : les composants n'importent que `runtime.js`.
export const ssr = false;

export async function load() {
	const { getI18nStore } = await import('#lib/i18n/index.js');
	await getI18nStore().init();
	return {};
}

/**
 * Compatibilité CSS avec Chromium 87 (Qt WebEngine 5.15, Jellyfin Media
 * Player 1.12) et navigateurs équivalents.
 *
 * Svelte 5 enveloppe certains sélecteurs scopés dans `:where(.svelte-xxxx)`
 * pour ne pas ajouter de spécificité. `:where()` n'existe qu'à partir de
 * Chromium 88 : en 87, la règle entière est invalide et jetée (icônes de l'OSD
 * sans dimensions, bandeau du lecteur cassé). On remplace la pseudo-classe par
 * le seul sélecteur de scope, ce qui rend la règle valide partout.
 */
/**
 * @param {string} css
 * @returns {string}
 */
export function rewriteLegacyWhere(css) {
	return css.replace(/:where\((\.svelte-[A-Za-z0-9_-]+)\)/g, '$1');
}

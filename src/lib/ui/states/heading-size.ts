/**
 * Échelle des titres des états vides et d'erreur.
 *
 * Un `Empty`/`ErrorState` peut être rendu en pleine page (niveau 1 ou 2) ou
 * imbriqué dans une section (niveau 3+). La taille suit le niveau sémantique
 * pour qu'un titre imbriqué ne soit jamais au niveau visuel du `h2` qui le
 * porte : niveau 1-2 → 24 px, niveau ≥ 3 → 16 px.
 */
export type StateHeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;

/** Suffixe de token de l'échelle typographique (`--font-size-<taille>`). */
export type StateHeadingSize = '16' | '20' | '24';

export function stateHeadingSize(level: number): StateHeadingSize {
	if (level >= 3) return '16';
	return '24';
}

/** Valeur CSS prête pour un style inline (tokens uniquement). */
export function stateHeadingFontSize(level: number): string {
	return `var(--font-size-${stateHeadingSize(level)})`;
}

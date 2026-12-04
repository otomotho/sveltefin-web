// Détection du mode de layout : mobile, desktop ou TV.
//
// Le viewport fixe la base (seuils alignés sur l'échelle 4) et l'heuristique TV
// reprend celle de `jellyfin-web@6d967b1` (`src/scripts/browser.js`) : le mode TV
// l'emporte dès que l'appareil se déclare comme téléviseur, quelle que soit la
// taille de la fenêtre. Oculus est exclu en premier, comme dans la référence.

export type LayoutMode = 'mobile' | 'desktop' | 'tv';

/** Dernière largeur encore considérée comme mobile (768 px est le premier desktop). */
export const MOBILE_MAX_WIDTH = 767;
/** Première largeur considérée comme TV (les captures de référence sont en 1920). */
export const TV_MIN_WIDTH = 1920;

export function isTelevisionUserAgent(userAgent: string): boolean {
	const ua = userAgent.toLowerCase();

	// « OculusBrowser » porte « tv » sans être un téléviseur : la référence l'exclut d'abord.
	if (ua.includes('oculusbrowser')) return false;
	if (ua.includes('tv')) return true;
	if (ua.includes('viera')) return true;
	if (ua.includes('titanos')) return true;

	return ua.includes('netcast') || ua.includes('web0s');
}

export function detectLayoutMode(viewportWidth: number, userAgent = ''): LayoutMode {
	if (isTelevisionUserAgent(userAgent)) return 'tv';
	if (viewportWidth >= TV_MIN_WIDTH) return 'tv';
	if (viewportWidth <= MOBILE_MAX_WIDTH) return 'mobile';
	return 'desktop';
}

/**
 * Forçage explicite du mode par la query string (`?layout=tv|desktop|mobile`).
 *
 * La référence force son layout par réglage enregistré (`appSettings.layout`, lu
 * au démarrage) et non par l'URL ; cette variante par paramètre sert la QA et un
 * poste de test TV sans toucher au réglage enregistré. Une valeur inconnue est
 * ignorée : jamais de mode inventé.
 */
export const LAYOUT_OVERRIDE_PARAM = 'layout';

const LAYOUT_MODES: readonly LayoutMode[] = ['mobile', 'desktop', 'tv'];

export function parseLayoutOverride(search: string): LayoutMode | null {
	const value = new URLSearchParams(search).get(LAYOUT_OVERRIDE_PARAM);
	if (!value) return null;
	return (LAYOUT_MODES as readonly string[]).includes(value) ? (value as LayoutMode) : null;
}

/** Mode effectif : le forçage l'emporte, sinon la détection largeur/user-agent. */
export function resolveLayoutMode(
	viewportWidth: number,
	userAgent = '',
	override: LayoutMode | null = null
): LayoutMode {
	return override ?? detectLayoutMode(viewportWidth, userAgent);
}

/**
 * L'échelle et l'anneau TV ne s'appliquent que sur un vrai signal TV : appareil
 * déclaré TV, forçage explicite, ou mode TV posé par le shell. Une fenêtre de
 * 1920 px sur un navigateur de bureau garde le rendu desktop (c'est la baseline
 * visuelle existante) tout en conservant la navigation TV du mode détecté.
 */
export function appliesTelevisionStyling(
	mode: LayoutMode,
	userAgent: string,
	override: LayoutMode | null = null,
	explicit = false
): boolean {
	if (mode !== 'tv') return false;
	return explicit || override === 'tv' || isTelevisionUserAgent(userAgent);
}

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

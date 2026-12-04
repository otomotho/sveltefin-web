/**
 * Modèle partagé de l'image de marque (écran admin et page de connexion).
 *
 * La référence (`src/apps/dashboard/routes/branding/index.tsx`,
 * jellyfin-web@6d967b1) ne contraint que le type du fichier à `image/*` : elle
 * affiche une consigne 16:9 / 1920×1080 mais ne valide ni dimensions ni poids
 * côté navigateur. On reproduit donc exactement ces règles : aucun plafond de
 * taille inventé, le serveur reste l'autorité.
 */
import type { BrandingOptionsDto } from '#lib/api/index.js';

/** Chemin public de l'image de démarrage personnalisée. */
export const SPLASHSCREEN_PATH = '/Branding/Splashscreen';

/** Filtre du sélecteur de fichier, identique à la référence. */
export const SPLASHSCREEN_ACCEPT = 'image/*';

export interface BrandingSettings {
	readonly loginDisclaimer: string;
	readonly customCss: string;
	readonly splashscreenEnabled: boolean;
}

export interface ImageFileLike {
	readonly type?: string;
}

export function readBrandingSettings(options?: BrandingOptionsDto | null): BrandingSettings {
	return {
		loginDisclaimer: options?.LoginDisclaimer ?? '',
		customCss: options?.CustomCss ?? '',
		splashscreenEnabled: options?.SplashscreenEnabled ?? false
	};
}

export function toBrandingOptions(settings: BrandingSettings): BrandingOptionsDto {
	return {
		LoginDisclaimer: settings.loginDisclaimer,
		CustomCss: settings.customCss,
		SplashscreenEnabled: settings.splashscreenEnabled
	};
}

/**
 * URL versionnée du splashscreen : la référence ajoute `?t=Date.now()` après
 * chaque changement pour contourner le cache du navigateur.
 */
export function splashscreenUrl(baseUrl: string, version: number): string {
	const base = baseUrl.replace(/\/+$/, '');
	return `${base}${SPLASHSCREEN_PATH}?t=${version}`;
}

/** La référence accepte tout `image/*` et rien d'autre. */
export function isImageFile(file: ImageFileLike): boolean {
	return typeof file.type === 'string' && /^image\/.+/.test(file.type);
}

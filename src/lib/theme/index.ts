import {
	DEFAULT_THEME_ID,
	getThemeDefinition,
	isThemeId,
	type ThemeId,
	type ThemeScheme
} from './themes.js';

export * from './themes.js';
export * from './contrast.js';

/**
 * Clé de persistance de la référence : `appSettings` enregistre le thème sous
 * `appTheme` (`userSettings.theme()`), sans préfixe tant que l'utilisateur n'est
 * pas connu. #46 reprendra le préfixe `<userId>-appTheme` si nécessaire.
 */
export const THEME_STORAGE_KEY = 'appTheme';
export const THEME_ATTRIBUTE = 'data-theme';

/** Choix « suivre le système » : résolu à l'application, jamais posé sur `<html>`. */
export const AUTO_THEME = 'auto';

/** Alias historique : les composants du shell importent `Theme`. */
export type Theme = ThemeId;

export type ThemePreference = ThemeId | typeof AUTO_THEME;

export function isThemePreference(value: unknown): value is ThemePreference {
	return isThemeId(value) || value === AUTO_THEME;
}

/**
 * Résout le thème à appliquer.
 *
 * - choix explicite d'un thème → ce thème ;
 * - choix `auto` → préférence système ;
 * - aucun choix (session neuve) → `serverDefault` (dark), quel que soit le
 *   système : la refonte « salle de projection » a un défaut sombre pour que la
 *   fiche détail soit cinéma dès la première visite. Le suivi du système reste
 *   disponible en choisissant explicitement `auto`.
 */
export function resolveTheme(
	stored: string | null | undefined,
	systemPrefersLight: boolean | null,
	serverDefault: ThemeId = DEFAULT_THEME_ID
): ThemeId {
	if (isThemeId(stored)) return stored;
	if (stored === AUTO_THEME) {
		if (systemPrefersLight === true) return 'light';
		if (systemPrefersLight === false) return 'dark';
	}
	return serverDefault;
}

/** Compatibilité avec l'API initiale du shell (deux thèmes). */
export function resolveInitialTheme(stored: string | null, prefersLight: boolean): ThemeId {
	return resolveTheme(stored, prefersLight);
}

export function prefersLightTheme(win: Window = window): boolean {
	return (
		typeof win.matchMedia === 'function' && win.matchMedia('(prefers-color-scheme: light)').matches
	);
}

export function getThemeScheme(theme: ThemeId): ThemeScheme {
	return getThemeDefinition(theme).scheme;
}

export function readTheme(doc: Document = document): ThemeId {
	const attribute = doc.documentElement.getAttribute(THEME_ATTRIBUTE);
	if (isThemeId(attribute)) return attribute;

	const win = doc.defaultView ?? window;
	return resolveTheme(null, prefersLightTheme(win));
}

/** Id du `<link>` de feuille de thème (injecté par `app.html`, entretenu ici). */
export const THEME_STYLESHEET_ID = 'theme-stylesheet';

/**
 * Applique un thème concret : attribut `data-theme` sur `<html>`, feuille
 * statique `themes/<id>.css` (les thèmes ne sont plus dans le CSS initial) et
 * couleur de la barre navigateur.
 */
export function applyTheme(theme: ThemeId, doc: Document = document): void {
	doc.documentElement.setAttribute(THEME_ATTRIBUTE, theme);

	const meta = doc.querySelector('meta[name="theme-color"]');
	if (meta) meta.setAttribute('content', getThemeDefinition(theme).color);

	// Le `<link>` est posé par le script d'amorçage de `app.html` (avant le
	// premier rendu). On ne le crée pas ici : hors document réel (tests, aperçus
	// statiques), charger une feuille déclencherait une requête inutile.
	const link = doc.getElementById(THEME_STYLESHEET_ID) as HTMLLinkElement | null;
	if (link) {
		const href = `themes/${theme}.css`;
		if (link.getAttribute('href') !== href) link.setAttribute('href', href);
	}
}

export function toggleTheme(theme: ThemeId): ThemeId {
	return getThemeScheme(theme) === 'dark' ? 'light' : 'dark';
}

function defaultStorage(): Pick<Storage, 'getItem' | 'setItem'> | null {
	try {
		return typeof localStorage === 'undefined' ? null : localStorage;
	} catch {
		return null;
	}
}

export function readStoredTheme(storage = defaultStorage()): ThemePreference | null {
	if (!storage) return null;
	try {
		const stored = storage.getItem(THEME_STORAGE_KEY);
		return isThemePreference(stored) ? stored : null;
	} catch {
		return null;
	}
}

export function persistTheme(
	theme: ThemePreference,
	storage = defaultStorage()
): void {
	if (!storage) return;
	try {
		storage.setItem(THEME_STORAGE_KEY, theme);
	} catch {
		// Stockage indisponible (mode privé) : le choix reste valable pour la session.
	}
}

/**
 * Écoute `prefers-color-scheme` pour le mode `auto`. Retourne la fonction de
 * désabonnement. #46 branche l'appel sur le sélecteur de thème ; le bouton du
 * shell reste limité à dark/light.
 */
export function watchSystemTheme(
	callback: (prefersLight: boolean) => void,
	win: Window = window
): () => void {
	if (typeof win.matchMedia !== 'function') return () => {};

	const media = win.matchMedia('(prefers-color-scheme: light)');
	const handler = (event: { matches: boolean }) => callback(event.matches);

	if (typeof media.addEventListener === 'function') {
		media.addEventListener('change', handler);
		return () => media.removeEventListener('change', handler);
	}

	// Safari < 14.
	media.addListener(handler);
	return () => media.removeListener(handler);
}

/**
 * Résout et applique le thème stocké, puis ne surveille le système que si le
 * choix est `auto`. Point d'entrée pour #46 (sélecteur complet des thèmes).
 */
export function applyPreferredTheme(
	doc: Document = document,
	win: Window = doc.defaultView ?? window
): () => void {
	const preference = readStoredTheme();
	const theme = resolveTheme(preference, prefersLightTheme(win));
	applyTheme(theme, doc);

	if (preference !== AUTO_THEME) return () => {};

	return watchSystemTheme((prefersLight) => {
		applyTheme(prefersLight ? 'light' : 'dark', doc);
	}, win);
}

// Locales supportées, négociation et sens d'écriture.
//
// Référence : jellyfin/jellyfin-web@6d967b1 `src/lib/globalize/index.js` —
// normalisation `_` → `-` + minuscules, repli `en-us`, liste RTL `ar/fa/ur/he`.

import { LOCALE_FILES, SUPPORTED_LOCALES, normalizeLocaleName } from './locales.generated.js';

export { LOCALE_FILES, SUPPORTED_LOCALES, normalizeLocaleName };

export const FALLBACK_LOCALE = 'en-us';

/**
 * Clé de stockage de la langue, identique à `jellyfin-web` : `userSettings.language()`
 * écrit `language` via `appSettings` (`#getKey` ajoute seulement un préfixe utilisateur
 * quand une session existe). La valeur est la chaîne de locale brute, sans JSON.
 */
export const LOCALE_STORAGE_KEY = 'language';

/** Langues RTL de la référence, testées sur la sous-étiquette primaire. */
export const RTL_LANGUAGES = ['ar', 'fa', 'he', 'ur'] as const;

export type RtlLanguage = (typeof RTL_LANGUAGES)[number];

/** `fr-FR` → `fr` ; conserve la variante (`pt-br`) quand elle existe. */
export function primaryLanguage(code: string): string {
	return normalizeLocaleName(code).split('-')[0] ?? '';
}

export function isRtlLocale(code: string): boolean {
	return (RTL_LANGUAGES as readonly string[]).includes(primaryLanguage(code));
}

/**
 * Choisit une locale disponible : exacte, puis langue de base, pour chaque candidat dans
 * l'ordre (préférence utilisateur, puis `navigator.languages`). Défaut : `en-us`.
 */
export function resolveLocale(
	preference: string | null | undefined,
	languages: readonly string[] = [],
	available: ReadonlySet<string> = SUPPORTED_LOCALES
): string {
	const candidates = [preference, ...languages]
		.filter((value): value is string => typeof value === 'string' && value.length > 0)
		.map(normalizeLocaleName);

	for (const candidate of candidates) {
		if (available.has(candidate)) return candidate;

		const base = candidate.split('-')[0];
		if (base && available.has(base)) return base;
	}

	return FALLBACK_LOCALE;
}

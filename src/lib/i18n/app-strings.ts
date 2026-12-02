import rawAppStrings from './app-strings.json';
import { normalizeLocaleName } from './locales.js';
import type { Catalog } from './types.js';

/**
 * Chaînes propres à Sveltefin, absentes des catalogues Jellyfin (lien d'évitement,
 * libellés des états de connexion, écrans de secours). Les clés sont préfixées `App.`
 * pour ne jamais entrer en collision avec les clés Weblate de la référence.
 */
export const APP_STRINGS = rawAppStrings as Record<string, Catalog>;

export const APP_FALLBACK_LOCALE = 'en-us';

/** Surcouche de la locale : variante exacte, puis langue de base, puis vide. */
export function appStringsFor(code: string): Catalog {
	const normalized = normalizeLocaleName(code);
	return APP_STRINGS[normalized] ?? APP_STRINGS[normalized.split('-')[0] ?? ''] ?? {};
}

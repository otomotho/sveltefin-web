// API publique de l'i18n.
//
// Les composants importent `getI18nStore()` depuis `runtime.js` (module minuscule du
// bundle initial). Ce module complet est chargé par `+layout.ts` avant le premier rendu :
// store, catalogues, formats et surcouche applicative.
//
//   const i18n = getI18nStore();
//   i18n.t('Items');
//   i18n.plural('Items', count);
//   i18n.formatSize(bytes);
//
// Le catalogue n'est jamais embarqué en entier : `setLocale()` déclenche un `import()`
// dynamique de la seule locale demandée.

import { registerI18nStore } from './runtime.js';
import { createI18nStore } from './store.svelte.js';
import type { I18nStore as I18nStoreInstance } from './store.svelte.js';

export type {
	Catalog,
	CatalogLoader,
	Direction,
	FormatDateOptions,
	FormatNumberOptions,
	FormatSizeOptions,
	I18nStoreOptions,
	InitOptions,
	MessageParams,
	PluralCategory,
	SetLocaleOptions
} from './types.js';

export {
	FALLBACK_LOCALE,
	LOCALE_FILES,
	LOCALE_STORAGE_KEY,
	RTL_LANGUAGES,
	SUPPORTED_LOCALES,
	isRtlLocale,
	normalizeLocaleName,
	primaryLanguage,
	resolveLocale
} from './locales.js';

export { loadCatalog, loadLocaleFile } from './locales.generated.js';

export { APP_FALLBACK_LOCALE, APP_STRINGS, appStringsFor } from './app-strings.js';

export { applyDocumentDirection } from './direction.js';

export { formatDate, formatDuration, formatNumber, formatRating, formatSize } from './format.js';

export { I18nStore, createI18nStore, pluralCategory } from './store.svelte.js';
export { getI18nStore } from './runtime.js';

let defaultStore = createI18nStore();
registerI18nStore(defaultStore);

/** Remplace le store (application ou tests) ; `null` réinitialise. */
export function setI18nStore(store: I18nStoreInstance | null): void {
	defaultStore = store ?? createI18nStore();
	registerI18nStore(defaultStore);
}

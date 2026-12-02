// API publique de l'i18n.
//
// `src/lib/i18n/index.js` est l'unique point d'import des composants :
//
//   const i18n = getI18nStore();
//   i18n.t('Items');
//   i18n.plural('Items', count);
//   i18n.formatSize(bytes);
//
// Le catalogue n'est jamais embarqué en entier : `setLocale()` déclenche un `import()`
// dynamique de la seule locale demandée.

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

export { applyDocumentDirection } from './direction.js';

export { formatDate, formatDuration, formatNumber, formatRating, formatSize } from './format.js';

export {
	I18nStore,
	createI18nStore,
	getI18nStore,
	pluralCategory,
	setI18nStore
} from './store.svelte.js';

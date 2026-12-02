/** Catalogue plat clé → chaîne, comme `src/strings/*.json` de la référence. */
export type Catalog = Record<string, string>;

/** Sens d'écriture posé sur `<html dir>`. */
export type Direction = 'ltr' | 'rtl';

export type PluralCategory = 'zero' | 'one' | 'two' | 'few' | 'many' | 'other';

export type MessageParams = Record<string, string | number> | readonly (string | number)[];

export type CatalogLoader = (code: string) => Promise<Catalog>;

export interface I18nStoreOptions {
	/** Injection du chargeur (tests, SSR) ; `loadCatalog` par défaut. */
	loadCatalog?: CatalogLoader;
	/** Signal de développement pour une clé absente des deux dictionnaires. */
	onMissingKey?: (key: string, locale: string) => void;
	/** Document cible ; `document` global par défaut. */
	document?: Document;
	/** Stockage de la préférence ; `localStorage` par défaut. */
	storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
}

export interface InitOptions {
	/** Préférence utilisateur explicite (compte, réglages). */
	preference?: string | null;
	/** Langues du navigateur, dans l'ordre de préférence. */
	languages?: readonly string[];
	document?: Document;
}

export interface SetLocaleOptions {
	/** `false` pour un changement temporaire (navigation, test). */
	persist?: boolean;
	document?: Document;
}

export type FormatDateOptions = Intl.DateTimeFormatOptions;
export type FormatNumberOptions = Intl.NumberFormatOptions;
export interface FormatSizeOptions {
	/** Unités binaires (KiB, MiB, GiB — référence Jellyfin) ou décimales (Ko, Mo, Go). */
	binary?: boolean;
	/** Décimales maximales avant arrondi. */
	precision?: number;
}

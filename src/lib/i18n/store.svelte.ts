// Store i18n réactif (runes Svelte 5).
//
// La locale active et son catalogue sont des `$state` : tout template qui appelle `t()`
// se réexécute après `setLocale()`, sans rechargement de page. Chaque locale est chargée
// par `import()` dynamique (chunk séparé) ; seule la locale active et `en-us` sont chargées.

import { appStringsFor } from './app-strings.js';
import { applyDocumentDirection } from './direction.js';
import * as intl from './format.js';
import {
	FALLBACK_LOCALE,
	LOCALE_STORAGE_KEY,
	isRtlLocale,
	normalizeLocaleName,
	resolveLocale
} from './locales.js';
import { loadCatalog as loadCatalogFile } from './locales.generated.js';
import type {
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

const DEV =
	typeof import.meta !== 'undefined' &&
	Boolean((import.meta as ImportMeta & { env?: { DEV?: boolean } }).env?.DEV);

function defaultOnMissingKey(key: string, locale: string): void {
	if (DEV && typeof console !== 'undefined') {
		console.error(`[i18n] clé absente du dictionnaire : ${key} (${locale})`);
	}
}

function navigatorLanguages(): readonly string[] {
	if (typeof navigator === 'undefined') return [];
	if (navigator.languages?.length) return navigator.languages;
	return navigator.language ? [navigator.language] : [];
}

function defaultStorage(): Pick<Storage, 'getItem' | 'setItem'> | null {
	try {
		return typeof localStorage === 'undefined' ? null : localStorage;
	} catch {
		return null;
	}
}

function formatParam(value: string | number, locale: string): string {
	return typeof value === 'number' ? intl.formatNumber(value, locale) : String(value);
}

function interpolate(template: string, params: MessageParams | undefined, locale: string): string {
	if (!params) return template;

	if (Array.isArray(params)) {
		return template.replace(/\{(\d+)\}/g, (match, index: string) => {
			const value = params[Number(index)];
			return value === undefined ? match : formatParam(value, locale);
		});
	}

	return template.replace(/\{([^{}]+)\}/g, (match, name: string) => {
		const value = (params as Record<string, string | number>)[name];
		return value === undefined ? match : formatParam(value, locale);
	});
}

function withCount(params: MessageParams | undefined, count: number): MessageParams {
	return Array.isArray(params) ? [count, ...params] : { 0: count, ...(params ?? {}) };
}

/** Catégorie de pluriel ICU de la locale (`one`, `few`, `many`, …). */
export function pluralCategory(locale: string, count: number): PluralCategory {
	try {
		return new Intl.PluralRules(locale).select(count) as PluralCategory;
	} catch {
		return 'other';
	}
}

export class I18nStore {
	#locale = $state(FALLBACK_LOCALE);
	#catalog = $state.raw<Catalog>({});
	#fallback = $state.raw<Catalog>({});
	#ready = $state(false);
	#missing = $state.raw<string[]>([]);

	#loadCatalog: CatalogLoader;
	#onMissingKey: (key: string, locale: string) => void;
	#document: Document | undefined;
	#storage: Pick<Storage, 'getItem' | 'setItem'> | null;

	constructor(options: I18nStoreOptions = {}) {
		this.#loadCatalog = options.loadCatalog ?? loadCatalogFile;
		this.#onMissingKey = options.onMissingKey ?? defaultOnMissingKey;
		this.#document = options.document ?? (typeof document === 'undefined' ? undefined : document);
		this.#storage = options.storage === undefined ? defaultStorage() : options.storage;
	}

	get locale(): string {
		return this.#locale;
	}

	get direction(): Direction {
		return isRtlLocale(this.#locale) ? 'rtl' : 'ltr';
	}

	get ready(): boolean {
		return this.#ready;
	}

	/** Clés absentes de la locale active **et** de en-us, signalées une fois. */
	get missingKeys(): readonly string[] {
		return this.#missing;
	}

	/** Résout et charge la locale : préférence > navigateur > en-us. */
	async init(options: InitOptions = {}): Promise<void> {
		const preference = options.preference ?? this.#readStored();
		const languages = options.languages ?? navigatorLanguages();
		const code = resolveLocale(preference, languages);

		await this.#load(code);
		this.#applyDirection(options.document);
		this.#ready = true;
	}

	/** Change de langue à chaud ; seules les locales demandées sont chargées. */
	async setLocale(code: string, options: SetLocaleOptions = {}): Promise<void> {
		const target = resolveLocale(code, []);

		await this.#load(target);
		if (options.persist !== false) this.#persist(target);
		this.#applyDirection(options.document);
		this.#ready = true;
	}

	has(key: string): boolean {
		return key in this.#catalog || key in this.#fallback;
	}

	/** Traduit une clé ; repli en-us si la traduction manque, clé brute en dernier recours. */
	t(key: string, params?: MessageParams): string {
		const template = this.#catalog[key] ?? this.#fallback[key];

		if (template === undefined) {
			this.#reportMissing(key);
			return key;
		}

		return interpolate(template, params, this.#locale);
	}

	/**
	 * Choisit la variante de pluriel ICU (`.one`, `.few`, `.many`, `.other`) puis retombe
	 * sur la clé de base. `{0}` reçoit le nombre.
	 */
	plural(key: string, count: number, params?: MessageParams): string {
		const category = pluralCategory(this.#locale, count);
		const candidates = [`${key}.${category}`, `${key}_${category}`, `${key}.other`, key];

		for (const candidate of candidates) {
			if (candidate in this.#catalog || candidate in this.#fallback) {
				return this.t(candidate, withCount(params, count));
			}
		}

		this.#reportMissing(key);
		return key;
	}

	formatNumber(value: number, options?: FormatNumberOptions): string {
		return intl.formatNumber(value, this.#locale, options);
	}

	formatDate(value: Date | number | string, options?: FormatDateOptions): string {
		return intl.formatDate(value, this.#locale, options);
	}

	formatDuration(seconds: number, style: 'short' | 'long' = 'short'): string {
		return intl.formatDuration(seconds, this.#locale, style);
	}

	formatSize(bytes: number, options?: FormatSizeOptions): string {
		return intl.formatSize(bytes, this.#locale, options);
	}

	formatRating(value: number): string {
		return intl.formatRating(value, this.#locale);
	}

	async #load(code: string): Promise<void> {
		const normalized = normalizeLocaleName(code);
		const [active, fallback] = await Promise.all([
			normalized === FALLBACK_LOCALE ? Promise.resolve<Catalog>({}) : this.#safeLoad(normalized),
			this.#safeLoad(FALLBACK_LOCALE)
		]);

		// Les chaînes propres à Sveltefin (états de connexion, lien d'évitement) complètent
		// les catalogues Jellyfin sans jamais modifier les fichiers de la référence.
		this.#fallback = { ...fallback, ...appStringsFor(FALLBACK_LOCALE) };
		this.#catalog =
			normalized === FALLBACK_LOCALE ? this.#fallback : { ...active, ...appStringsFor(normalized) };
		this.#locale = normalized;
		this.#missing = [];
	}

	async #safeLoad(code: string): Promise<Catalog> {
		try {
			return await this.#loadCatalog(code);
		} catch {
			return {};
		}
	}

	#reportMissing(key: string): void {
		if (!this.#missing.includes(key)) this.#missing = [...this.#missing, key];
		this.#onMissingKey(key, this.#locale);
	}

	#applyDirection(doc?: Document): void {
		const target = doc ?? this.#document;
		if (target) applyDocumentDirection(target, this.#locale);
	}

	#readStored(): string | null {
		try {
			return this.#storage?.getItem(LOCALE_STORAGE_KEY) ?? null;
		} catch {
			return null;
		}
	}

	#persist(code: string): void {
		try {
			this.#storage?.setItem(LOCALE_STORAGE_KEY, code);
		} catch {
			// Stockage indisponible (mode privé) : la langue reste valable pour la session.
		}
	}
}

export function createI18nStore(options: I18nStoreOptions = {}): I18nStore {
	return new I18nStore(options);
}

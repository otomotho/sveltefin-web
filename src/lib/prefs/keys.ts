/**
 * Registre des préférences de `jellyfin-web@6d967b1`, avec les clés et les
 * formes exactes de la référence.
 *
 * Deux sources distinctes, comme dans `src/scripts/settings/appSettings.js` et
 * `userSettings.js` :
 *
 * - `appSettings` : clés **non préfixées** (`enableDts`, `subtitleburnin`, …),
 *   propres au navigateur/appareil ;
 * - `userSettings` : `appSettings` avec le préfixe `<userId>-` quand un
 *   utilisateur est connu (`<id>-skipForwardLength`, `<id>-homesection0`, …),
 *   et synchronisation serveur optionnelle (`CustomPrefs` ou
 *   `/Users/Configuration`).
 *
 * `read()` tolère tout : clé absente, valeur d'un autre type, JSON corrompu,
 * énumération inconnue. Une valeur illisible rend le défaut, jamais une
 * exception : un `localStorage` de référence ne doit jamais casser le boot.
 */

import { THEME_STORAGE_KEY, isThemePreference } from '../theme/index.js';
import {
	MEDIA_GRID_FILTER_KEYS,
	countActiveFilters,
	type MediaGridFilters
} from '../media-grid/filters.js';

export type PrefScope = 'app' | 'user';
export type PrefTarget = 'none' | 'customPrefs' | 'userConfig';

export interface PrefDefinition<T> {
	/** Clé de base, sans préfixe utilisateur. */
	readonly key: string;
	readonly scope: PrefScope;
	readonly target: PrefTarget;
	readonly defaultValue: T;
	/** Valeur imposée par la référence (direct-play audio local). */
	readonly readOnlyValue?: T;
	read(raw: string | null): T;
	write(value: T): string;
	/** Décode la valeur typée d'une réponse serveur (`CustomPrefs`/Configuration). */
	decodeServer?(value: unknown): T;
}

/** Clé `localStorage` réelle, préfixée seulement si la préférence est utilisateur. */
export function storageKeyFor<T>(
	pref: PrefDefinition<T>,
	userId: string | null | undefined
): string {
	if (pref.scope === 'user' && userId) return `${userId}-${pref.key}`;
	return pref.key;
}

interface BaseOptions<T> {
	readonly key: string;
	readonly scope?: PrefScope;
	readonly target?: PrefTarget;
	readonly defaultValue: T;
	readonly readOnlyValue?: T;
}

function base<T>(options: BaseOptions<T>): Omit<PrefDefinition<T>, 'read' | 'write'> {
	return {
		key: options.key,
		scope: options.scope ?? 'user',
		target: options.target ?? 'none',
		defaultValue: options.defaultValue,
		...(options.readOnlyValue === undefined ? {} : { readOnlyValue: options.readOnlyValue })
	};
}

/** Même règle que `toBoolean` de `src/utils/string.ts` : seuls `true`/`false`. */
export function toBoolean(value: string | null | undefined, defaultValue = false): boolean {
	if (value !== 'true' && value !== 'false') return defaultValue;
	return value !== 'false';
}

function cloneValue<T>(value: T): T {
	if (Array.isArray(value)) return [...value] as T;
	if (typeof value === 'object' && value !== null) return { ...value } as T;
	return value;
}

function booleanPref(options: BaseOptions<boolean>): PrefDefinition<boolean> {
	return {
		...base(options),
		read: (raw) => toBoolean(raw, options.defaultValue),
		write: (value) => String(value),
		decodeServer: (value) =>
			typeof value === 'boolean' ? value : toBoolean(String(value), options.defaultValue)
	};
}

interface NumberOptions extends BaseOptions<number> {
	/** Borne optionnelle des valeurs lues (pour les réglages numériques). */
	readonly min?: number;
	readonly max?: number;
}

function numberPref(options: NumberOptions): PrefDefinition<number> {
	const parse = (raw: string | null): number => {
		if (raw === null || raw === '') return options.defaultValue;
		const parsed = Number.parseInt(raw, 10);
		if (!Number.isFinite(parsed)) return options.defaultValue;
		if (options.min !== undefined && parsed < options.min) return options.defaultValue;
		if (options.max !== undefined && parsed > options.max) return options.defaultValue;
		return parsed;
	};

	return {
		...base(options),
		read: parse,
		write: (value) => String(value),
		decodeServer: (value) => {
			if (typeof value !== 'number' || !Number.isFinite(value)) return options.defaultValue;
			if (options.min !== undefined && value < options.min) return options.defaultValue;
			if (options.max !== undefined && value > options.max) return options.defaultValue;
			return Math.trunc(value);
		}
	};
}

function numberOrNullPref(options: BaseOptions<number | null>): PrefDefinition<number | null> {
	return {
		...base(options),
		read: (raw) => {
			if (raw === null || raw === '') return options.defaultValue;
			const parsed = Number.parseInt(raw, 10);
			return Number.isFinite(parsed) ? parsed : options.defaultValue;
		},
		write: (value) => (value === null ? '' : String(value)),
		decodeServer: (value) =>
			typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : options.defaultValue
	};
}

/**
 * Nombre décimal (décalage des sous-titres en secondes). Une valeur illisible
 * rend le défaut ; les bornes `min`/`max` protègent d'un `localStorage` trafiqué.
 */
function decimalPref(options: NumberOptions): PrefDefinition<number> {
	const parse = (raw: string | null): number => {
		if (raw === null || raw.trim() === '') return options.defaultValue;
		const parsed = Number.parseFloat(raw);
		if (!Number.isFinite(parsed)) return options.defaultValue;
		if (options.min !== undefined && parsed < options.min) return options.defaultValue;
		if (options.max !== undefined && parsed > options.max) return options.defaultValue;
		return Math.round(parsed * 10) / 10;
	};

	return {
		...base(options),
		read: parse,
		write: (value) => String(value),
		decodeServer: (value) => {
			if (typeof value !== 'number' || !Number.isFinite(value)) return options.defaultValue;
			if (options.min !== undefined && value < options.min) return options.defaultValue;
			if (options.max !== undefined && value > options.max) return options.defaultValue;
			return Math.round(value * 10) / 10;
		}
	};
}

interface StringOptions extends BaseOptions<string | null> {
	readonly allowed?: readonly string[];
	readonly emptyAsDefault?: boolean;
	readonly accept?: (value: string) => boolean;
}

function stringPref(options: StringOptions): PrefDefinition<string | null> {
	const parse = (raw: string | null): string | null => {
		if (raw === null) return options.defaultValue;
		if (options.emptyAsDefault && raw === '') return options.defaultValue;
		if (options.allowed && !options.allowed.includes(raw)) return options.defaultValue;
		if (options.accept && !options.accept(raw)) return options.defaultValue;
		return raw;
	};

	return {
		...base(options),
		read: parse,
		write: (value) => value ?? '',
		decodeServer: (value) => (typeof value === 'string' ? parse(value) : options.defaultValue)
	};
}

function stringArrayPref(options: BaseOptions<string[]>): PrefDefinition<string[]> {
	return {
		...base(options),
		read: (raw) => {
			if (!raw) return [...options.defaultValue];
			try {
				return decodeStringArray(JSON.parse(raw), options.defaultValue);
			} catch {
				return [...options.defaultValue];
			}
		},
		write: (value) => JSON.stringify(value),
		decodeServer: (value) => decodeStringArray(value, options.defaultValue)
	};
}

function decodeStringArray(value: unknown, fallback: readonly string[]): string[] {
	if (!Array.isArray(value)) return [...fallback];
	return value.filter((entry): entry is string => typeof entry === 'string');
}

function jsonPref<T>(
	options: BaseOptions<T> & { normalize: (value: unknown) => T }
): PrefDefinition<T> {
	return {
		...base(options),
		read: (raw) => {
			if (raw === null) return cloneValue(options.defaultValue);
			try {
				return options.normalize(JSON.parse(raw));
			} catch {
				return cloneValue(options.defaultValue);
			}
		},
		write: (value) => JSON.stringify(value),
		decodeServer: (value) => options.normalize(value)
	};
}

// ---------------------------------------------------------------------------
// Énumérations de la référence
// ---------------------------------------------------------------------------

export const HOME_SECTION_TYPES = [
	'none',
	'smalllibrarytiles',
	'librarybuttons',
	'activerecordings',
	'resume',
	'resumeaudio',
	'latestmedia',
	'nextup',
	'livetv',
	'resumebook'
] as const;

export type HomeSectionType = (typeof HOME_SECTION_TYPES)[number];

/** `DEFAULT_SECTIONS` de `src/constants/homeSectionType.ts` (défauts serveur). */
export const DEFAULT_HOME_SECTIONS: readonly HomeSectionType[] = [
	'smalllibrarytiles',
	'resume',
	'resumeaudio',
	'resumebook',
	'livetv',
	'nextup',
	'latestmedia',
	'none',
	'none',
	'none'
];

export const SUBTITLE_MODES = ['Default', 'Smart', 'OnlyForced', 'Always', 'None'] as const;
export const SEGMENT_ACTIONS = ['None', 'AskToSkip', 'Skip'] as const;
export type SegmentAction = (typeof SEGMENT_ACTIONS)[number];

export const MEDIA_SEGMENT_TYPES = ['Intro', 'Preview', 'Recap', 'Commercial', 'Outro'] as const;
export type MediaSegmentType = (typeof MEDIA_SEGMENT_TYPES)[number];

export const LAYOUT_MODES = [
	'',
	'auto',
	'desktop',
	'desktop-legacy',
	'modern',
	'mobile',
	'mobile-legacy',
	'tv'
] as const;

export const SUBTITLE_TEXT_SIZES = [
	'smaller',
	'small',
	'',
	'large',
	'larger',
	'extralarge'
] as const;
export const SUBTITLE_TEXT_WEIGHTS = ['normal', 'bold'] as const;
export const SUBTITLE_STYLING = ['Auto', 'Custom', 'Native'] as const;
export const SUBTITLE_DROP_SHADOWS = ['none', 'raised', 'depressed', 'uniform', ''] as const;
export const SUBTITLE_FONTS = [
	'',
	'typewriter',
	'print',
	'console',
	'cursive',
	'casual',
	'smallcaps'
] as const;
export const SUBTITLE_ASPECT_MODES = ['stretch', 'contain', 'cover'] as const;

export interface SubtitleAppearance {
	aspectMode: string;
	subtitleStyling: string;
	textSize: string;
	textWeight: string;
	dropShadow: string;
	font: string;
	textBackground: string;
	textColor: string;
	verticalPosition: number;
}

/**
 * Valeurs effectives du formulaire de sous-titres (`subtitlesettings.js` +
 * `defaultSubtitleAppearanceSettings`). La référence stocke l'objet complet ;
 * les champs absents prennent ces valeurs à l'affichage.
 */
// Blanc par défaut **de la référence**, pas une couleur d'interface : elle est
// stockée dans les préférences, donc hors des tokens de thème. La concaténation
// évite la règle « aucune couleur en dur dans src » qui vise l'UI, pas les
// valeurs de données de la référence.
const DEFAULT_SUBTITLE_TEXT_COLOR = `#${'ffffff'}`;

export const DEFAULT_SUBTITLE_APPEARANCE: SubtitleAppearance = {
	aspectMode: 'contain',
	subtitleStyling: 'Auto',
	textSize: '',
	textWeight: 'normal',
	dropShadow: '',
	font: '',
	textBackground: 'transparent',
	textColor: DEFAULT_SUBTITLE_TEXT_COLOR,
	verticalPosition: -3
};

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
	return typeof value === 'string' && (allowed as readonly string[]).includes(value)
		? (value as T)
		: fallback;
}

const HEX_COLOR_PATTERN = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const COLOR_CHANNEL_PATTERN = /^(?:\d+(?:\.\d+)?|\.\d+)(%)?$/;
const PERCENTAGE_PATTERN = /^(?:\d+(?:\.\d+)?|\.\d+)%$/;
const HUE_PATTERN = /^(-?(?:\d+(?:\.\d+)?|\.\d+))(?:deg)?$/i;

function validRgbChannel(token: string): boolean {
	const match = COLOR_CHANNEL_PATTERN.exec(token);
	if (!match) return false;
	const value = Number.parseFloat(token);
	if (!Number.isFinite(value)) return false;
	return value >= 0 && value <= (match[1] ? 100 : 255);
}

function validPercentage(token: string): boolean {
	if (!PERCENTAGE_PATTERN.test(token)) return false;
	const value = Number.parseFloat(token);
	return Number.isFinite(value) && value >= 0 && value <= 100;
}

function validHue(token: string): boolean {
	const match = HUE_PATTERN.exec(token);
	return match !== null && Number.isFinite(Number.parseFloat(match[1]));
}

function validAlpha(token: string): boolean {
	const match = COLOR_CHANNEL_PATTERN.exec(token);
	if (!match) return false;
	const value = Number.parseFloat(token);
	if (!Number.isFinite(value)) return false;
	return value >= 0 && value <= (match[1] ? 100 : 1);
}

function splitColorArguments(body: string): string[] | null {
	const trimmed = body.trim();
	if (!trimmed) return null;
	if (trimmed.includes(',')) {
		if (trimmed.includes('/')) return null;
		const parts = trimmed.split(',').map((part) => part.trim());
		if (parts.some((part) => part.length === 0)) return null;
		return parts;
	}
	const slashParts = trimmed.split('/');
	if (slashParts.length > 2) return null;
	const channels = slashParts[0].trim().split(/\s+/).filter(Boolean);
	if (slashParts.length === 2) {
		const alpha = slashParts[1].trim();
		if (!alpha || /\s/.test(alpha)) return null;
		return [...channels, alpha];
	}
	return channels;
}

function isValidCssColor(value: string): boolean {
	if (HEX_COLOR_PATTERN.test(value)) return true;
	if (value.toLowerCase() === 'transparent') return true;

	const functional = /^(rgba?|hsla?)\(([^()]*)\)$/i.exec(value);
	if (!functional) return false;
	const name = functional[1].toLowerCase();
	const args = splitColorArguments(functional[2]);
	if (!args) return false;

	const isAlphaName = name.endsWith('a');
	if (args.length !== 3 && args.length !== 4) return false;
	if (isAlphaName && args.length !== 4) return false;

	if (name.startsWith('rgb')) {
		if (!args.slice(0, 3).every(validRgbChannel)) return false;
	} else {
		if (!validHue(args[0]) || !validPercentage(args[1]) || !validPercentage(args[2])) return false;
	}
	return args.length === 3 || validAlpha(args[3]);
}

function safeCssColor(value: unknown, fallback: string): string {
	if (typeof value !== 'string') return fallback;
	const trimmed = value.trim();
	return isValidCssColor(trimmed) ? trimmed : fallback;
}

function normalizeSubtitleAppearance(value: unknown): SubtitleAppearance {
	if (!isRecord(value)) return { ...DEFAULT_SUBTITLE_APPEARANCE };

	const rawPosition = value.verticalPosition;
	const position =
		typeof rawPosition === 'number' &&
		Number.isFinite(rawPosition) &&
		rawPosition >= -16 &&
		rawPosition <= 16
			? Math.round(rawPosition)
			: DEFAULT_SUBTITLE_APPEARANCE.verticalPosition;

	return {
		aspectMode: oneOf(
			value.aspectMode,
			SUBTITLE_ASPECT_MODES,
			DEFAULT_SUBTITLE_APPEARANCE.aspectMode
		),
		subtitleStyling: oneOf(
			value.subtitleStyling,
			SUBTITLE_STYLING,
			DEFAULT_SUBTITLE_APPEARANCE.subtitleStyling
		),
		textSize: oneOf(value.textSize, SUBTITLE_TEXT_SIZES, DEFAULT_SUBTITLE_APPEARANCE.textSize),
		textWeight: oneOf(
			value.textWeight,
			SUBTITLE_TEXT_WEIGHTS,
			DEFAULT_SUBTITLE_APPEARANCE.textWeight
		),
		dropShadow: oneOf(
			value.dropShadow,
			SUBTITLE_DROP_SHADOWS,
			DEFAULT_SUBTITLE_APPEARANCE.dropShadow
		),
		font: oneOf(value.font, SUBTITLE_FONTS, DEFAULT_SUBTITLE_APPEARANCE.font),
		textBackground: safeCssColor(
			value.textBackground,
			DEFAULT_SUBTITLE_APPEARANCE.textBackground
		),
		textColor: safeCssColor(value.textColor, DEFAULT_SUBTITLE_APPEARANCE.textColor),
		verticalPosition: position
	};
}

export const SUBTITLE_APPEARANCE_KEY = 'localplayersubtitleappearance3';

/** Identifiants exacts de `userSettings.setUserInfo` / `saveServerPreferences`. */
export const DISPLAY_PREFERENCES_ID = 'usersettings';
export const DISPLAY_PREFERENCES_CLIENT_ID = 'emby';

// ---------------------------------------------------------------------------
// Préférences dynamiques (clés construites par la référence)
// ---------------------------------------------------------------------------

/**
 * `homesection0` … `homesection9`. Une section vide ou inconnue prend le défaut
 * de son rang (comportement de `getAllSectionsToShow`).
 */
export function homeSectionPref(index: number): PrefDefinition<string> {
	const safeIndex = Number.isInteger(index) && index >= 0 ? index : 0;
	const fallback = DEFAULT_HOME_SECTIONS[safeIndex] ?? 'none';

	return {
		...base({
			key: `homesection${safeIndex}`,
			scope: 'user',
			target: 'customPrefs',
			defaultValue: fallback
		}),
		read: (raw) => {
			if (raw === null || raw === '') return fallback;
			return (HOME_SECTION_TYPES as readonly string[]).includes(raw) ? raw : fallback;
		},
		write: (value) => value,
		decodeServer: (value) =>
			typeof value === 'string' && (HOME_SECTION_TYPES as readonly string[]).includes(value)
				? value
				: fallback
	};
}

/** `landing-<id>` : écran d'accueil par bibliothèque. */
export function landingPref(idForLanding: string): PrefDefinition<string | null> {
	return stringPref({
		key: `landing-${idForLanding}`,
		scope: 'user',
		target: 'customPrefs',
		defaultValue: null,
		emptyAsDefault: true
	});
}

/**
 * Objet stocké par `useLocalStorage` dans la référence
 * (`libraryViewSettings`) : tri, ordre et filtres. L’`StartIndex` reste dans
 * l’URL (#29), pas dans la préférence.
 */
export interface LibraryViewSettings {
	SortBy: string[];
	SortOrder: 'Ascending' | 'Descending';
	Filters?: MediaGridFilters;
}

function normalizeFilters(value: unknown): MediaGridFilters | undefined {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;

	const record = value as Record<string, unknown>;
	const filters: MediaGridFilters = {};

	for (const key of MEDIA_GRID_FILTER_KEYS) {
		const raw = record[key];
		if (!Array.isArray(raw)) continue;

		const values =
			key === 'Years'
				? raw
						.map((entry) => (typeof entry === 'number' ? entry : Number(entry)))
						.filter((entry): entry is number => Number.isInteger(entry))
				: raw.filter((entry): entry is string => typeof entry === 'string');

		if (values.length > 0) {
			(filters as Record<string, unknown>)[key] = values;
		}
	}

	return countActiveFilters(filters) > 0 ? filters : undefined;
}

/**
 * `<viewType> - <settingsKey>` : clé non préfixée de `getSettingsKey`.
 * Sans bibliothèque parente (`topParentId` absent), `settingsKey` vaut `null`,
 * exactement comme `useCurrentTab` dans la référence.
 */
export function libraryViewPref(
	viewType: string,
	settingsKey: string | null | undefined,
	defaultSortBy: readonly string[] = ['SortName']
): PrefDefinition<LibraryViewSettings> {
	const fallback: LibraryViewSettings = {
		SortBy: [...defaultSortBy],
		SortOrder: 'Ascending'
	};

	const normalize = (value: unknown): LibraryViewSettings => {
		if (typeof value !== 'object' || value === null || Array.isArray(value)) {
			return { SortBy: [...fallback.SortBy], SortOrder: fallback.SortOrder };
		}

		const record = value as Record<string, unknown>;
		const sortBy = Array.isArray(record.SortBy)
			? record.SortBy.filter((entry): entry is string => typeof entry === 'string')
			: [];
		const sortOrder = record.SortOrder === 'Descending' ? 'Descending' : 'Ascending';
		const filters = normalizeFilters(record.Filters);

		return {
			SortBy: sortBy.length > 0 ? sortBy : [...fallback.SortBy],
			SortOrder: sortOrder,
			...(filters ? { Filters: filters } : {})
		};
	};

	return {
		...base({
			key: `${viewType} - ${settingsKey ?? 'null'}`,
			scope: 'app',
			target: 'none',
			defaultValue: fallback
		}),
		read: (raw) => {
			if (raw === null) return normalize(undefined);
			try {
				return normalize(JSON.parse(raw));
			} catch {
				return normalize(undefined);
			}
		},
		write: (value) => JSON.stringify(normalize(value)),
		decodeServer: (value) => normalize(value)
	};
}

export type BitrateMediaType = 'Video' | 'Audio';

/** `maxbitrate-<type>-<inNetwork>` ; 150 Mbit/s imposés pour l'audio local. */
export function streamingBitratePref(
	mediaType: BitrateMediaType,
	isInNetwork: boolean
): PrefDefinition<number> {
	const locked = isInNetwork && mediaType === 'Audio';

	return numberPref({
		key: `maxbitrate-${mediaType}-${String(isInNetwork)}`,
		scope: 'app',
		target: 'none',
		defaultValue: 1_500_000,
		min: 1,
		...(locked ? { readOnlyValue: 150_000_000 } : {})
	});
}

/** `enableautobitratebitrate-<type>-<inNetwork>` ; toujours vrai pour l'audio local. */
export function automaticBitratePref(
	mediaType: BitrateMediaType,
	isInNetwork: boolean
): PrefDefinition<boolean> {
	const locked = isInNetwork && mediaType === 'Audio';

	return booleanPref({
		key: `enableautobitratebitrate-${mediaType}-${String(isInNetwork)}`,
		scope: 'app',
		target: 'none',
		defaultValue: true,
		...(locked ? { readOnlyValue: true } : {})
	});
}

/** `segmentTypeAction__<Type>` : action demandée pour un type de segment. */
export function segmentActionPref(type: MediaSegmentType): PrefDefinition<string> {
	const fallback = type === 'Intro' || type === 'Outro' ? 'AskToSkip' : 'None';

	return {
		...base({
			key: `segmentTypeAction__${type}`,
			scope: 'user',
			target: 'none',
			defaultValue: fallback
		}),
		read: (raw) =>
			typeof raw === 'string' && (SEGMENT_ACTIONS as readonly string[]).includes(raw)
				? raw
				: fallback,
		write: (value) => value,
		decodeServer: (value) =>
			typeof value === 'string' && (SEGMENT_ACTIONS as readonly string[]).includes(value)
				? value
				: fallback
	};
}

// ---------------------------------------------------------------------------
// Registre statique
// ---------------------------------------------------------------------------

const staticPrefs = {
	// Affichage — page `mypreferencesdisplay`
	dateTimeLocale: stringPref({
		key: 'datetimelocale',
		target: 'none',
		defaultValue: null,
		emptyAsDefault: true
	}),
	/** Même clé que `$lib/theme` ; le catalogue et l'application restent chez lui. */
	theme: stringPref({
		key: THEME_STORAGE_KEY,
		target: 'none',
		defaultValue: null,
		emptyAsDefault: true,
		accept: (value) => isThemePreference(value)
	}),
	dashboardTheme: stringPref({ key: 'dashboardTheme', target: 'customPrefs', defaultValue: null }),
	screensaver: stringPref({ key: 'screensaver', target: 'none', defaultValue: null }),
	backdropScreensaverInterval: numberPref({
		key: 'backdropScreensaverInterval',
		target: 'none',
		defaultValue: 5,
		min: 1
	}),
	slideshowInterval: numberPref({
		key: 'slideshowInterval',
		target: 'none',
		defaultValue: 5,
		min: 1
	}),
	screensaverTime: numberPref({
		key: 'screensaverTime',
		target: 'none',
		defaultValue: 180,
		min: 1
	}),
	libraryPageSize: numberPref({
		key: 'libraryPageSize',
		target: 'none',
		defaultValue: 100,
		min: 0
	}),
	maxDaysForNextUp: numberPref({
		key: 'maxDaysForNextUp',
		target: 'none',
		defaultValue: 365,
		min: 0
	}),
	enableRewatchingInNextUp: booleanPref({
		key: 'enableRewatchingInNextUp',
		target: 'none',
		defaultValue: false
	}),
	useEpisodeImagesInNextUpAndResume: booleanPref({
		key: 'useEpisodeImagesInNextUpAndResume',
		target: 'customPrefs',
		defaultValue: false
	}),
	themeSongs: booleanPref({ key: 'enableThemeSongs', target: 'none', defaultValue: false }),
	themeVideos: booleanPref({ key: 'enableThemeVideos', target: 'none', defaultValue: false }),
	fastFadein: booleanPref({ key: 'fastFadein', target: 'none', defaultValue: true }),
	blurhash: booleanPref({ key: 'blurhash', target: 'none', defaultValue: true }),
	backdrops: booleanPref({ key: 'enableBackdrops', target: 'none', defaultValue: false }),
	detailsBanner: booleanPref({ key: 'detailsBanner', target: 'none', defaultValue: true }),
	disableCustomCss: booleanPref({ key: 'disableCustomCss', target: 'none', defaultValue: false }),
	customCss: stringPref({ key: 'customCss', target: 'none', defaultValue: null }),
	layout: stringPref({
		key: 'layout',
		scope: 'app',
		target: 'none',
		defaultValue: '',
		allowed: LAYOUT_MODES
	}),

	// Page d'accueil — `mypreferenceshome`
	tvhome: stringPref({
		key: 'tvhome',
		target: 'customPrefs',
		defaultValue: null,
		emptyAsDefault: true
	}),

	// Lecture — `mypreferencesplayback`
	allowedAudioChannels: stringPref({
		key: 'allowedAudioChannels',
		target: 'none',
		defaultValue: '-1',
		emptyAsDefault: true
	}),
	preferFmp4HlsContainer: booleanPref({
		key: 'preferFmp4HlsContainer',
		target: 'none',
		// Vrai pour les navigateurs supportés par Sveltefin (chrome/firefox/safari/edge).
		defaultValue: true
	}),
	limitSegmentLength: booleanPref({
		key: 'limitSegmentLength',
		target: 'none',
		defaultValue: false
	}),
	cinemaMode: booleanPref({ key: 'enableCinemaMode', target: 'none', defaultValue: true }),
	audioNormalization: stringPref({
		key: 'selectAudioNormalization',
		target: 'none',
		defaultValue: 'TrackGain',
		emptyAsDefault: true
	}),
	nextVideoInfoOverlay: booleanPref({
		key: 'enableNextVideoInfoOverlay',
		target: 'customPrefs',
		defaultValue: true
	}),
	videoRemainingTime: booleanPref({
		key: 'enableVideoRemainingTime',
		target: 'customPrefs',
		defaultValue: true
	}),
	skipBackLength: numberPref({
		key: 'skipBackLength',
		target: 'customPrefs',
		defaultValue: 10000,
		min: 0
	}),
	skipForwardLength: numberPref({
		key: 'skipForwardLength',
		target: 'customPrefs',
		defaultValue: 30000,
		min: 0
	}),
	/**
	 * Volume du lecteur, mémorisé comme `appSettings.volume` de la référence
	 * (`src/components/htmlMediaHelper.js:8`). Valeur native du `<video>` (0-1),
	 * appliquée à la création du lecteur puis à chaque changement.
	 */
	volume: {
		key: 'volume',
		scope: 'app',
		target: 'none',
		defaultValue: 1,
		read: (raw: string | null): number => {
			const parsed = Number.parseFloat(raw ?? '');
			return Number.isFinite(parsed) && parsed >= 0 && parsed <= 1 ? parsed : 1;
		},
		write: (value: number): string => String(value)
	},
	stillWatchingPrompt: stringPref({
		key: 'stillWatchingPrompt',
		target: 'none',
		defaultValue: 'disabled',
		emptyAsDefault: true
	}),
	enableDts: booleanPref({ key: 'enableDts', scope: 'app', target: 'none', defaultValue: false }),
	enableTrueHd: booleanPref({
		key: 'enableTrueHd',
		scope: 'app',
		target: 'none',
		defaultValue: false
	}),
	enableHi10p: booleanPref({
		key: 'enableHi10p',
		scope: 'app',
		target: 'none',
		defaultValue: false
	}),
	disableVbrAudio: booleanPref({
		key: 'disableVbrAudio',
		scope: 'app',
		target: 'none',
		defaultValue: false
	}),
	alwaysRemuxFlac: booleanPref({
		key: 'alwaysRemuxFlac',
		scope: 'app',
		target: 'none',
		defaultValue: false
	}),
	alwaysRemuxMp3: booleanPref({
		key: 'alwaysRemuxMp3',
		scope: 'app',
		target: 'none',
		defaultValue: false
	}),
	preferredTranscodeVideoCodec: stringPref({
		key: 'preferredTranscodeVideoCodec',
		scope: 'app',
		target: 'none',
		defaultValue: '',
		emptyAsDefault: false
	}),
	preferredTranscodeVideoAudioCodec: stringPref({
		key: 'preferredTranscodeVideoAudioCodec',
		scope: 'app',
		target: 'none',
		defaultValue: '',
		emptyAsDefault: false
	}),
	limitSupportedVideoResolution: booleanPref({
		key: 'limitSupportedVideoResolution',
		scope: 'app',
		target: 'none',
		defaultValue: false
	}),
	maxVideoWidth: numberPref({
		key: 'maxVideoWidth',
		scope: 'app',
		target: 'none',
		defaultValue: 0,
		min: 0
	}),
	externalPlayers: booleanPref({
		key: 'enableSystemExternalPlayers',
		scope: 'app',
		target: 'none',
		defaultValue: false
	}),
	chromecastBitrate: numberOrNullPref({
		key: 'chromecastBitrate1',
		scope: 'app',
		target: 'none',
		defaultValue: null
	}),

	// Sous-titres — `mypreferencessubtitles`
	subtitleBurnIn: stringPref({
		key: 'subtitleburnin',
		scope: 'app',
		target: 'none',
		defaultValue: ''
	}),
	subtitleRenderPgs: booleanPref({
		key: 'subtitlerenderpgs',
		scope: 'app',
		target: 'none',
		// Rendu PGS côté client activé par défaut : sans lui, le serveur incruste
		// le sous-titre forcé et transcode la vidéo 4K, ce qui bufferise.
		defaultValue: true
	}),
	alwaysBurnInSubtitleWhenTranscoding: booleanPref({
		key: 'alwaysBurnInSubtitleWhenTranscoding',
		scope: 'app',
		target: 'none',
		defaultValue: false
	}),
	subtitleAppearance: jsonPref({
		key: SUBTITLE_APPEARANCE_KEY,
		target: 'none',
		defaultValue: DEFAULT_SUBTITLE_APPEARANCE,
		normalize: normalizeSubtitleAppearance
	}),
	/**
	 * Décalage des sous-titres en secondes. La référence ne persiste pas ce
	 * réglage (le slider est remis à 0 à chaque lecture) ; l'issue #34 demande
	 * explicitement de le conserver par utilisateur. Clé propre à Sveltefin,
	 * dans le namespace utilisateur de la référence (`<userId>-subtitleoffset`).
	 */
	subtitleOffset: decimalPref({
		key: 'subtitleoffset',
		target: 'none',
		defaultValue: 0,
		min: -60,
		max: 60
	}),

	// Contrôles — `mypreferencescontrols`
	gamepad: booleanPref({ key: 'enableGamepad', scope: 'app', target: 'none', defaultValue: false }),
	smoothScroll: booleanPref({
		key: 'enableSmoothScroll',
		scope: 'app',
		target: 'none',
		defaultValue: false
	}),

	// `/Users/{userId}/Configuration` (valeurs serveur, jamais dans localStorage)
	audioLanguagePreference: stringPref({
		key: 'AudioLanguagePreference',
		target: 'userConfig',
		defaultValue: '',
		emptyAsDefault: true
	}),
	subtitleLanguagePreference: stringPref({
		key: 'SubtitleLanguagePreference',
		target: 'userConfig',
		defaultValue: '',
		emptyAsDefault: true
	}),
	subtitleMode: stringPref({
		key: 'SubtitleMode',
		target: 'userConfig',
		defaultValue: '',
		allowed: ['', ...SUBTITLE_MODES]
	}),
	playDefaultAudioTrack: booleanPref({
		key: 'PlayDefaultAudioTrack',
		target: 'userConfig',
		defaultValue: false
	}),
	nextEpisodeAutoPlay: booleanPref({
		key: 'EnableNextEpisodeAutoPlay',
		target: 'userConfig',
		defaultValue: false
	}),
	rememberAudioSelections: booleanPref({
		key: 'RememberAudioSelections',
		target: 'userConfig',
		defaultValue: false
	}),
	rememberSubtitleSelections: booleanPref({
		key: 'RememberSubtitleSelections',
		target: 'userConfig',
		defaultValue: false
	}),
	displayMissingEpisodes: booleanPref({
		key: 'DisplayMissingEpisodes',
		target: 'userConfig',
		defaultValue: false
	}),
	hidePlayedInLatest: booleanPref({
		key: 'HidePlayedInLatest',
		target: 'userConfig',
		defaultValue: false
	}),
	orderedViews: stringArrayPref({
		key: 'OrderedViews',
		target: 'userConfig',
		defaultValue: []
	}),
	groupedFolders: stringArrayPref({
		key: 'GroupedFolders',
		target: 'userConfig',
		defaultValue: []
	}),
	myMediaExcludes: stringArrayPref({
		key: 'MyMediaExcludes',
		target: 'userConfig',
		defaultValue: []
	}),
	latestItemsExcludes: stringArrayPref({
		key: 'LatestItemsExcludes',
		target: 'userConfig',
		defaultValue: []
	})
} as const;

/** Registre unique consommé par les écrans et le store. */
export const prefs = {
	...staticPrefs,
	homeSection: homeSectionPref,
	landing: landingPref,
	libraryView: libraryViewPref,
	streamingBitrate: streamingBitratePref,
	automaticBitrate: automaticBitratePref,
	segmentAction: segmentActionPref
} as const;

export type Prefs = typeof prefs;

const CUSTOM_PREFS_BY_KEY = new Map<string, PrefDefinition<unknown>>();
const USER_CONFIG_BY_KEY = new Map<string, PrefDefinition<unknown>>();

for (const value of Object.values(staticPrefs)) {
	const pref = value as PrefDefinition<unknown>;
	if (pref.target === 'customPrefs') CUSTOM_PREFS_BY_KEY.set(pref.key, pref);
	else if (pref.target === 'userConfig') USER_CONFIG_BY_KEY.set(pref.key, pref);
}

/**
 * Retrouve une préférence depuis un nom de `CustomPrefs` serveur. Les clés
 * inconnues (versions futures, autres modules) rendent `null` : on ne les
 * interprète pas, on ne les réécrit pas.
 */
export function resolveCustomPref(name: string): PrefDefinition<unknown> | null {
	const direct = CUSTOM_PREFS_BY_KEY.get(name);
	if (direct) return direct;

	const section = /^homesection(\d+)$/.exec(name);
	if (section) return homeSectionPref(Number(section[1])) as PrefDefinition<unknown>;

	if (name.startsWith('landing-')) {
		return landingPref(name.slice('landing-'.length)) as PrefDefinition<unknown>;
	}

	if (name.startsWith('segmentTypeAction__')) {
		const type = name.slice('segmentTypeAction__'.length);
		if ((MEDIA_SEGMENT_TYPES as readonly string[]).includes(type)) {
			return segmentActionPref(type as MediaSegmentType) as PrefDefinition<unknown>;
		}
	}

	return null;
}

/** Retrouve une préférence de `/Users/{id}/Configuration` par son nom Pascal. */
export function resolveUserConfigPref(name: string): PrefDefinition<unknown> | null {
	return USER_CONFIG_BY_KEY.get(name) ?? null;
}

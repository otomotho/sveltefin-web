/**
 * Modèle des pages de préférences utilisateur (#46).
 *
 * Chaque liste reprend exactement les options et les valeurs de
 * `jellyfin-web@6d967b1` (`src/components/{display,homeScreen,playback,
 * subtitle}Settings/*`, `src/apps/legacy/routes/user/settings/index.tsx`).
 * Les libellés sont des clés de traduction, jamais du texte en dur : les
 * catalogues de la référence restent la source des libellés.
 */
import type { UserConfiguration } from '../api/index.js';
import {
	DEFAULT_HOME_SECTIONS,
	SUBTITLE_ASPECT_MODES,
	SUBTITLE_DROP_SHADOWS,
	SUBTITLE_FONTS,
	SUBTITLE_MODES,
	SUBTITLE_STYLING,
	SUBTITLE_TEXT_SIZES,
	SUBTITLE_TEXT_WEIGHTS,
	type HomeSectionType,
	type SubtitleAppearance
} from '../prefs/index.js';

export interface CultureLike {
	readonly DisplayName?: string | null;
	readonly ThreeLetterISOLanguageName?: string | null;
}

/**
 * Options du `<select>` de langue à partir de `GET /Localization/Cultures`.
 *
 * Un serveur 12.4 renvoie **plusieurs cultures pour un même code** (`zho` ×5,
 * `por` ×3, `spa` ×2 : la variante générique puis ses locales). La valeur
 * envoyée au serveur étant le code seul, ces entrées sont indiscernables : on
 * garde la première occurrence. Un code vide est ignoré, sinon il ferait une
 * seconde option `""` en plus de « Toute langue ». Sans cette déduplication,
 * le `<select>` (clé d'`#each` = valeur) lève `each_key_duplicate` et l'écran
 * entier tombe sur l'erreur de route.
 */
export function cultureOptions(
	cultures: readonly CultureLike[]
): readonly { value: string; label: string }[] {
	const seen = new Set<string>();
	const options: { value: string; label: string }[] = [];

	for (const culture of cultures) {
		const value = culture.ThreeLetterISOLanguageName ?? '';
		if (!value || seen.has(value)) continue;
		seen.add(value);
		options.push({ value, label: culture.DisplayName ?? value });
	}

	return options;
}

export interface Option<V extends string = string> {
	/** Valeur envoyée au serveur / au `localStorage`. */
	readonly value: V;
	/** Clé i18n du libellé. */
	readonly labelKey: string;
}

/** Langues proposées par `displaySettings.template.html` (valeurs exactes). */
export const LANGUAGE_OPTIONS: readonly string[] = [
	'af', 'ar', 'be-BY', 'bg-BG', 'bn_BD', 'ca', 'cs', 'cy', 'da', 'de', 'el',
	'en-GB', 'en-US', 'eo', 'es', 'es_419', 'es-AR', 'es_DO', 'es-MX', 'et',
	'eu', 'fa', 'fi', 'fil', 'fr', 'fr-CA', 'gl', 'gsw', 'he', 'hi-IN', 'hr',
	'hu', 'id', 'is-IS', 'it', 'ja', 'kk', 'ko', 'lt-LT', 'lv', 'mk', 'ml',
	'mr', 'ms', 'nb', 'ne', 'nl', 'nn', 'pa', 'pl', 'pr', 'pt', 'pt-BR',
	'pt-PT', 'ro', 'ru', 'sk', 'sl-SI', 'sq', 'sr', 'sv', 'ta', 'te', 'th',
	'tr', 'uk', 'ur_PK', 'vi', 'zh-CN', 'zh-TW', 'zh-HK'
];

/** Noms natifs de la référence, dans l'ordre du `<select>`. */
export const LANGUAGE_LABELS: Readonly<Record<string, string>> = {
	af: 'Afrikaans',
	ar: 'العربية',
	'be-BY': 'Беларуская',
	'bg-BG': 'Български',
	bn_BD: 'বাংলা (বাংলাদেশ)',
	ca: 'Català',
	cs: 'Čeština',
	cy: 'Cymraeg',
	da: 'Dansk',
	de: 'Deutsch',
	el: 'Ελληνικά',
	'en-GB': 'English (United Kingdom)',
	'en-US': 'English',
	eo: 'Esperanto',
	es: 'Español',
	es_419: 'Español americano',
	'es-AR': 'Español (Argentina)',
	es_DO: 'Español (Dominicana)',
	'es-MX': 'Español (México)',
	et: 'Eesti',
	eu: 'Euskara',
	fa: 'فارسی',
	fi: 'Suomi',
	fil: 'Filipino',
	fr: 'Français',
	'fr-CA': 'Français (Canada)',
	gl: 'Galego',
	gsw: 'Schwiizerdütsch',
	he: 'עִבְרִית',
	'hi-IN': 'हिन्दी',
	hr: 'Hrvatski',
	hu: 'Magyar',
	id: 'Bahasa Indonesia',
	'is-IS': 'Íslenska',
	it: 'Italiano',
	ja: '日本語',
	kk: 'Qazaqşa',
	ko: '한국어',
	'lt-LT': 'Lietuvių',
	lv: 'Latviešu',
	mk: 'Македонски',
	ml: 'മലയാളം',
	mr: 'मराठी',
	ms: 'Bahasa Melayu',
	nb: 'Norsk bokmål',
	ne: 'नेपाली',
	nl: 'Nederlands',
	nn: 'Norsk nynorsk',
	pa: 'ਪੰਜਾਬੀ',
	pl: 'Polski',
	pr: 'Pirate',
	pt: 'Português',
	'pt-BR': 'Português (Brasil)',
	'pt-PT': 'Português (Portugal)',
	ro: 'Românește',
	ru: 'Русский',
	sk: 'Slovenčina',
	'sl-SI': 'Slovenščina',
	sq: 'Shqip',
	sr: 'Српски',
	sv: 'Svenska',
	ta: 'தமிழ்',
	te: 'తెలుగు',
	th: 'ภาษาไทย',
	tr: 'Türkçe',
	uk: 'Українська',
	ur_PK: 'اُردُو',
	vi: 'Tiếng Việt',
	'zh-CN': '汉语 (简化字)',
	'zh-TW': '漢語 (繁体字)',
	'zh-HK': '廣東話 (香港)'
};

/** Les locales de date sont les mêmes valeurs que celles de la langue. */
export const DATE_LOCALE_OPTIONS = LANGUAGE_OPTIONS;

export const LAYOUT_OPTIONS: readonly Option[] = [
	{ value: '', labelKey: 'Auto' },
	{ value: 'desktop-legacy', labelKey: 'Desktop' },
	{ value: 'mobile-legacy', labelKey: 'Mobile' },
	{ value: 'tv', labelKey: 'TV' }
];

export const HOME_SECTION_OPTIONS: readonly Option<HomeSectionType>[] = [
	{ value: 'smalllibrarytiles', labelKey: 'HeaderMyMedia' },
	{ value: 'librarybuttons', labelKey: 'HeaderMyMediaSmall' },
	{ value: 'activerecordings', labelKey: 'HeaderActiveRecordings' },
	{ value: 'resume', labelKey: 'HeaderContinueWatching' },
	{ value: 'resumeaudio', labelKey: 'HeaderContinueListening' },
	{ value: 'resumebook', labelKey: 'HeaderContinueReading' },
	{ value: 'latestmedia', labelKey: 'HeaderLatestMedia' },
	{ value: 'nextup', labelKey: 'NextUp' },
	{ value: 'livetv', labelKey: 'LiveTV' },
	{ value: 'none', labelKey: 'None' }
];

export const HOME_SECTION_COUNT = 10;

/** `getDefaultSection` : valeur par défaut d'un rang, `''` au-delà de la table. */
export function defaultHomeSection(index: number): HomeSectionType | '' {
	return DEFAULT_HOME_SECTIONS[index] ?? '';
}

export interface LandingOption extends Option {
	/** L'option par défaut est rendue avec la valeur vide (comme la référence). */
	readonly isDefault?: boolean;
}

const landing = (
	values: readonly (readonly [string, string, boolean?])[]
): readonly LandingOption[] =>
	values.map(([value, labelKey, isDefault]) => ({
		value,
		labelKey,
		...(isDefault ? { isDefault: true } : {})
	}));

/** `getLandingScreenOptions` par type de bibliothèque, valeurs `LibraryTab`. */
export const LANDING_OPTIONS: Readonly<Record<string, readonly LandingOption[]>> = {
	movies: landing([
		['movies', 'Movies', true],
		['suggestions', 'Suggestions'],
		['favorites', 'Favorites'],
		['collections', 'Collections'],
		['genres', 'Genres'],
		['studios', 'Studios'],
		['playlists', 'Playlists']
	]),
	tvshows: landing([
		['series', 'Shows', true],
		['suggestions', 'Suggestions'],
		['upcoming', 'TabUpcoming'],
		['genres', 'Genres'],
		['studios', 'Studios'],
		['episodes', 'Episodes'],
		['collections', 'Collections'],
		['playlists', 'Playlists']
	]),
	music: landing([
		['albums', 'Albums', true],
		['suggestions', 'Suggestions'],
		['albumartists', 'HeaderAlbumArtists'],
		['artists', 'Artists'],
		['playlists', 'Playlists'],
		['songs', 'Songs'],
		['genres', 'Genres'],
		['collections', 'Collections']
	]),
	livetv: landing([
		['programs', 'Programs', true],
		['guide', 'Guide'],
		['channels', 'Channels'],
		['recordings', 'Recordings'],
		['schedule', 'Schedule'],
		['series', 'Series']
	]),
	homevideos: landing([
		['folders', 'Folders', true],
		['photos', 'Photos'],
		['photoalbums', 'HeaderPhotoAlbums'],
		['videos', 'HeaderVideos']
	]),
	musicvideos: landing([
		['folders', 'Folders', true],
		['suggestions', 'Suggestions'],
		['musicvideos', 'HeaderVideos'],
		['playlists', 'Playlists']
	]),
	mixed: landing([
		['folders', 'Folders', true],
		['suggestions', 'Suggestions'],
		['mixed', 'HeaderMedia'],
		['collections', 'Collections'],
		['playlists', 'Playlists']
	]),
	books: landing([
		['folders', 'Folders', true],
		['books', 'Books'],
		['authors', 'Authors'],
		['suggestions', 'Suggestions'],
		['genres', 'Genres'],
		['collections', 'Collections'],
		['favorites', 'Favorites']
	])
};

/** Types de bibliothèque qui proposent un écran d'accueil configurable. */
export const LANDING_TYPES = Object.keys(LANDING_OPTIONS);

/** `getPerLibrarySettingsHtml` : identifiant de préférence `landing-<id>`. */
export function landingIdForView(collectionType: string | null | undefined, viewId: string): string {
	return collectionType === 'livetv' ? 'livetv' : viewId;
}

export const AUDIO_CHANNEL_OPTIONS: readonly Option[] = [
	{ value: '-1', labelKey: 'Auto' },
	{ value: '1', labelKey: 'LabelSelectMono' },
	{ value: '2', labelKey: 'LabelSelectStereo' },
	{ value: '6', labelKey: 'LabelSelectAudioChannels' },
	{ value: '8', labelKey: 'LabelSelectAudioChannels' }
];

export function subtitleModeOptions(): readonly Option[] {
	return SUBTITLE_MODES.map((value) => ({ value, labelKey: valueLabelKey(value) }));
}

function valueLabelKey(value: string): string {
	switch (value) {
		case 'Default':
			return 'Default';
		case 'Smart':
			return 'Smart';
		case 'OnlyForced':
			return 'OnlyForcedSubtitles';
		case 'Always':
			return 'AlwaysPlaySubtitles';
		case 'None':
			return 'None';
		default:
			return value;
	}
}

export const SUBTITLE_MODE_HELP: Readonly<Record<string, string>> = {
	Default: 'DefaultSubtitlesHelp',
	Smart: 'SmartSubtitlesHelp',
	Always: 'AlwaysPlaySubtitlesHelp',
	OnlyForced: 'OnlyForcedSubtitlesHelp',
	None: 'NoSubtitlesHelp'
};

export const SUBTITLE_STYLING_OPTIONS: readonly Option[] = SUBTITLE_STYLING.map((value) => ({
	value,
	labelKey: value === 'Auto' ? 'Auto' : value === 'Custom' ? 'Custom' : 'Native'
}));

export const SUBTITLE_STYLING_HELP: Readonly<Record<string, string>> = {
	Auto: 'AutoSubtitleStylingHelp',
	Custom: 'CustomSubtitleStylingHelp',
	Native: 'NativeSubtitleStylingHelp'
};

export const SUBTITLE_SIZE_OPTIONS: readonly Option[] = SUBTITLE_TEXT_SIZES.map((value) => ({
	value,
	labelKey: subtitleSizeLabel(value)
}));

function subtitleSizeLabel(value: string): string {
	switch (value) {
		case 'smaller':
			return 'Smaller';
		case 'small':
			return 'Small';
		case 'large':
			return 'Large';
		case 'larger':
			return 'Larger';
		case 'extralarge':
			return 'ExtraLarge';
		default:
			return 'Normal';
	}
}

export const SUBTITLE_WEIGHT_OPTIONS: readonly Option[] = SUBTITLE_TEXT_WEIGHTS.map((value) => ({
	value,
	labelKey: value === 'bold' ? 'Bold' : 'Normal'
}));

export const SUBTITLE_FONT_OPTIONS: readonly Option[] = SUBTITLE_FONTS.map((value) => ({
	value,
	labelKey: subtitleFontLabel(value)
}));

function subtitleFontLabel(value: string): string {
	switch (value) {
		case 'typewriter':
			return 'Typewriter';
		case 'print':
			return 'Print';
		case 'console':
			return 'Console';
		case 'cursive':
			return 'Cursive';
		case 'casual':
			return 'Casual';
		case 'smallcaps':
			return 'SmallCaps';
		default:
			return 'Default';
	}
}

export const SUBTITLE_DROP_SHADOW_OPTIONS: readonly Option[] = SUBTITLE_DROP_SHADOWS.map((value) => ({
	value,
	labelKey: dropShadowLabel(value)
}));

function dropShadowLabel(value: string): string {
	switch (value) {
		case 'none':
			return 'None';
		case 'raised':
			return 'Raised';
		case 'depressed':
			return 'Depressed';
		case 'uniform':
			return 'Uniform';
		default:
			return 'DropShadow';
	}
}

export const SUBTITLE_ASPECT_OPTIONS: readonly Option[] = SUBTITLE_ASPECT_MODES.map((value) => ({
	value,
	labelKey: aspectLabel(value)
}));

function aspectLabel(value: string): string {
	switch (value) {
		case 'contain':
			return 'BitmapSubtitleAspectModeContain';
		case 'cover':
			return 'BitmapSubtitleAspectModeCover';
		default:
			return 'BitmapSubtitleAspectModeStretch';
	}
}

export const SUBTITLE_BURN_IN_OPTIONS: readonly Option[] = [
	{ value: '', labelKey: 'Auto' },
	{ value: 'onlyimageformats', labelKey: 'OnlyImageFormats' },
	{ value: 'allcomplexformats', labelKey: 'AllComplexFormats' },
	{ value: 'all', labelKey: 'All' }
];

export const SKIP_LENGTHS: readonly number[] = [5, 10, 15, 20, 25, 30];

export const VIDEO_QUALITY_BITRATES: readonly QualityOption[] = [
	{ name: '120 Mbps', bitrate: 120000000 },
	{ name: '80 Mbps', bitrate: 80000000 },
	{ name: '60 Mbps', bitrate: 60000000 },
	{ name: '40 Mbps', bitrate: 40000000 },
	{ name: '20 Mbps', bitrate: 20000000 },
	{ name: '15 Mbps', bitrate: 15000000 },
	{ name: '10 Mbps', bitrate: 10000000 },
	{ name: '8 Mbps', bitrate: 8000000 },
	{ name: '6 Mbps', bitrate: 6000000 },
	{ name: '4 Mbps', bitrate: 4000000 },
	{ name: '3 Mbps', bitrate: 3000000 },
	{ name: '1.5 Mbps', bitrate: 1500000 },
	{ name: '720 kbps', bitrate: 720000 },
	{ name: '420 kbps', bitrate: 420000 }
] ;

export interface QualityOption {
	readonly name: string;
	readonly bitrate: number;
}

/** `getVideoQualityOptions` sans `videoBitRate` (la page n'en fournit pas). */
export function videoQualityOptions(): readonly QualityOption[] {
	return [
		{ name: 'Auto', bitrate: 0 },
		...VIDEO_QUALITY_BITRATES.map((option) => ({ name: option.name, bitrate: option.bitrate }))
	];
}

export const AUDIO_QUALITY_BITRATES: readonly QualityOption[] = [
	{ name: '2 Mbps', bitrate: 2000000 },
	{ name: '1.5 Mbps', bitrate: 1500000 },
	{ name: '1 Mbps', bitrate: 1000000 },
	{ name: '320 kbps', bitrate: 320000 },
	{ name: '256 kbps', bitrate: 256000 },
	{ name: '192 kbps', bitrate: 192000 },
	{ name: '128 kbps', bitrate: 128000 },
	{ name: '96 kbps', bitrate: 96000 },
	{ name: '64 kbps', bitrate: 64000 }
] ;

export function audioQualityOptions(): readonly QualityOption[] {
	return [
		{ name: 'Auto', bitrate: 0 },
		...AUDIO_QUALITY_BITRATES.map((option) => ({ name: option.name, bitrate: option.bitrate }))
	];
}

export const MAX_VIDEO_WIDTH_OPTIONS: readonly QualityOption[] = [
	{ name: 'Auto', bitrate: 0 },
	{ name: 'ScreenResolution', bitrate: -1 },
	{ name: '360p', bitrate: 640 },
	{ name: '480p', bitrate: 852 },
	{ name: '720p', bitrate: 1280 },
	{ name: '1080p', bitrate: 1920 },
	{ name: '4K', bitrate: 3840 },
	{ name: '8K', bitrate: 7680 }
] ;

export const AUDIO_NORMALIZATION_OPTIONS: readonly Option[] = [
	{ value: 'Off', labelKey: 'Off' },
	{ value: 'TrackGain', labelKey: 'LabelTrackGain' },
	{ value: 'AlbumGain', labelKey: 'LabelAlbumGain' }
];

export const VIDEO_CODEC_OPTIONS: readonly Option[] = [
	{ value: '', labelKey: 'Auto' },
	{ value: 'h264', labelKey: 'H264' },
	{ value: 'hevc', labelKey: 'HEVC' },
	{ value: 'av1', labelKey: 'AV1' }
];

export const AUDIO_CODEC_OPTIONS: readonly Option[] = [
	{ value: '', labelKey: 'Auto' },
	{ value: 'aac', labelKey: 'AAC' },
	{ value: 'ac3', labelKey: 'AC3' },
	{ value: 'alac', labelKey: 'ALAC' },
	{ value: 'dts', labelKey: 'DTS' },
	{ value: 'flac', labelKey: 'FLAC' },
	{ value: 'opus', labelKey: 'Opus' }
];

export const SEGMENT_ACTIONS: readonly Option[] = [
	{ value: 'None', labelKey: 'MediaSegmentAction.None' },
	{ value: 'AskToSkip', labelKey: 'MediaSegmentAction.AskToSkip' },
	{ value: 'Skip', labelKey: 'MediaSegmentAction.Skip' }
];

export type SegmentType =
	| 'Intro'
	| 'Preview'
	| 'Recap'
	| 'Commercial'
	| 'Outro';

export const SEGMENT_TYPES: readonly { value: SegmentType; labelKey: string }[] = [
	{ value: 'Intro', labelKey: 'MediaSegmentType.Intro' },
	{ value: 'Preview', labelKey: 'MediaSegmentType.Preview' },
	{ value: 'Recap', labelKey: 'MediaSegmentType.Recap' },
	{ value: 'Commercial', labelKey: 'MediaSegmentType.Commercial' },
	{ value: 'Outro', labelKey: 'MediaSegmentType.Outro' }
];

export const STILL_WATCHING_VALUES = ['disabled', 'short', 'default', 'long', 'veryLong'] as const;
export type StillWatchingValue = (typeof STILL_WATCHING_VALUES)[number];

/** Garde les champs `Configuration` non modifiés par la page. */
export function mergeUserConfiguration(
	current: UserConfiguration | null | undefined,
	changes: Partial<UserConfiguration>
): UserConfiguration {
	return { ...(current ?? {}), ...changes };
}

/** Un champ `CustomPrefs` n'est réécrit que s'il change réellement. */
export function mergeCustomPrefs(
	current: Readonly<Record<string, string | null>> | null | undefined,
	changes: Readonly<Record<string, string>>
): { readonly next: Record<string, string>; readonly changed: boolean } {
	const next: Record<string, string> = {};
	for (const [key, value] of Object.entries(current ?? {})) {
		if (typeof value === 'string') next[key] = value;
	}
	let changed = false;

	for (const [key, value] of Object.entries(changes)) {
		if (next[key] !== value) {
			next[key] = value;
			changed = true;
		}
	}

	return { next, changed };
}

/** Défauts de l'objet d'apparence des sous-titres (référence). */
export function subtitleAppearanceDefaults(): SubtitleAppearance {
	return {
		aspectMode: 'contain',
		subtitleStyling: 'Auto',
		textSize: '',
		textWeight: 'normal',
		dropShadow: '',
		font: '',
		textBackground: 'transparent',
		textColor: `#${'ffffff'}`,
		verticalPosition: -3
	};
}

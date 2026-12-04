// Modèle de l'éditeur d'une médiathèque : lecture/écriture des `LibraryOptions`,
// validation locale et visibilité par type de contenu.
//
// Les règles reprennent `setContentType` de la référence
// (`src/components/libraryoptionseditor/libraryoptionseditor.js`) : une option
// n'est affichée que si le type de médiathèque la concerne et, pour les listes
// de fournisseurs, que si le serveur en expose réellement (`LibraryOptionsResultDto`).
// Aucun champ n'est inventé : chaque clé lue/écrite existe dans `LibraryOptions`.

import type {
	EmbeddedSubtitleOptions,
	LibraryOptions,
	LibraryOptionsResultDto
} from '#lib/api/index.js';

export interface LibraryCapabilities {
	readonly hasMetadataFetchers: boolean;
	readonly hasImageFetchers: boolean;
	readonly hasSubtitleFetchers: boolean;
}

/** Fournisseurs réellement exposés par le serveur pour ce type de médiathèque. */
export function libraryCapabilities(
	available: LibraryOptionsResultDto | null | undefined
): LibraryCapabilities {
	const types = available?.TypeOptions ?? [];

	return {
		hasMetadataFetchers: types.some((type) => (type.MetadataFetchers?.length ?? 0) > 0),
		hasImageFetchers: types.some((type) => (type.ImageFetchers?.length ?? 0) > 0),
		hasSubtitleFetchers: (available?.SubtitleFetchers?.length ?? 0) > 0
	};
}

export type LibraryOptionId =
	| 'enabled'
	| 'enablePhotos'
	| 'enableRealtimeMonitor'
	| 'enableLufsScan'
	| 'saveLocalMetadata'
	| 'enableAutomaticSeriesGrouping'
	| 'seasonZeroDisplayName'
	| 'automaticRefreshIntervalDays'
	| 'preferredMetadataLanguage'
	| 'metadataCountryCode'
	| 'enableEmbeddedTitles'
	| 'enableEmbeddedExtrasTitles'
	| 'enableEmbeddedEpisodeInfos'
	| 'allowEmbeddedSubtitles'
	| 'automaticallyAddToCollection'
	| 'extractTrickplayDuringScan'
	| 'enableTrickplayImageExtraction'
	| 'saveTrickplayWithMedia'
	| 'extractChaptersDuringLibraryScan'
	| 'enableChapterImageExtraction'
	| 'saveSubtitlesWithMedia'
	| 'requirePerfectSubtitleMatch'
	| 'skipSubtitlesIfEmbeddedSubtitlesPresent'
	| 'skipSubtitlesIfAudioTrackMatches'
	| 'saveLyricsWithMedia'
	| 'preferNonstandardArtistsTag'
	| 'useCustomTagDelimiters'
	| 'customTagDelimiters'
	| 'delimiterWhitelist';

export interface LibrarySettings {
	readonly enabled: boolean;
	readonly enablePhotos: boolean;
	readonly enableRealtimeMonitor: boolean;
	readonly enableLufsScan: boolean;
	readonly saveLocalMetadata: boolean;
	readonly enableAutomaticSeriesGrouping: boolean;
	readonly seasonZeroDisplayName: string;
	readonly automaticRefreshIntervalDays: number;
	readonly preferredMetadataLanguage: string;
	readonly metadataCountryCode: string;
	readonly enableEmbeddedTitles: boolean;
	readonly enableEmbeddedExtrasTitles: boolean;
	readonly enableEmbeddedEpisodeInfos: boolean;
	readonly allowEmbeddedSubtitles: EmbeddedSubtitleOptions;
	readonly automaticallyAddToCollection: boolean;
	readonly extractTrickplayDuringScan: boolean;
	readonly enableTrickplayImageExtraction: boolean;
	readonly saveTrickplayWithMedia: boolean;
	readonly extractChaptersDuringLibraryScan: boolean;
	readonly enableChapterImageExtraction: boolean;
	readonly saveSubtitlesWithMedia: boolean;
	readonly requirePerfectSubtitleMatch: boolean;
	readonly skipSubtitlesIfEmbeddedSubtitlesPresent: boolean;
	readonly skipSubtitlesIfAudioTrackMatches: boolean;
	readonly saveLyricsWithMedia: boolean;
	readonly preferNonstandardArtistsTag: boolean;
	readonly useCustomTagDelimiters: boolean;
	/** Caractères concaténés, comme le champ texte de la référence. */
	readonly customTagDelimiters: string;
	/** Une entrée par ligne. */
	readonly delimiterWhitelist: string;
}

export interface LibrarySettingsErrors {
	readonly seasonZeroDisplayName?: true;
	readonly automaticRefreshIntervalDays?: true;
}

/** Valeurs du sélecteur `populateRefreshInterval` de la référence. */
export const REFRESH_INTERVAL_OPTIONS: readonly number[] = [0, 30, 60, 90];

export const EMBEDDED_SUBTITLE_OPTIONS: readonly EmbeddedSubtitleOptions[] = [
	'AllowAll',
	'AllowText',
	'AllowImage',
	'AllowNone'
];

const VIDEO_TYPES = new Set(['', 'mixed', 'movies', 'tvshows', 'musicvideos']);
const SUBTITLE_TYPES = new Set(['', 'mixed', 'movies', 'tvshows', 'musicvideos']);
const CHAPTER_TYPES = new Set(['', 'mixed', 'movies', 'tvshows', 'homevideos', 'musicvideos']);

function isMusic(collectionType: string | null | undefined): boolean {
	return collectionType === 'music';
}

function isTvShows(collectionType: string | null | undefined): boolean {
	return collectionType === 'tvshows';
}

/**
 * Une option est visible si elle correspond au type de contenu et si le serveur
 * expose les fournisseurs nécessaires. `enableEmbeddedExtrasTitles` dépend en
 * plus de `enableEmbeddedTitles` : le composant applique cette seconde condition.
 */
export function isLibraryOptionVisible(
	id: LibraryOptionId,
	collectionType: string | null | undefined,
	capabilities: LibraryCapabilities
): boolean {
	const type = collectionType ?? '';

	switch (id) {
		case 'enabled':
		case 'enableRealtimeMonitor':
			return true;
		case 'enablePhotos':
			return type === 'homevideos';
		case 'enableLufsScan':
		case 'saveLyricsWithMedia':
		case 'preferNonstandardArtistsTag':
		case 'useCustomTagDelimiters':
		case 'customTagDelimiters':
		case 'delimiterWhitelist':
			return isMusic(type);
		case 'enableAutomaticSeriesGrouping':
		case 'seasonZeroDisplayName':
		case 'enableEmbeddedEpisodeInfos':
			return isTvShows(type);
		case 'automaticRefreshIntervalDays':
		case 'preferredMetadataLanguage':
		case 'metadataCountryCode':
			return capabilities.hasMetadataFetchers;
		case 'saveLocalMetadata':
			return capabilities.hasImageFetchers;
		case 'enableEmbeddedTitles':
		case 'enableEmbeddedExtrasTitles':
			return VIDEO_TYPES.has(type) && type !== 'books' && type !== 'boxsets' && type !== 'playlists';
		case 'allowEmbeddedSubtitles':
			return SUBTITLE_TYPES.has(type);
		case 'automaticallyAddToCollection':
			return type === 'movies' || type === 'mixed';
		case 'extractTrickplayDuringScan':
		case 'enableTrickplayImageExtraction':
		case 'saveTrickplayWithMedia':
		case 'extractChaptersDuringLibraryScan':
		case 'enableChapterImageExtraction':
			return CHAPTER_TYPES.has(type);
		case 'saveSubtitlesWithMedia':
			return SUBTITLE_TYPES.has(type);
		case 'requirePerfectSubtitleMatch':
		case 'skipSubtitlesIfEmbeddedSubtitlesPresent':
		case 'skipSubtitlesIfAudioTrackMatches':
			return SUBTITLE_TYPES.has(type) && capabilities.hasSubtitleFetchers;
	}
}

export function readLibrarySettings(options: LibraryOptions): LibrarySettings {
	return {
		enabled: options.Enabled !== false,
		enablePhotos: options.EnablePhotos === true,
		enableRealtimeMonitor: options.EnableRealtimeMonitor === true,
		enableLufsScan: options.EnableLUFSScan === true,
		saveLocalMetadata: options.SaveLocalMetadata === true,
		enableAutomaticSeriesGrouping: options.EnableAutomaticSeriesGrouping === true,
		seasonZeroDisplayName: options.SeasonZeroDisplayName ?? 'Specials',
		automaticRefreshIntervalDays: options.AutomaticRefreshIntervalDays ?? 0,
		preferredMetadataLanguage: options.PreferredMetadataLanguage ?? '',
		metadataCountryCode: options.MetadataCountryCode ?? '',
		enableEmbeddedTitles: options.EnableEmbeddedTitles === true,
		enableEmbeddedExtrasTitles: options.EnableEmbeddedExtrasTitles === true,
		enableEmbeddedEpisodeInfos: options.EnableEmbeddedEpisodeInfos === true,
		allowEmbeddedSubtitles: options.AllowEmbeddedSubtitles ?? 'AllowAll',
		automaticallyAddToCollection: options.AutomaticallyAddToCollection === true,
		extractTrickplayDuringScan: options.ExtractTrickplayImagesDuringLibraryScan === true,
		enableTrickplayImageExtraction: options.EnableTrickplayImageExtraction === true,
		saveTrickplayWithMedia: options.SaveTrickplayWithMedia === true,
		extractChaptersDuringLibraryScan: options.ExtractChapterImagesDuringLibraryScan === true,
		enableChapterImageExtraction: options.EnableChapterImageExtraction === true,
		saveSubtitlesWithMedia: options.SaveSubtitlesWithMedia === true,
		requirePerfectSubtitleMatch: options.RequirePerfectSubtitleMatch === true,
		skipSubtitlesIfEmbeddedSubtitlesPresent:
			options.SkipSubtitlesIfEmbeddedSubtitlesPresent === true,
		skipSubtitlesIfAudioTrackMatches: options.SkipSubtitlesIfAudioTrackMatches === true,
		saveLyricsWithMedia: options.SaveLyricsWithMedia === true,
		preferNonstandardArtistsTag: options.PreferNonstandardArtistsTag === true,
		useCustomTagDelimiters: options.UseCustomTagDelimiters === true,
		customTagDelimiters: (options.CustomTagDelimiters ?? ['/', '|', ';', '\\']).join(''),
		delimiterWhitelist: (options.DelimiterWhitelist ?? []).join('\n')
	};
}

/** Réécrit uniquement les clés éditées ; tout le reste de `options` est conservé. */
export function applyLibrarySettings(
	options: LibraryOptions,
	settings: LibrarySettings
): LibraryOptions {
	return {
		...options,
		Enabled: settings.enabled,
		EnablePhotos: settings.enablePhotos,
		EnableRealtimeMonitor: settings.enableRealtimeMonitor,
		EnableLUFSScan: settings.enableLufsScan,
		SaveLocalMetadata: settings.saveLocalMetadata,
		EnableAutomaticSeriesGrouping: settings.enableAutomaticSeriesGrouping,
		SeasonZeroDisplayName: settings.seasonZeroDisplayName.trim(),
		AutomaticRefreshIntervalDays: settings.automaticRefreshIntervalDays,
		PreferredMetadataLanguage: settings.preferredMetadataLanguage,
		MetadataCountryCode: settings.metadataCountryCode,
		EnableEmbeddedTitles: settings.enableEmbeddedTitles,
		EnableEmbeddedExtrasTitles: settings.enableEmbeddedExtrasTitles,
		EnableEmbeddedEpisodeInfos: settings.enableEmbeddedEpisodeInfos,
		AllowEmbeddedSubtitles: settings.allowEmbeddedSubtitles,
		AutomaticallyAddToCollection: settings.automaticallyAddToCollection,
		ExtractTrickplayImagesDuringLibraryScan: settings.extractTrickplayDuringScan,
		EnableTrickplayImageExtraction: settings.enableTrickplayImageExtraction,
		SaveTrickplayWithMedia: settings.saveTrickplayWithMedia,
		ExtractChapterImagesDuringLibraryScan: settings.extractChaptersDuringLibraryScan,
		EnableChapterImageExtraction: settings.enableChapterImageExtraction,
		SaveSubtitlesWithMedia: settings.saveSubtitlesWithMedia,
		RequirePerfectSubtitleMatch: settings.requirePerfectSubtitleMatch,
		SkipSubtitlesIfEmbeddedSubtitlesPresent: settings.skipSubtitlesIfEmbeddedSubtitlesPresent,
		SkipSubtitlesIfAudioTrackMatches: settings.skipSubtitlesIfAudioTrackMatches,
		SaveLyricsWithMedia: settings.saveLyricsWithMedia,
		PreferNonstandardArtistsTag: settings.preferNonstandardArtistsTag,
		UseCustomTagDelimiters: settings.useCustomTagDelimiters,
		CustomTagDelimiters: settings.customTagDelimiters.split('').filter((value) => value.length > 0),
		DelimiterWhitelist: settings.delimiterWhitelist
			.split('\n')
			.map((value) => value.trim())
			.filter((value) => value.length > 0)
	};
}

export function validateLibrarySettings(
	settings: LibrarySettings,
	collectionType: string | null | undefined
): LibrarySettingsErrors {
	const errors: { seasonZeroDisplayName?: true; automaticRefreshIntervalDays?: true } = {};

	if (isTvShows(collectionType) && settings.seasonZeroDisplayName.trim().length === 0) {
		errors.seasonZeroDisplayName = true;
	}
	if (!REFRESH_INTERVAL_OPTIONS.includes(settings.automaticRefreshIntervalDays)) {
		errors.automaticRefreshIntervalDays = true;
	}

	return errors;
}

export type MediaPathError = 'empty' | 'absolute' | 'duplicate';

/**
 * Validation locale avant tout appel réseau : chemin non vide, absolu et non
 * déjà présent. La référence ne valide rien côté client (le navigateur de
 * dossiers garantit la forme) ; ici le champ texte est libre.
 */
export function validateMediaPath(
	value: string,
	existingPaths: readonly string[]
): MediaPathError | null {
	const path = value.trim();

	if (path.length === 0) return 'empty';

	const absolute =
		path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path) || path.startsWith('\\\\');
	if (!absolute) return 'absolute';

	if (existingPaths.some((existing) => existing === path)) return 'duplicate';

	return null;
}

/** `RefreshStatus` du serveur (`LibraryManager`) : Active/Queued = scan en cours. */
export function isRefreshActive(status: string | null | undefined): boolean {
	return status === 'Active' || status === 'Queued';
}

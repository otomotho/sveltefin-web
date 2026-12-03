// Réglages globaux des médiathèques : lecture, validation et application.
//
// Chaque champ de l'écran correspond à une option réellement exposée par le
// serveur (`ServerConfiguration` ou une configuration nommée) : la lecture et
// l'écriture passent par les mêmes clés, sans champ fantôme. Les fonctions sont
// pures pour que le contrat soit testable sans réseau, et la configuration
// complète est renvoyée telle quelle à l'écriture (aucune clé perdue).

import type {
	ImageResolution,
	MetadataConfiguration,
	ServerConfiguration,
	XbmcMetadataOptions
} from '#lib/api/index.js';

export type DateAddedBehavior = 'import' | 'file';

export interface DisplaySettings {
	readonly dateAddedBehavior: DateAddedBehavior;
	readonly displayFolderView: boolean;
	readonly displaySpecialsWithinSeasons: boolean;
	readonly groupMoviesIntoCollections: boolean;
	readonly groupShowsIntoCollections: boolean;
	readonly externalContentInSuggestions: boolean;
}

export interface MetadataSettings {
	readonly preferredMetadataLanguage: string;
	readonly metadataCountryCode: string;
	readonly dummyChapterDuration: number;
	readonly chapterImageResolution: ImageResolution;
}

export interface MetadataSettingsErrors {
	readonly preferredMetadataLanguage?: true;
	readonly metadataCountryCode?: true;
	readonly dummyChapterDuration?: true;
}

export interface NfoSettings {
	readonly userId: string;
	readonly saveImagePathsInNfo: boolean;
	readonly enablePathSubstitution: boolean;
	readonly enableExtraThumbsDuplication: boolean;
}

export function readDisplaySettings(
	configuration: ServerConfiguration,
	metadata: MetadataConfiguration
): DisplaySettings {
	return {
		dateAddedBehavior: metadata.UseFileCreationTimeForDateAdded === true ? 'file' : 'import',
		displayFolderView: configuration.EnableFolderView === true,
		displaySpecialsWithinSeasons: configuration.DisplaySpecialsWithinSeasons === true,
		groupMoviesIntoCollections: configuration.EnableGroupingMoviesIntoCollections === true,
		groupShowsIntoCollections: configuration.EnableGroupingShowsIntoCollections === true,
		externalContentInSuggestions: configuration.EnableExternalContentInSuggestions === true
	};
}

export function applyDisplaySettings(
	configuration: ServerConfiguration,
	values: DisplaySettings
): { configuration: ServerConfiguration; metadata: MetadataConfiguration } {
	return {
		configuration: {
			...configuration,
			EnableFolderView: values.displayFolderView,
			DisplaySpecialsWithinSeasons: values.displaySpecialsWithinSeasons,
			EnableGroupingMoviesIntoCollections: values.groupMoviesIntoCollections,
			EnableGroupingShowsIntoCollections: values.groupShowsIntoCollections,
			EnableExternalContentInSuggestions: values.externalContentInSuggestions
		},
		metadata: { UseFileCreationTimeForDateAdded: values.dateAddedBehavior === 'file' }
	};
}

export function readMetadataSettings(configuration: ServerConfiguration): MetadataSettings {
	return {
		preferredMetadataLanguage: configuration.PreferredMetadataLanguage ?? '',
		metadataCountryCode: configuration.MetadataCountryCode ?? '',
		dummyChapterDuration: configuration.DummyChapterDuration ?? 0,
		chapterImageResolution: configuration.ChapterImageResolution ?? 'MatchSource'
	};
}

export function validateMetadataSettings(values: MetadataSettings): MetadataSettingsErrors {
	const errors: {
		preferredMetadataLanguage?: true;
		metadataCountryCode?: true;
		dummyChapterDuration?: true;
	} = {};

	if (values.preferredMetadataLanguage.trim().length === 0) {
		errors.preferredMetadataLanguage = true;
	}
	if (values.metadataCountryCode.trim().length === 0) {
		errors.metadataCountryCode = true;
	}
	if (
		!Number.isInteger(values.dummyChapterDuration) ||
		values.dummyChapterDuration < 0
	) {
		errors.dummyChapterDuration = true;
	}

	return errors;
}

export function applyMetadataSettings(
	configuration: ServerConfiguration,
	values: MetadataSettings
): ServerConfiguration {
	return {
		...configuration,
		PreferredMetadataLanguage: values.preferredMetadataLanguage,
		MetadataCountryCode: values.metadataCountryCode,
		DummyChapterDuration: values.dummyChapterDuration,
		ChapterImageResolution: values.chapterImageResolution
	};
}

export function readNfoSettings(configuration: XbmcMetadataOptions): NfoSettings {
	return {
		userId: configuration.UserId ?? '',
		saveImagePathsInNfo: configuration.SaveImagePathsInNfo === true,
		enablePathSubstitution: configuration.EnablePathSubstitution === true,
		enableExtraThumbsDuplication: configuration.EnableExtraThumbsDuplication === true
	};
}

export function applyNfoSettings(values: NfoSettings): XbmcMetadataOptions {
	return {
		UserId: values.userId,
		// La référence force ce format ; ce n'est pas une option de l'écran.
		ReleaseDateFormat: 'yyyy-MM-dd',
		SaveImagePathsInNfo: values.saveImagePathsInNfo,
		EnablePathSubstitution: values.enablePathSubstitution,
		EnableExtraThumbsDuplication: values.enableExtraThumbsDuplication
	};
}

export interface ImageResolutionOption {
	readonly label: string;
	/** `null` pour la clé i18n `ResolutionMatchSource`. */
	readonly labelKey: string | null;
	readonly value: ImageResolution;
}

/** Ordre et valeurs de la référence (`metadataOptions.getImageResolutionOptions`). */
export const IMAGE_RESOLUTION_OPTIONS: readonly ImageResolutionOption[] = [
	{ label: 'MatchSource', labelKey: 'ResolutionMatchSource', value: 'MatchSource' },
	{ label: '2160p', labelKey: null, value: 'P2160' },
	{ label: '1440p', labelKey: null, value: 'P1440' },
	{ label: '1080p', labelKey: null, value: 'P1080' },
	{ label: '720p', labelKey: null, value: 'P720' },
	{ label: '480p', labelKey: null, value: 'P480' },
	{ label: '360p', labelKey: null, value: 'P360' },
	{ label: '240p', labelKey: null, value: 'P240' },
	{ label: '144p', labelKey: null, value: 'P144' }
];

import { describe, expect, it } from 'bun:test';

import type { LibraryOptions, LibraryOptionsResultDto } from '#lib/api/index.js';
import {
	applyLibrarySettings,
	isLibraryOptionVisible,
	isRefreshActive,
	readLibrarySettings,
	validateLibrarySettings,
	validateMediaPath,
	type LibraryCapabilities,
	type LibrarySettings
} from '#lib/dashboard/libraries/index.js';

const NO_CAPABILITIES: LibraryCapabilities = {
	hasMetadataFetchers: false,
	hasImageFetchers: false,
	hasSubtitleFetchers: false
};

const FULL_CAPABILITIES: LibraryCapabilities = {
	hasMetadataFetchers: true,
	hasImageFetchers: true,
	hasSubtitleFetchers: true
};

function capabilitiesOf(available: LibraryOptionsResultDto | null): LibraryCapabilities {
	const types = available?.TypeOptions ?? [];

	return {
		hasMetadataFetchers: types.some((type) => (type.MetadataFetchers?.length ?? 0) > 0),
		hasImageFetchers: types.some((type) => (type.ImageFetchers?.length ?? 0) > 0),
		hasSubtitleFetchers: (available?.SubtitleFetchers?.length ?? 0) > 0
	};
}

const OPTIONS: LibraryOptions = {
	Enabled: true,
	EnablePhotos: false,
	EnableRealtimeMonitor: true,
	EnableLUFSScan: false,
	EnableChapterImageExtraction: true,
	ExtractChapterImagesDuringLibraryScan: false,
	EnableTrickplayImageExtraction: false,
	ExtractTrickplayImagesDuringLibraryScan: true,
	SaveLocalMetadata: true,
	EnableAutomaticSeriesGrouping: true,
	EnableEmbeddedTitles: false,
	EnableEmbeddedExtrasTitles: false,
	EnableEmbeddedEpisodeInfos: true,
	AutomaticRefreshIntervalDays: 30,
	PreferredMetadataLanguage: 'fr',
	MetadataCountryCode: 'BE',
	SeasonZeroDisplayName: 'Spéciaux',
	SkipSubtitlesIfEmbeddedSubtitlesPresent: true,
	SkipSubtitlesIfAudioTrackMatches: false,
	RequirePerfectSubtitleMatch: true,
	SaveSubtitlesWithMedia: true,
	SaveLyricsWithMedia: false,
	SaveTrickplayWithMedia: true,
	PreferNonstandardArtistsTag: false,
	UseCustomTagDelimiters: true,
	CustomTagDelimiters: ['/', '|'],
	DelimiterWhitelist: ['x264', 'x265'],
	AutomaticallyAddToCollection: false,
	AllowEmbeddedSubtitles: 'AllowText',
	TypeOptions: [{ Type: 'Movie', MetadataFetchers: ['Tmdb'] }]
};

describe('validation des chemins de médiathèque', () => {
	it('refuse un chemin vide, relatif ou déjà présent', () => {
		expect(validateMediaPath('', [])).toBe('empty');
		expect(validateMediaPath('   ', ['/media/films'])).toBe('empty');
		expect(validateMediaPath('media/films', [])).toBe('absolute');
		expect(validateMediaPath('/media/films', ['/media/films'])).toBe('duplicate');
		expect(validateMediaPath(' /media/films ', ['/media/films'])).toBe('duplicate');
	});

	it('accepte un chemin absolu POSIX, Windows ou UNC', () => {
		expect(validateMediaPath('/media/films', [])).toBeNull();
		expect(validateMediaPath('D:\\Media\\Films', [])).toBeNull();
		expect(validateMediaPath('\\\\nas\\media', [])).toBeNull();
	});
});

describe('visibilité des options par type de contenu', () => {
	it('n’affiche que les options du type, comme `setContentType` de la référence', () => {
		expect(isLibraryOptionVisible('seasonZeroDisplayName', 'tvshows', FULL_CAPABILITIES)).toBe(
			true
		);
		expect(isLibraryOptionVisible('seasonZeroDisplayName', 'movies', FULL_CAPABILITIES)).toBe(
			false
		);
		expect(isLibraryOptionVisible('enablePhotos', 'homevideos', FULL_CAPABILITIES)).toBe(true);
		expect(isLibraryOptionVisible('enablePhotos', 'movies', FULL_CAPABILITIES)).toBe(false);
		expect(isLibraryOptionVisible('enableLufsScan', 'music', FULL_CAPABILITIES)).toBe(true);
		expect(isLibraryOptionVisible('enableLufsScan', 'movies', FULL_CAPABILITIES)).toBe(false);
		expect(isLibraryOptionVisible('enableEmbeddedTitles', 'books', FULL_CAPABILITIES)).toBe(false);
		expect(isLibraryOptionVisible('enableEmbeddedTitles', 'movies', FULL_CAPABILITIES)).toBe(true);
		expect(
			isLibraryOptionVisible('enableEmbeddedEpisodeInfos', 'tvshows', FULL_CAPABILITIES)
		).toBe(true);
		expect(
			isLibraryOptionVisible('automaticallyAddToCollection', 'movies', FULL_CAPABILITIES)
		).toBe(true);
		expect(
			isLibraryOptionVisible('automaticallyAddToCollection', 'tvshows', FULL_CAPABILITIES)
		).toBe(false);
	});

	it('masque les options que le serveur n’expose pas (pas de champ fantôme)', () => {
		expect(
			isLibraryOptionVisible('preferredMetadataLanguage', 'movies', NO_CAPABILITIES)
		).toBe(false);
		expect(isLibraryOptionVisible('saveLocalMetadata', 'movies', NO_CAPABILITIES)).toBe(false);
		expect(
			isLibraryOptionVisible('preferredMetadataLanguage', 'movies', FULL_CAPABILITIES)
		).toBe(true);
		expect(isLibraryOptionVisible('saveLocalMetadata', 'movies', FULL_CAPABILITIES)).toBe(true);
		expect(isLibraryOptionVisible('saveSubtitlesWithMedia', 'movies', NO_CAPABILITIES)).toBe(true);
		expect(isLibraryOptionVisible('saveSubtitlesWithMedia', 'music', FULL_CAPABILITIES)).toBe(
			false
		);
	});
});

describe('lecture et écriture des options', () => {
	it('lit les valeurs existantes sans dépendre des champs absents', () => {
		const settings = readLibrarySettings(OPTIONS);

		expect(settings).toMatchObject({
			enabled: true,
			enableRealtimeMonitor: true,
			saveLocalMetadata: true,
			seasonZeroDisplayName: 'Spéciaux',
			automaticRefreshIntervalDays: 30,
			preferredMetadataLanguage: 'fr',
			metadataCountryCode: 'BE',
			allowEmbeddedSubtitles: 'AllowText',
			customTagDelimiters: '/|',
			delimiterWhitelist: 'x264\nx265'
		});

		const empty = readLibrarySettings({});
		expect(empty.enabled).toBe(true);
		expect(empty.seasonZeroDisplayName).toBe('Specials');
		expect(empty.automaticRefreshIntervalDays).toBe(0);
		expect(empty.allowEmbeddedSubtitles).toBe('AllowAll');
	});

	it('réécrit les champs édités en conservant les options inconnues', () => {
		const settings: LibrarySettings = {
			...readLibrarySettings(OPTIONS),
			seasonZeroDisplayName: '  Spéciaux  ',
			customTagDelimiters: '/;',
			delimiterWhitelist: 'x264\n\nx265\n'
		};

		const updated = applyLibrarySettings(OPTIONS, settings);

		expect(updated.SeasonZeroDisplayName).toBe('Spéciaux');
		expect(updated.CustomTagDelimiters).toEqual(['/', ';']);
		expect(updated.DelimiterWhitelist).toEqual(['x264', 'x265']);
		expect(updated.TypeOptions).toEqual(OPTIONS.TypeOptions);
		expect(updated.Enabled).toBe(true);
	});
});

describe('validation des réglages', () => {
	const base = readLibrarySettings(OPTIONS);

	it('exige un nom de saison spéciale pour les séries', () => {
		expect(
			validateLibrarySettings({ ...base, seasonZeroDisplayName: '  ' }, 'tvshows')
		).toEqual({ seasonZeroDisplayName: true });

		expect(
			validateLibrarySettings({ ...base, seasonZeroDisplayName: '' }, 'movies')
		).toEqual({});
	});

	it('refuse un intervalle de rafraîchissement non proposé', () => {
		expect(
			validateLibrarySettings({ ...base, automaticRefreshIntervalDays: 42 }, 'movies')
		).toEqual({ automaticRefreshIntervalDays: true });
		expect(
			validateLibrarySettings({ ...base, automaticRefreshIntervalDays: 0 }, 'movies')
		).toEqual({});
	});
});

describe('état de scan exposé par le serveur', () => {
	it('considère Active et Queued comme un scan en cours', () => {
		expect(isRefreshActive('Active')).toBe(true);
		expect(isRefreshActive('Queued')).toBe(true);
		expect(isRefreshActive('Idle')).toBe(false);
		expect(isRefreshActive(undefined)).toBe(false);
	});
});

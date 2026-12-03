import { describe, expect, it } from 'bun:test';

import type { ServerConfiguration } from '@jellyfin/sdk/lib/generated-client/models/server-configuration';
import {
	applyDisplaySettings,
	applyMetadataSettings,
	applyNfoSettings,
	readDisplaySettings,
	readMetadataSettings,
	readNfoSettings,
	validateMetadataSettings
} from '#lib/dashboard/libraries/settings.js';

const CONFIGURATION: ServerConfiguration = {
	ServerName: 'guinness',
	UICulture: 'fr',
	PreferredMetadataLanguage: 'fr',
	MetadataCountryCode: 'BE',
	DummyChapterDuration: 0,
	ChapterImageResolution: 'MatchSource',
	EnableFolderView: true,
	DisplaySpecialsWithinSeasons: false,
	EnableGroupingMoviesIntoCollections: true,
	EnableGroupingShowsIntoCollections: false,
	EnableExternalContentInSuggestions: true,
	// Champ que l'écran n'expose pas : il doit survivre intact à un enregistrement.
	QuickConnectAvailable: true
};

describe('réglages d’affichage', () => {
	it('lit les valeurs serveur et la configuration nommée', () => {
		expect(
			readDisplaySettings(CONFIGURATION, { UseFileCreationTimeForDateAdded: true })
		).toEqual({
			dateAddedBehavior: 'file',
			displayFolderView: true,
			displaySpecialsWithinSeasons: false,
			groupMoviesIntoCollections: true,
			groupShowsIntoCollections: false,
			externalContentInSuggestions: true
		});

		expect(readDisplaySettings({}, {}).dateAddedBehavior).toBe('import');
	});

	it('n’écrit que les options exposées, sans champ fantôme', () => {
		const values = readDisplaySettings(CONFIGURATION, {});
		const { configuration, metadata } = applyDisplaySettings(CONFIGURATION, values, {
			dateAddedBehavior: 'file',
			displayFolderView: false,
			displaySpecialsWithinSeasons: true,
			groupMoviesIntoCollections: false,
			groupShowsIntoCollections: true,
			externalContentInSuggestions: false
		});

		expect(metadata).toEqual({ UseFileCreationTimeForDateAdded: true });
		expect(configuration).toMatchObject({
			ServerName: 'guinness',
			QuickConnectAvailable: true,
			EnableFolderView: false,
			DisplaySpecialsWithinSeasons: true,
			EnableGroupingMoviesIntoCollections: false,
			EnableGroupingShowsIntoCollections: true,
			EnableExternalContentInSuggestions: false
		});
		// Aucune clé ajoutée : la configuration complète est renvoyée telle quelle.
		expect(Object.keys(configuration).sort()).toEqual(Object.keys(CONFIGURATION).sort());
	});
});

describe('réglages de métadonnées', () => {
	it('lit les quatre valeurs exposées', () => {
		expect(readMetadataSettings(CONFIGURATION)).toEqual({
			preferredMetadataLanguage: 'fr',
			metadataCountryCode: 'BE',
			dummyChapterDuration: 0,
			chapterImageResolution: 'MatchSource'
		});
	});

	it('refuse une durée invalide ou une langue vide avant tout appel', () => {
		const valid = readMetadataSettings(CONFIGURATION);

		expect(
			validateMetadataSettings({ ...valid, dummyChapterDuration: Number.NaN })
		).toEqual({ dummyChapterDuration: true });
		expect(validateMetadataSettings({ ...valid, dummyChapterDuration: -1 })).toEqual({
			dummyChapterDuration: true
		});
		expect(validateMetadataSettings({ ...valid, dummyChapterDuration: 1.5 })).toEqual({
			dummyChapterDuration: true
		});
		expect(validateMetadataSettings({ ...valid, preferredMetadataLanguage: ' ' })).toEqual({
			preferredMetadataLanguage: true
		});
		expect(validateMetadataSettings({ ...valid, metadataCountryCode: '' })).toEqual({
			metadataCountryCode: true
		});
		expect(validateMetadataSettings(valid)).toEqual({});
	});

	it('applique les valeurs et conserve le reste de la configuration', () => {
		const values = readMetadataSettings(CONFIGURATION);
		const configuration = applyMetadataSettings(CONFIGURATION, {
			...values,
			preferredMetadataLanguage: 'en',
			metadataCountryCode: 'US',
			dummyChapterDuration: 5,
			chapterImageResolution: 'P1080'
		});

		expect(configuration).toMatchObject({
			ServerName: 'guinness',
			QuickConnectAvailable: true,
			PreferredMetadataLanguage: 'en',
			MetadataCountryCode: 'US',
			DummyChapterDuration: 5,
			ChapterImageResolution: 'P1080'
		});
		expect(Object.keys(configuration).sort()).toEqual(Object.keys(CONFIGURATION).sort());
	});
});

describe('réglages NFO', () => {
	it('lit et réécrit exactement les options XBMC de la référence', () => {
		const named = {
			UserId: 'user-1',
			ReleaseDateFormat: 'yyyy-MM-dd',
			SaveImagePathsInNfo: true,
			EnablePathSubstitution: false,
			EnableExtraThumbsDuplication: true
		};

		expect(readNfoSettings(named)).toEqual({
			userId: 'user-1',
			saveImagePathsInNfo: true,
			enablePathSubstitution: false,
			enableExtraThumbsDuplication: true
		});

		expect(
			applyNfoSettings(named, {
				userId: '',
				saveImagePathsInNfo: false,
				enablePathSubstitution: true,
				enableExtraThumbsDuplication: false
			})
		).toEqual({
			UserId: '',
			ReleaseDateFormat: 'yyyy-MM-dd',
			SaveImagePathsInNfo: false,
			EnablePathSubstitution: true,
			EnableExtraThumbsDuplication: false
		});
	});

	it('n’expose que les cinq clés du contrat serveur', () => {
		const result = applyNfoSettings({}, readNfoSettings({}));
		expect(Object.keys(result).sort()).toEqual([
			'EnableExtraThumbsDuplication',
			'EnablePathSubstitution',
			'ReleaseDateFormat',
			'SaveImagePathsInNfo',
			'UserId'
		]);
	});
});

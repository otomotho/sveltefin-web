import { describe, expect, it } from 'bun:test';

import type { LiveTvOptions, TaskInfo } from '#lib/api/index.js';
import {
	DVR_GUIDE_DAYS,
	EMPTY_TUNER_FORM,
	applyDvrSettings,
	findRefreshGuideTask,
	guideFormTitle,
	isM3uVariant,
	joinCategories,
	providerConfigurationHref,
	providerSecondary,
	providerTypeName,
	readDvrSettings,
	sortScheduleCountries,
	splitCategories,
	tunerCapabilities,
	tunerFormFromInfo,
	tunerInfoFromForm,
	tunerTypeName
} from '../../src/lib/dashboard/livetv/model.js';

describe('modèle TV en direct (administration) — tuners', () => {
	it('nomme les types de tuner comme la référence', () => {
		expect(tunerTypeName('m3u')).toBe('M3U');
		expect(tunerTypeName('hdhomerun')).toBe('HDHomeRun');
		expect(tunerTypeName('hauppauge')).toBe('Hauppauge');
		expect(tunerTypeName('satip')).toBe('DVB');
		expect(tunerTypeName('inconnu')).toBe('Unknown');
		expect(tunerTypeName(undefined)).toBe('Unknown');
	});

	it('reconnaît la variante M3U de NextPVR', () => {
		expect(isM3uVariant('nextpvr')).toBe(true);
		expect(isM3uVariant('m3u')).toBe(false);
		expect(isM3uVariant(null)).toBe(false);
	});

	it('expose les capacités conditionnelles de chaque type', () => {
		const m3u = tunerCapabilities('m3u');
		expect(m3u).toMatchObject({
			supportsFileOrUrl: true,
			supportsUserAgent: true,
			supportsTunerCount: true,
			supportsFmp4Container: true,
			supportsStreamSharing: true,
			supportsStreamLooping: true,
			supportsIgnoreDts: true,
			supportsReadAtNativeFramerate: true,
			supportsFallbackBitrate: true,
			supportsSubmit: true
		});
		expect(m3u.supportsTunerIpAddress).toBe(false);
		expect(m3u.supportsFavorites).toBe(false);

		const hd = tunerCapabilities('hdhomerun');
		expect(hd).toMatchObject({
			supportsTunerIpAddress: true,
			supportsFavorites: true,
			supportsHwTranscoding: true,
			mayIncludeDrmChannels: true,
			supportsFallbackBitrate: true,
			supportsSubmit: true
		});
		expect(hd.supportsFileOrUrl).toBe(false);
		expect(hd.supportsTunerCount).toBe(false);

		const other = tunerCapabilities('other');
		expect(other.supportsSubmit).toBe(false);
		expect(other.supportsFallbackBitrate).toBe(false);
	});

	it('part d’un formulaire vide avec les valeurs par défaut de la référence', () => {
		expect(EMPTY_TUNER_FORM).toMatchObject({
			type: '',
			tunerCount: '0',
			fallbackMaxStreamingBitrate: '30',
			allowStreamSharing: true,
			ignoreDts: true,
			readAtNativeFramerate: true,
			importFavoritesOnly: false,
			allowHWTranscoding: false
		});
	});

	it('relit un tuner existant et le réécrit sans perte', () => {
		const info = {
			Id: 'tuner-1',
			Type: 'm3u',
			Url: 'http://example.test/list.m3u',
			UserAgent: 'VLC',
			FriendlyName: 'Salon',
			DeviceId: 'device-9',
			TunerCount: 4,
			FallbackMaxStreamingBitrate: 12_000_000,
			ImportFavoritesOnly: false,
			AllowHWTranscoding: false,
			AllowFmp4TranscodingContainer: true,
			AllowStreamSharing: false,
			EnableStreamLooping: true,
			IgnoreDts: false,
			ReadAtNativeFramerate: true
		};

		const form = tunerFormFromInfo(info);
		expect(form).toMatchObject({
			type: 'm3u',
			url: 'http://example.test/list.m3u',
			userAgent: 'VLC',
			friendlyName: 'Salon',
			deviceId: 'device-9',
			tunerCount: '4',
			fallbackMaxStreamingBitrate: '12',
			allowFmp4TranscodingContainer: true,
			allowStreamSharing: false,
			enableStreamLooping: true,
			ignoreDts: false,
			readAtNativeFramerate: true
		});

		expect(tunerInfoFromForm(form)).toEqual({
			Type: 'm3u',
			Url: 'http://example.test/list.m3u',
			UserAgent: 'VLC',
			FriendlyName: 'Salon',
			DeviceId: 'device-9',
			TunerCount: 4,
			FallbackMaxStreamingBitrate: 12_000_000,
			ImportFavoritesOnly: false,
			AllowHWTranscoding: false,
			AllowFmp4TranscodingContainer: true,
			AllowStreamSharing: false,
			EnableStreamLooping: true,
			IgnoreDts: false,
			ReadAtNativeFramerate: true
		});
	});

	it('convertit une variante NextPVR en tuner M3U', () => {
		const info = tunerInfoFromForm({ ...EMPTY_TUNER_FORM, type: 'nextpvr', url: '/tmp/playlist' });

		expect(info.Type).toBe('m3u');
		expect(info.Source).toBe('nextpvr');
	});

	it('remet un bitrate et un nombre de flux par défaut valides', () => {
		const info = tunerInfoFromForm({
			...EMPTY_TUNER_FORM,
			type: 'm3u',
			fallbackMaxStreamingBitrate: '',
			tunerCount: ''
		});

		expect(info.FallbackMaxStreamingBitrate).toBe(30_000_000);
		expect(info.TunerCount).toBe(0);
	});
});

describe('modèle TV en direct (administration) — fournisseurs de guide', () => {
	it('nomme les fournisseurs et construit leur lien de configuration', () => {
		expect(providerTypeName('xmltv')).toBe('XMLTV');
		expect(providerTypeName('schedulesdirect')).toBe('Schedules Direct');
		expect(providerTypeName('autre')).toBe('Unknown');

		// Titre de l'écran d'édition : gabarit de la référence, pas `getProviderName`.
		expect(guideFormTitle('xmltv')).toBe('Xml TV');
		expect(guideFormTitle('schedulesdirect')).toBe('Schedules Direct');
		expect(guideFormTitle('autre')).toBe('Unknown');

		expect(providerConfigurationHref('xmltv')).toBe('#/dashboard/livetv/guide?type=xmltv');
		expect(providerConfigurationHref('schedulesdirect', 'provider-1')).toBe(
			'#/dashboard/livetv/guide?type=schedulesdirect&id=provider-1'
		);
		expect(providerConfigurationHref('autre')).toBeNull();
	});

	it('affiche le chemin ou la programmation en sous-titre', () => {
		expect(providerSecondary({ Type: 'xmltv', Path: '/media/guide.xml' })).toBe(
			'/media/guide.xml'
		);
		expect(providerSecondary({ Type: 'schedulesdirect', ListingsId: 'lineup-1' })).toBe(
			'lineup-1'
		);
		expect(providerSecondary({})).toBe('');
	});

	it('convertit les catégories séparées par une barre verticale', () => {
		expect(splitCategories('Films|Séries')).toEqual(['Films', 'Séries']);
		expect(splitCategories(' Films | | Séries ')).toEqual(['Films', 'Séries']);
		expect(splitCategories('')).toEqual([]);
		expect(joinCategories(['Films', 'Séries'])).toBe('Films|Séries');
		expect(joinCategories(undefined)).toBe('');
	});

	it('trie les pays Schedules Direct en excluant la région ZZZ', () => {
		const countries = {
			Europe: [
				{ fullName: 'Belgique', shortName: 'BE' },
				{ fullName: 'Allemagne', shortName: 'DE' }
			],
			ZZZ: [{ fullName: 'Inconnu', shortName: 'ZZ' }]
		};

		expect(sortScheduleCountries(countries)).toEqual([
			{ name: 'Allemagne', value: 'DE' },
			{ name: 'Belgique', value: 'BE' }
		]);
	});
});

describe('modèle TV en direct (administration) — enregistrements', () => {
	it('relit les réglages DVR et convertit les secondes en minutes', () => {
		const config: LiveTvOptions = {
			GuideDays: 5,
			RecordingPath: '/media/tv',
			MovieRecordingPath: '/media/films',
			SeriesRecordingPath: '/media/series',
			PrePaddingSeconds: 120,
			PostPaddingSeconds: 300,
			RecordingPostProcessor: '/usr/bin/ffmpeg',
			RecordingPostProcessorArguments: '-y',
			SaveRecordingNFO: true,
			SaveRecordingImages: false
		};

		expect(readDvrSettings(config)).toEqual({
			guideDays: '5',
			recordingPath: '/media/tv',
			movieRecordingPath: '/media/films',
			seriesRecordingPath: '/media/series',
			prePaddingMinutes: '2',
			postPaddingMinutes: '5',
			postProcessor: '/usr/bin/ffmpeg',
			postProcessorArguments: '-y',
			saveRecordingNFO: true,
			saveRecordingImages: false
		});
	});

	it('écrit les réglages DVR en conservant les champs non exposés', () => {
		const config: LiveTvOptions = {
			TunerHosts: [{ Id: 'tuner-1', Type: 'm3u' }],
			ListingProviders: [{ Id: 'provider-1', Type: 'xmltv' }],
			EnableRecordingSubfolders: true,
			EnableOriginalAudioWithEncodedRecordings: true,
			PrePaddingSeconds: 0,
			PostPaddingSeconds: 0
		};
		const settings = readDvrSettings(config);

		const applied = applyDvrSettings(config, {
			...settings,
			guideDays: '7',
			recordingPath: '/media/tv',
			movieRecordingPath: '',
			seriesRecordingPath: '/media/series',
			prePaddingMinutes: '1.5',
			postPaddingMinutes: '3',
			postProcessor: '/usr/bin/script',
			postProcessorArguments: '--fast',
			saveRecordingNFO: true,
			saveRecordingImages: true
		});

		expect(applied).toMatchObject({
			GuideDays: 7,
			RecordingPath: '/media/tv',
			MovieRecordingPath: null,
			SeriesRecordingPath: '/media/series',
			PrePaddingSeconds: 90,
			PostPaddingSeconds: 180,
			RecordingPostProcessor: '/usr/bin/script',
			RecordingPostProcessorArguments: '--fast',
			SaveRecordingNFO: true,
			SaveRecordingImages: true,
			EnableRecordingSubfolders: true,
			EnableOriginalAudioWithEncodedRecordings: true,
			TunerHosts: config.TunerHosts,
			ListingProviders: config.ListingProviders
		});
	});

	it('remet une durée de repli à zéro quand la saisie est vide', () => {
		const applied = applyDvrSettings(
			{ PrePaddingSeconds: 120, PostPaddingSeconds: 60 },
			{
				...readDvrSettings({}),
				prePaddingMinutes: '',
				postPaddingMinutes: '2'
			}
		);

		expect(applied.PrePaddingSeconds).toBe(0);
		expect(applied.PostPaddingSeconds).toBe(120);
		expect(applied.GuideDays).toBeNull();
	});

	it('propose les jours de guide de la référence, de 1 à 14', () => {
		expect(DVR_GUIDE_DAYS).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
	});

	it('retrouve la tâche de rafraîchissement du guide', () => {
		const tasks: TaskInfo[] = [
			{ Id: 'task-1', Key: 'ScanMediaLibrary', State: 'Idle' },
			{ Id: 'task-2', Key: 'RefreshGuide', State: 'Running', CurrentProgressPercentage: 42 }
		];

		expect(findRefreshGuideTask(tasks)?.Id).toBe('task-2');
		expect(findRefreshGuideTask([])).toBeUndefined();
	});
});

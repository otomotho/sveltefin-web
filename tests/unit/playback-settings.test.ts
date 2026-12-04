import { describe, expect, it } from 'bun:test';

import type { EncodingOptions, ServerConfiguration } from '#lib/api/index.js';

import {
	CODECS,
	availableCodecs,
	supportsHevcRext,
	supportsHevcVp9TenBit
} from '#lib/dashboard/playback/codecs.js';
import {
	ENCODING_NUMBER_FIELDS,
	RESUME_FIELDS,
	STREAMING_FIELD,
	TRICKPLAY_FIELDS,
	applyEncodingSettings,
	applyResumeSettings,
	applyStreamingSettings,
	applyTrickplaySettings,
	hardwareAccelerationOptions,
	isEncodingFieldVisible,
	readEncodingSettings,
	readResumeSettings,
	readStreamingSettings,
	readTrickplaySettings,
	validateEncodingSettings,
	validateResumeSettings,
	validateStreamingSettings,
	validateTrickplaySettings,
	type EncodingSettings,
	type ResumeSettings,
	type StreamingSettings,
	type TrickplaySettings
} from '#lib/dashboard/playback/settings.js';

function configuration(overrides: Partial<ServerConfiguration> = {}): ServerConfiguration {
	return {
		MinResumePct: 5,
		MaxResumePct: 90,
		MinAudiobookResume: 5,
		MaxAudiobookResume: 5,
		MinResumeDurationSeconds: 300,
		RemoteClientBitrateLimit: 4_000_000,
		TrickplayOptions: {
			EnableHwAcceleration: false,
			EnableHwEncoding: false,
			EnableKeyFrameOnlyExtraction: false,
			ScanBehavior: 'NonBlocking',
			ProcessPriority: 'BelowNormal',
			Interval: 10_000,
			WidthResolutions: [320],
			TileWidth: 10,
			TileHeight: 10,
			Qscale: 4,
			JpegQuality: 90,
			ProcessThreads: 1
		},
		...overrides
	};
}

function encodingOptions(overrides: Partial<EncodingOptions> = {}): EncodingOptions {
	return {
		HardwareAccelerationType: 'none',
		EncoderAppPathDisplay: '/usr/lib/jellyfin-ffmpeg/ffmpeg',
		TranscodingTempPath: '/config/transcodes',
		FallbackFontPath: '/usr/share/fonts',
		EnableFallbackFont: false,
		EnableAudioVbr: true,
		DownMixAudioBoost: 2,
		DownMixStereoAlgorithm: 'None',
		MaxMuxingQueueSize: 2048,
		EnableThrottling: true,
		ThrottleDelaySeconds: 180,
		EnableSegmentDeletion: true,
		SegmentKeepSeconds: 720,
		HardwareDecodingCodecs: ['h264', 'hevc'],
		EnableDecodingColorDepth10Hevc: false,
		EnableDecodingColorDepth10Vp9: false,
		EnableDecodingColorDepth10HevcRext: false,
		EnableDecodingColorDepth12HevcRext: false,
		EnableEnhancedNvdecDecoder: false,
		PreferSystemNativeHwDecoder: false,
		EnableHardwareEncoding: false,
		EnableIntelLowPowerH264HwEncoder: false,
		EnableIntelLowPowerHevcHwEncoder: false,
		AllowHevcEncoding: false,
		AllowAv1Encoding: false,
		EnableTonemapping: false,
		TonemappingAlgorithm: 'none',
		TonemappingMode: 'auto',
		TonemappingRange: 'auto',
		TonemappingDesat: 0,
		TonemappingPeak: 100,
		TonemappingParam: undefined,
		EnableVppTonemapping: false,
		VppTonemappingBrightness: 16,
		VppTonemappingContrast: 1,
		EnableVideoToolboxTonemapping: false,
		EncodingThreadCount: -1,
		EncoderPreset: 'auto',
		H265Crf: 28,
		H264Crf: 23,
		DeinterlaceMethod: 'yadif',
		DeinterlaceDoubleRate: false,
		EnableSubtitleExtraction: true,
		HlsAudioSeekStrategy: 'TrimCopiedAudio',
		...overrides
	};
}

function resumeSettings(overrides: Partial<ResumeSettings> = {}): ResumeSettings {
	return { ...readResumeSettings(configuration()), ...overrides };
}

function streamingSettings(overrides: Partial<StreamingSettings> = {}): StreamingSettings {
	return { ...readStreamingSettings(configuration()), ...overrides };
}

function trickplaySettings(overrides: Partial<TrickplaySettings> = {}): TrickplaySettings {
	return { ...readTrickplaySettings(configuration()), ...overrides };
}

function encodingSettings(overrides: Partial<EncodingSettings> = {}): EncodingSettings {
	return { ...readEncodingSettings(encodingOptions()), ...overrides };
}

describe('playback — reprise de lecture', () => {
	it('lit les cinq pourcentages et la durée depuis la configuration serveur', () => {
		expect(readResumeSettings(configuration())).toEqual({
			minResumePercentage: '5',
			maxResumePercentage: '90',
			minAudiobookResume: '5',
			maxAudiobookResume: '5',
			minResumeDurationSeconds: '300'
		});
	});

	it('écrit les champs convertis en nombres et conserve les autres réglages', () => {
		const loaded = configuration({ ServerName: 'guinness' });

		const applied = applyResumeSettings(
			loaded,
			resumeSettings({
				minResumePercentage: '12',
				maxResumePercentage: '95',
				minAudiobookResume: '3',
				maxAudiobookResume: '7',
				minResumeDurationSeconds: '600'
			})
		);

		expect(applied).toMatchObject({
			MinResumePct: 12,
			MaxResumePct: 95,
			MinAudiobookResume: 3,
			MaxAudiobookResume: 7,
			MinResumeDurationSeconds: 600,
			ServerName: 'guinness'
		});
	});

	it('accepte les bornes de la référence et l’égalité des extrêmes livres audio', () => {
		expect(
			validateResumeSettings(
				resumeSettings({
					minResumePercentage: '0',
					maxResumePercentage: '100',
					minAudiobookResume: '5',
					maxAudiobookResume: '5',
					minResumeDurationSeconds: '0'
				})
			)
		).toEqual([]);
	});

	it('signale un champ vide, non entier ou hors bornes sans appeler le serveur', () => {
		const issues = validateResumeSettings(
			resumeSettings({
				minResumePercentage: '101',
				maxResumePercentage: '',
				minAudiobookResume: '2.5',
				maxAudiobookResume: '0',
				minResumeDurationSeconds: '-1'
			})
		);

		expect(issues).toEqual([
			{ field: 'minResumePercentage', code: 'range' },
			{ field: 'maxResumePercentage', code: 'required' },
			{ field: 'minAudiobookResume', code: 'number' },
			{ field: 'maxAudiobookResume', code: 'range' },
			{ field: 'minResumeDurationSeconds', code: 'range' }
		]);
	});

	it('décrit exactement les cinq champs de la référence', () => {
		expect(RESUME_FIELDS.map((field) => field.field)).toEqual([
			'minResumePercentage',
			'maxResumePercentage',
			'minAudiobookResume',
			'maxAudiobookResume',
			'minResumeDurationSeconds'
		]);
	});
});

describe('playback — streaming', () => {
	it('convertit les octets par seconde du serveur en Mb/s', () => {
		expect(readStreamingSettings(configuration({ RemoteClientBitrateLimit: 4_250_000 }))).toEqual({
			bitrateLimitMbps: '4.25'
		});
	});

	it('affiche une limite vide quand le serveur n’en impose aucune', () => {
		expect(readStreamingSettings(configuration({ RemoteClientBitrateLimit: 0 }))).toEqual({
			bitrateLimitMbps: ''
		});
	});

	it('écrit la limite en octets par seconde (tronquée) et zéro quand le champ est vidé', () => {
		expect(
			applyStreamingSettings(configuration(), streamingSettings({ bitrateLimitMbps: '10.25' }))
				.RemoteClientBitrateLimit
		).toBe(10_250_000);
		expect(
			applyStreamingSettings(configuration(), streamingSettings({ bitrateLimitMbps: '0.333' }))
				.RemoteClientBitrateLimit
		).toBe(333_000);
		expect(
			applyStreamingSettings(configuration(), streamingSettings({ bitrateLimitMbps: '' }))
				.RemoteClientBitrateLimit
		).toBe(0);
	});

	it('refuse une limite négative ou au-delà du plafond de la référence', () => {
		expect(validateStreamingSettings(streamingSettings({ bitrateLimitMbps: '-1' }))).toEqual([
			{ field: 'bitrateLimitMbps', code: 'range' }
		]);
		expect(validateStreamingSettings(streamingSettings({ bitrateLimitMbps: '2147.5' }))).toEqual([
			{ field: 'bitrateLimitMbps', code: 'range' }
		]);
		expect(validateStreamingSettings(streamingSettings({ bitrateLimitMbps: 'abc' }))).toEqual([
			{ field: 'bitrateLimitMbps', code: 'number' }
		]);
		expect(validateStreamingSettings(streamingSettings({ bitrateLimitMbps: '' }))).toEqual([]);
		expect(validateStreamingSettings(streamingSettings({ bitrateLimitMbps: '2147.25' }))).toEqual(
			[]
		);
	});

	it('expose un seul champ, la limite de débit distant', () => {
		expect(STREAMING_FIELD.field).toBe('bitrateLimitMbps');
		expect(STREAMING_FIELD.rule).toEqual({ min: 0, max: 2147.25, allowEmpty: true });
	});
});

describe('playback — trickplay', () => {
	it('lit les options imbriquées avec leurs valeurs par défaut', () => {
		expect(readTrickplaySettings(configuration())).toEqual({
			enableHwAcceleration: false,
			enableHwEncoding: false,
			enableKeyFrameOnlyExtraction: false,
			scanBehavior: 'NonBlocking',
			processPriority: 'BelowNormal',
			interval: '10000',
			widthResolutions: '320',
			tileWidth: '10',
			tileHeight: '10',
			qscale: '4',
			jpegQuality: '90',
			processThreads: '1'
		});
	});

	it('applique les valeurs dans TrickplayOptions et conserve les champs non exposés', () => {
		const loaded = configuration({
			TrickplayOptions: {
				...configuration().TrickplayOptions,
				Interval: 10_000,
				WidthResolutions: [320]
			}
		});

		const applied = applyTrickplaySettings(
			loaded,
			trickplaySettings({
				enableHwAcceleration: true,
				scanBehavior: 'Blocking',
				processPriority: 'High',
				interval: '5000',
				widthResolutions: '320, 640',
				tileWidth: '5',
				tileHeight: '3',
				qscale: '6',
				jpegQuality: '80',
				processThreads: '0'
			})
		);

		expect(applied.TrickplayOptions).toEqual({
			EnableHwAcceleration: true,
			EnableHwEncoding: false,
			EnableKeyFrameOnlyExtraction: false,
			ScanBehavior: 'Blocking',
			ProcessPriority: 'High',
			Interval: 5000,
			WidthResolutions: [320, 640],
			TileWidth: 5,
			TileHeight: 3,
			Qscale: 6,
			JpegQuality: 80,
			ProcessThreads: 0
		});
	});

	it('valide les bornes numériques et la liste de résolutions', () => {
		expect(
			validateTrickplaySettings(
				trickplaySettings({
					interval: '0',
					widthResolutions: '320,abc',
					tileWidth: '0',
					tileHeight: '2',
					qscale: '1',
					jpegQuality: '101',
					processThreads: '-1'
				})
			)
		).toEqual([
			{ field: 'interval', code: 'range' },
			{ field: 'widthResolutions', code: 'list' },
			{ field: 'tileWidth', code: 'range' },
			{ field: 'jpegQuality', code: 'range' },
			{ field: 'qscale', code: 'range' },
			{ field: 'processThreads', code: 'range' }
		]);

		expect(validateTrickplaySettings(trickplaySettings({ widthResolutions: '' }))).toEqual([
			{ field: 'widthResolutions', code: 'required' }
		]);
	});

	it('décrit les six champs numériques de la référence, sans champ obsolète', () => {
		expect(TRICKPLAY_FIELDS.map((field) => field.field)).toEqual([
			'interval',
			'tileWidth',
			'tileHeight',
			'jpegQuality',
			'qscale',
			'processThreads'
		]);
	});
});

describe('playback — transcodage', () => {
	it('lit les options nommées « encoding » avec leurs valeurs', () => {
		const settings = readEncodingSettings(encodingOptions());

		expect(settings).toMatchObject({
			hardwareAccelerationType: 'none',
			encoderAppPathDisplay: '/usr/lib/jellyfin-ffmpeg/ffmpeg',
			transcodingTempPath: '/config/transcodes',
			fallbackFontPath: '/usr/share/fonts',
			enableFallbackFont: false,
			enableAudioVbr: true,
			downMixAudioBoost: '2',
			maxMuxingQueueSize: '2048',
			enableThrottling: true,
			throttleDelaySeconds: '180',
			enableSegmentDeletion: true,
			segmentKeepSeconds: '720',
			hardwareDecodingCodecs: ['h264', 'hevc'],
			encodingThreadCount: -1,
			encoderPreset: 'auto',
			h265Crf: '28',
			h264Crf: '23',
			deinterlaceMethod: 'yadif',
			enableSubtitleExtraction: true,
			hlsAudioSeekStrategy: 'TrimCopiedAudio',
			tonemappingParam: ''
		});
	});

	it('écrit les champs modifiés et préserve les options non exposées', () => {
		const loaded = encodingOptions({ SubtitleExtractionTimeoutMinutes: 30 });

		const applied = applyEncodingSettings(
			loaded,
			encodingSettings({
				hardwareAccelerationType: 'qsv',
				hardwareDecodingCodecs: ['h264'],
				enableHardwareEncoding: true,
				downMixAudioBoost: '1.5',
				encodingThreadCount: 4,
				h265Crf: '30',
				enableVppTonemapping: true,
				vppTonemappingBrightness: '20',
				vppTonemappingContrast: '1.25',
				tonemappingParam: ''
			})
		);

		expect(applied).toMatchObject({
			HardwareAccelerationType: 'qsv',
			HardwareDecodingCodecs: ['h264'],
			EnableHardwareEncoding: true,
			DownMixAudioBoost: 1.5,
			EncodingThreadCount: 4,
			H265Crf: 30,
			EnableVppTonemapping: true,
			VppTonemappingBrightness: 20,
			VppTonemappingContrast: 1.25,
			TonemappingParam: 0,
			SubtitleExtractionTimeoutMinutes: 30
		});
	});

	it('ne valide que les champs visibles pour l’accélération choisie', () => {
		const hidden = encodingSettings({
			hardwareAccelerationType: 'v4l2m2m',
			vppTonemappingContrast: '9',
			tonemappingDesat: '-5'
		});

		expect(validateEncodingSettings(hidden)).toEqual([]);

		const visible = encodingSettings({
			hardwareAccelerationType: 'qsv',
			vppTonemappingContrast: '9',
			tonemappingDesat: '-5'
		});

		expect(validateEncodingSettings(visible)).toEqual([
			{ field: 'vppTonemappingContrast', code: 'range' },
			{ field: 'tonemappingDesat', code: 'range' }
		]);
	});

	it('refuse une valeur numérique vide ou hors bornes', () => {
		expect(
			validateEncodingSettings(
				encodingSettings({
					downMixAudioBoost: '',
					maxMuxingQueueSize: 'abc',
					h265Crf: '52',
					h264Crf: '-1',
					throttleDelaySeconds: '5',
					segmentKeepSeconds: '4000'
				})
			)
		).toEqual([
			{ field: 'downMixAudioBoost', code: 'required' },
			{ field: 'maxMuxingQueueSize', code: 'number' },
			{ field: 'h265Crf', code: 'range' },
			{ field: 'h264Crf', code: 'range' },
			{ field: 'throttleDelaySeconds', code: 'range' },
			{ field: 'segmentKeepSeconds', code: 'range' }
		]);
	});

	it('construit les options d’accélération depuis l’énumération du serveur', () => {
		const options = hardwareAccelerationOptions();

		expect(options.map((option) => option.value)).toEqual([
			'none',
			'amf',
			'qsv',
			'nvenc',
			'v4l2m2m',
			'vaapi',
			'videotoolbox',
			'rkmpp'
		]);
		expect(options[0]).toEqual({ value: 'none', labelKey: 'None' });
		expect(options[1]).toEqual({ value: 'amf', label: 'AMD AMF' });
	});

	it('expose les champs conditionnels selon le type d’accélération', () => {
		expect(isEncodingFieldVisible('vaapiDevice', 'vaapi')).toBe(true);
		expect(isEncodingFieldVisible('vaapiDevice', 'qsv')).toBe(false);
		expect(isEncodingFieldVisible('qsvDevice', 'qsv')).toBe(true);
		expect(isEncodingFieldVisible('qsvDevice', 'nvenc')).toBe(false);
		expect(isEncodingFieldVisible('enableEnhancedNvdecDecoder', 'nvenc')).toBe(true);
		expect(isEncodingFieldVisible('preferSystemNativeHwDecoder', 'qsv')).toBe(true);
		expect(isEncodingFieldVisible('enableIntelLowPowerH264HwEncoder', 'vaapi')).toBe(true);
		expect(isEncodingFieldVisible('enableIntelLowPowerH264HwEncoder', 'amf')).toBe(false);
		expect(isEncodingFieldVisible('enableVppTonemapping', 'qsv')).toBe(true);
		expect(isEncodingFieldVisible('enableVppTonemapping', 'nvenc')).toBe(false);
		expect(isEncodingFieldVisible('enableVideoToolboxTonemapping', 'videotoolbox')).toBe(true);
		expect(isEncodingFieldVisible('enableTonemapping', 'none')).toBe(true);
		expect(isEncodingFieldVisible('enableTonemapping', 'v4l2m2m')).toBe(false);
		expect(isEncodingFieldVisible('tonemappingDesat', 'v4l2m2m')).toBe(false);
		expect(isEncodingFieldVisible('maxMuxingQueueSize', 'none')).toBe(true);
	});

	it('n’expose que des champs de la référence, bornés comme elle', () => {
		const fields = ENCODING_NUMBER_FIELDS.map((field) => field.field);

		expect(fields).toEqual([
			'downMixAudioBoost',
			'maxMuxingQueueSize',
			'h265Crf',
			'h264Crf',
			'throttleDelaySeconds',
			'segmentKeepSeconds',
			'vppTonemappingBrightness',
			'vppTonemappingContrast',
			'tonemappingDesat',
			'tonemappingPeak',
			'tonemappingParam'
		]);
		expect(ENCODING_NUMBER_FIELDS.find((field) => field.field === 'h264Crf')?.rule).toEqual({
			min: 0,
			max: 51,
			integer: true
		});
		expect(
			ENCODING_NUMBER_FIELDS.find((field) => field.field === 'tonemappingParam')?.rule
		).toEqual({ min: 0, allowEmpty: true });
	});
});

describe('playback — codecs matériels', () => {
	it('liste les décodeurs compatibles avec chaque accélération', () => {
		expect(availableCodecs('qsv').map((codec) => codec.codec)).toEqual([
			'h264',
			'hevc',
			'mpeg2video',
			'vc1',
			'vp8',
			'vp9',
			'av1'
		]);
		expect(availableCodecs('v4l2m2m').map((codec) => codec.codec)).toEqual(['h264']);
		expect(availableCodecs('none')).toEqual([]);
		expect(CODECS).toHaveLength(9);
	});

	it('limite les profils 10 bits et RExt aux décodeurs qui les supportent', () => {
		expect(supportsHevcVp9TenBit('nvenc')).toBe(true);
		expect(supportsHevcVp9TenBit('videotoolbox')).toBe(false);
		expect(supportsHevcRext('vaapi')).toBe(true);
		expect(supportsHevcRext('amf')).toBe(false);
	});
});

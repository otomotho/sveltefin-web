/**
 * Modèle des quatre écrans de réglages de lecture (#68).
 *
 * Référence : `jellyfin-web@6d967b1`, `src/apps/dashboard/routes/playback/*.tsx`.
 * Les champs, bornes et conversions sont ceux de la référence ; les options
 * d'énumération (accélération, tonemapping, priorités…) viennent de `$lib/api`,
 * donc du SDK généré depuis le serveur : aucune liste d'accélérations codée en
 * dur ne peut dériver de ce que le serveur accepte.
 *
 * Les saisies numériques restent des chaînes dans le formulaire pour signaler
 * une valeur invalide sans la perdre ; `apply*` convertit au moment de l'écriture.
 */
import {
	DeinterlaceMethod,
	DownMixStereoAlgorithms,
	EncoderPreset,
	HardwareAccelerationType,
	HlsAudioSeekStrategy,
	ProcessPriorityClass,
	TonemappingAlgorithm,
	TonemappingMode,
	TonemappingRange,
	TrickplayScanBehavior,
	type EncodingOptions,
	type ServerConfiguration,
	type TrickplayOptions
} from '#lib/api/index.js';

import { supportsHevcRext, supportsHevcVp9TenBit } from './codecs.js';

export interface NumberRule {
	readonly min: number;
	readonly max?: number;
	readonly integer?: boolean;
	readonly allowEmpty?: boolean;
}

export type NumberIssueCode = 'required' | 'number' | 'range';

export interface NumberIssue<F extends string> {
	readonly field: F;
	readonly code: NumberIssueCode;
}

export interface NumberFieldSpec<F extends string> {
	readonly field: F;
	readonly labelKey: string;
	readonly helpKey?: string;
	readonly rule: NumberRule;
	readonly step?: number;
}

export interface LabeledOption<T extends string | number> {
	readonly value: T;
	/** Clé de catalogue ; sinon `label` (nom propre ou valeur technique). */
	readonly labelKey?: string;
	readonly label?: string;
}

export function validateNumber<F extends string>(
	field: F,
	raw: string,
	rule: NumberRule
): NumberIssue<F> | null {
	const value = raw.trim();
	if (value === '') return rule.allowEmpty ? null : { field, code: 'required' };

	if (rule.integer) {
		if (!/^-?\d+$/.test(value)) return { field, code: 'number' };
	} else if (value === '.' || !Number.isFinite(Number(value))) {
		return { field, code: 'number' };
	}

	const number = Number(value);
	if (number < rule.min) return { field, code: 'range' };
	if (rule.max !== undefined && number > rule.max) return { field, code: 'range' };

	return null;
}

/* ------------------------------------------------------------------ reprise */

export interface ResumeSettings {
	minResumePercentage: string;
	maxResumePercentage: string;
	minAudiobookResume: string;
	maxAudiobookResume: string;
	minResumeDurationSeconds: string;
}

export type ResumeField = keyof ResumeSettings;

export const RESUME_FIELDS: readonly NumberFieldSpec<ResumeField>[] = [
	{
		field: 'minResumePercentage',
		labelKey: 'LabelMinResumePercentage',
		helpKey: 'LabelMinResumePercentageHelp',
		rule: { min: 0, max: 100, integer: true },
		step: 1
	},
	{
		field: 'maxResumePercentage',
		labelKey: 'LabelMaxResumePercentage',
		helpKey: 'LabelMaxResumePercentageHelp',
		rule: { min: 1, max: 100, integer: true },
		step: 1
	},
	{
		field: 'minAudiobookResume',
		labelKey: 'LabelMinAudiobookResume',
		helpKey: 'LabelMinAudiobookResumeHelp',
		rule: { min: 0, max: 100, integer: true },
		step: 1
	},
	{
		field: 'maxAudiobookResume',
		labelKey: 'LabelMaxAudiobookResume',
		helpKey: 'LabelMaxAudiobookResumeHelp',
		rule: { min: 1, max: 100, integer: true },
		step: 1
	},
	{
		field: 'minResumeDurationSeconds',
		labelKey: 'LabelMinResumeDuration',
		helpKey: 'LabelMinResumeDurationHelp',
		rule: { min: 0, integer: true },
		step: 1
	}
];

function asText(value: number | null | undefined): string {
	return value == null ? '' : String(value);
}

export function readResumeSettings(configuration: ServerConfiguration): ResumeSettings {
	return {
		minResumePercentage: asText(configuration.MinResumePct),
		maxResumePercentage: asText(configuration.MaxResumePct),
		minAudiobookResume: asText(configuration.MinAudiobookResume),
		maxAudiobookResume: asText(configuration.MaxAudiobookResume),
		minResumeDurationSeconds: asText(configuration.MinResumeDurationSeconds)
	};
}

export function applyResumeSettings(
	configuration: ServerConfiguration,
	settings: ResumeSettings
): ServerConfiguration {
	return {
		...configuration,
		MinResumePct: Number.parseInt(settings.minResumePercentage, 10),
		MaxResumePct: Number.parseInt(settings.maxResumePercentage, 10),
		MinAudiobookResume: Number.parseInt(settings.minAudiobookResume, 10),
		MaxAudiobookResume: Number.parseInt(settings.maxAudiobookResume, 10),
		MinResumeDurationSeconds: Number.parseInt(settings.minResumeDurationSeconds, 10)
	};
}

export function validateResumeSettings(settings: ResumeSettings): NumberIssue<ResumeField>[] {
	const issues: NumberIssue<ResumeField>[] = [];

	for (const field of RESUME_FIELDS) {
		const issue = validateNumber(field.field, settings[field.field], field.rule);
		if (issue) issues.push(issue);
	}

	return issues;
}

/* ---------------------------------------------------------------- streaming */

export interface StreamingSettings {
	bitrateLimitMbps: string;
}

export type StreamingField = keyof StreamingSettings;

export const STREAMING_FIELD: NumberFieldSpec<StreamingField> = {
	field: 'bitrateLimitMbps',
	labelKey: 'LabelRemoteClientBitrateLimit',
	helpKey: 'LabelRemoteClientBitrateLimitHelp',
	rule: { min: 0, max: 2147.25, allowEmpty: true },
	step: 0.25
};

export function readStreamingSettings(configuration: ServerConfiguration): StreamingSettings {
	const limit = configuration.RemoteClientBitrateLimit;

	return { bitrateLimitMbps: limit ? String(limit / 1e6) : '' };
}

export function applyStreamingSettings(
	configuration: ServerConfiguration,
	settings: StreamingSettings
): ServerConfiguration {
	const raw = settings.bitrateLimitMbps.trim();
	const mbps = raw === '' ? 0 : Number(raw);

	return { ...configuration, RemoteClientBitrateLimit: Math.trunc(1e6 * mbps) };
}

export function validateStreamingSettings(
	settings: StreamingSettings
): NumberIssue<StreamingField>[] {
	const issue = validateNumber(
		STREAMING_FIELD.field,
		settings.bitrateLimitMbps,
		STREAMING_FIELD.rule
	);

	return issue ? [issue] : [];
}

/* ----------------------------------------------------------------- trickplay */

export interface TrickplaySettings {
	enableHwAcceleration: boolean;
	enableHwEncoding: boolean;
	enableKeyFrameOnlyExtraction: boolean;
	scanBehavior: TrickplayScanBehavior;
	processPriority: ProcessPriorityClass;
	interval: string;
	widthResolutions: string;
	tileWidth: string;
	tileHeight: string;
	qscale: string;
	jpegQuality: string;
	processThreads: string;
}

export type TrickplayNumberField =
	'interval' | 'tileWidth' | 'tileHeight' | 'jpegQuality' | 'qscale' | 'processThreads';

export type TrickplayField = TrickplayNumberField | 'widthResolutions';

export type TrickplayIssue =
	| NumberIssue<TrickplayNumberField>
	| { readonly field: 'widthResolutions'; readonly code: 'required' | 'list' };

export const TRICKPLAY_FIELDS: readonly NumberFieldSpec<TrickplayNumberField>[] = [
	{
		field: 'interval',
		labelKey: 'LabelImageInterval',
		helpKey: 'LabelImageIntervalHelp',
		rule: { min: 1, integer: true },
		step: 1
	},
	{
		field: 'tileWidth',
		labelKey: 'LabelTileWidth',
		helpKey: 'LabelTileWidthHelp',
		rule: { min: 1, integer: true },
		step: 1
	},
	{
		field: 'tileHeight',
		labelKey: 'LabelTileHeight',
		helpKey: 'LabelTileHeightHelp',
		rule: { min: 1, integer: true },
		step: 1
	},
	{
		field: 'jpegQuality',
		labelKey: 'LabelJpegQuality',
		helpKey: 'LabelJpegQualityHelp',
		rule: { min: 1, max: 100, integer: true },
		step: 1
	},
	{
		field: 'qscale',
		labelKey: 'LabelQscale',
		helpKey: 'LabelQscaleHelp',
		rule: { min: 2, max: 31, integer: true },
		step: 1
	},
	{
		field: 'processThreads',
		labelKey: 'LabelTrickplayThreads',
		helpKey: 'LabelTrickplayThreadsHelp',
		rule: { min: 0, integer: true },
		step: 1
	}
];

export const TRICKPLAY_SCAN_BEHAVIORS: readonly LabeledOption<TrickplayScanBehavior>[] = [
	{ value: TrickplayScanBehavior.NonBlocking, labelKey: 'NonBlockingScan' },
	{ value: TrickplayScanBehavior.Blocking, labelKey: 'BlockingScan' }
];

export const TRICKPLAY_PRIORITIES: readonly LabeledOption<ProcessPriorityClass>[] = [
	{ value: ProcessPriorityClass.High, labelKey: 'PriorityHigh' },
	{ value: ProcessPriorityClass.AboveNormal, labelKey: 'PriorityAboveNormal' },
	{ value: ProcessPriorityClass.Normal, labelKey: 'PriorityNormal' },
	{ value: ProcessPriorityClass.BelowNormal, labelKey: 'PriorityBelowNormal' },
	{ value: ProcessPriorityClass.Idle, labelKey: 'PriorityIdle' }
];

export function readTrickplaySettings(configuration: ServerConfiguration): TrickplaySettings {
	const options: TrickplayOptions = configuration.TrickplayOptions ?? {};

	return {
		enableHwAcceleration: options.EnableHwAcceleration ?? false,
		enableHwEncoding: options.EnableHwEncoding ?? false,
		enableKeyFrameOnlyExtraction: options.EnableKeyFrameOnlyExtraction ?? false,
		scanBehavior: options.ScanBehavior ?? TrickplayScanBehavior.NonBlocking,
		processPriority: options.ProcessPriority ?? ProcessPriorityClass.BelowNormal,
		interval: asText(options.Interval ?? 10_000),
		widthResolutions: (options.WidthResolutions ?? []).join(', '),
		tileWidth: asText(options.TileWidth ?? 10),
		tileHeight: asText(options.TileHeight ?? 10),
		qscale: asText(options.Qscale ?? 4),
		jpegQuality: asText(options.JpegQuality ?? 90),
		processThreads: asText(options.ProcessThreads ?? 1)
	};
}

/** Liste de largeurs : virgules, espaces tolérés, entiers positifs uniquement. */
export function parseWidthResolutions(value: string): number[] {
	return value
		.split(',')
		.map((part) => part.trim())
		.filter((part) => part.length > 0)
		.map(Number);
}

export function applyTrickplaySettings(
	configuration: ServerConfiguration,
	settings: TrickplaySettings
): ServerConfiguration {
	return {
		...configuration,
		TrickplayOptions: {
			...(configuration.TrickplayOptions ?? {}),
			EnableHwAcceleration: settings.enableHwAcceleration,
			EnableHwEncoding: settings.enableHwEncoding,
			EnableKeyFrameOnlyExtraction: settings.enableKeyFrameOnlyExtraction,
			ScanBehavior: settings.scanBehavior,
			ProcessPriority: settings.processPriority,
			Interval: Number.parseInt(settings.interval, 10),
			WidthResolutions: parseWidthResolutions(settings.widthResolutions),
			TileWidth: Number.parseInt(settings.tileWidth, 10),
			TileHeight: Number.parseInt(settings.tileHeight, 10),
			Qscale: Number.parseInt(settings.qscale, 10),
			JpegQuality: Number.parseInt(settings.jpegQuality, 10),
			ProcessThreads: Number.parseInt(settings.processThreads, 10)
		}
	};
}

export function validateTrickplaySettings(settings: TrickplaySettings): TrickplayIssue[] {
	const issues: TrickplayIssue[] = [];
	const [first, ...rest] = TRICKPLAY_FIELDS;

	if (first) {
		const issue = validateNumber(first.field, settings[first.field], first.rule);
		if (issue) issues.push(issue);
	}

	const widths = settings.widthResolutions.trim();
	if (widths === '') {
		issues.push({ field: 'widthResolutions', code: 'required' });
	} else {
		const parts = widths.split(',').map((part) => part.trim());
		const valid = parts.every((part) => part !== '' && /^\d+$/.test(part) && Number(part) > 0);
		if (!valid) issues.push({ field: 'widthResolutions', code: 'list' });
	}

	for (const field of rest) {
		const issue = validateNumber(field.field, settings[field.field], field.rule);
		if (issue) issues.push(issue);
	}

	return issues;
}

/* ---------------------------------------------------------------- transcodage */

const HWA_SELECTED: readonly HardwareAccelerationType[] = [
	'amf',
	'nvenc',
	'qsv',
	'vaapi',
	'rkmpp',
	'videotoolbox'
];

const ACCELERATION_LABELS: Readonly<Record<string, string>> = {
	amf: 'AMD AMF',
	qsv: 'Intel QuickSync (QSV)',
	nvenc: 'NVIDIA NVENC',
	v4l2m2m: 'Video4Linux2 (V4L2)',
	vaapi: 'Video Acceleration API (VAAPI)',
	videotoolbox: 'Apple VideoToolbox',
	rkmpp: 'Rockchip MPP (RKMPP)'
};

/**
 * Options du sélecteur : l'énumération `HardwareAccelerationType` du SDK, dans
 * l'ordre exposé par le serveur. Rien n'est ajouté ni retiré à la main.
 */
export function hardwareAccelerationOptions(): readonly LabeledOption<HardwareAccelerationType>[] {
	return Object.values(HardwareAccelerationType).map((value) =>
		value === HardwareAccelerationType.None
			? { value, labelKey: 'None' }
			: { value, label: ACCELERATION_LABELS[value] ?? value }
	);
}

export function isHwaSelected(type: HardwareAccelerationType): boolean {
	return HWA_SELECTED.includes(type);
}

export const ENCODING_THREAD_COUNTS: readonly number[] = [
	-1, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 0
];

export const TONEMAPPING_ALGORITHM_OPTIONS: readonly LabeledOption<TonemappingAlgorithm>[] = [
	{ value: 'none', labelKey: 'None' },
	{ value: 'clip', label: 'Clip' },
	{ value: 'linear', label: 'Linear' },
	{ value: 'gamma', label: 'Gamma' },
	{ value: 'reinhard', label: 'Reinhard' },
	{ value: 'hable', label: 'Hable' },
	{ value: 'mobius', label: 'Mobius' },
	{ value: 'bt2390', label: 'BT.2390' }
];

export const TONEMAPPING_MODE_OPTIONS: readonly LabeledOption<TonemappingMode>[] = [
	{ value: 'auto', labelKey: 'Auto' },
	{ value: 'max', label: 'MAX' },
	{ value: 'rgb', label: 'RGB' },
	{ value: 'lum', label: 'LUM' },
	{ value: 'itp', label: 'ITP' }
];

export const TONEMAPPING_RANGE_OPTIONS: readonly LabeledOption<TonemappingRange>[] = [
	{ value: 'auto', labelKey: 'Auto' },
	{ value: 'tv', label: 'TV' },
	{ value: 'pc', label: 'PC' }
];

export const DOWNMIX_ALGORITHM_OPTIONS: readonly LabeledOption<DownMixStereoAlgorithms>[] = [
	{ value: DownMixStereoAlgorithms.None, labelKey: 'None' },
	{ value: DownMixStereoAlgorithms.Dave750, label: 'Dave750' },
	{ value: DownMixStereoAlgorithms.NightmodeDialogue, label: 'NightmodeDialogue' },
	{ value: DownMixStereoAlgorithms.Rfc7845, label: 'RFC7845' },
	{ value: DownMixStereoAlgorithms.Ac4, label: 'AC-4' }
];

export const HLS_AUDIO_SEEK_OPTIONS: readonly LabeledOption<HlsAudioSeekStrategy>[] = [
	{ value: HlsAudioSeekStrategy.TrimCopiedAudio, label: 'TrimCopiedAudio' },
	{ value: HlsAudioSeekStrategy.TranscodeAudio, label: 'TranscodeAudio' }
];

export const ENCODER_PRESET_OPTIONS: readonly LabeledOption<EncoderPreset>[] = [
	{ value: EncoderPreset.Auto, labelKey: 'Auto' },
	{ value: EncoderPreset.Veryslow, label: 'veryslow' },
	{ value: EncoderPreset.Slower, label: 'slower' },
	{ value: EncoderPreset.Slow, label: 'slow' },
	{ value: EncoderPreset.Medium, label: 'medium' },
	{ value: EncoderPreset.Fast, label: 'fast' },
	{ value: EncoderPreset.Faster, label: 'faster' },
	{ value: EncoderPreset.Veryfast, label: 'veryfast' },
	{ value: EncoderPreset.Superfast, label: 'superfast' },
	{ value: EncoderPreset.Ultrafast, label: 'ultrafast' }
];

export const DEINTERLACE_OPTIONS: readonly LabeledOption<DeinterlaceMethod>[] = [
	{ value: DeinterlaceMethod.Yadif, label: 'Yadif' },
	{ value: DeinterlaceMethod.Bwdif, label: 'Bwdif' }
];

export interface EncodingSettings {
	hardwareAccelerationType: HardwareAccelerationType;
	vaapiDevice: string;
	qsvDevice: string;
	hardwareDecodingCodecs: readonly string[];
	enableDecodingColorDepth10Hevc: boolean;
	enableDecodingColorDepth10Vp9: boolean;
	enableDecodingColorDepth10HevcRext: boolean;
	enableDecodingColorDepth12HevcRext: boolean;
	enableEnhancedNvdecDecoder: boolean;
	preferSystemNativeHwDecoder: boolean;
	enableHardwareEncoding: boolean;
	enableIntelLowPowerH264HwEncoder: boolean;
	enableIntelLowPowerHevcHwEncoder: boolean;
	allowHevcEncoding: boolean;
	allowAv1Encoding: boolean;
	enableVppTonemapping: boolean;
	vppTonemappingBrightness: string;
	vppTonemappingContrast: string;
	enableVideoToolboxTonemapping: boolean;
	enableTonemapping: boolean;
	tonemappingAlgorithm: TonemappingAlgorithm;
	tonemappingMode: TonemappingMode;
	tonemappingRange: TonemappingRange;
	tonemappingDesat: string;
	tonemappingPeak: string;
	tonemappingParam: string;
	encodingThreadCount: number;
	encoderAppPathDisplay: string;
	transcodingTempPath: string;
	fallbackFontPath: string;
	enableFallbackFont: boolean;
	enableAudioVbr: boolean;
	downMixAudioBoost: string;
	downMixStereoAlgorithm: DownMixStereoAlgorithms;
	hlsAudioSeekStrategy: HlsAudioSeekStrategy;
	maxMuxingQueueSize: string;
	encoderPreset: EncoderPreset;
	h265Crf: string;
	h264Crf: string;
	deinterlaceMethod: DeinterlaceMethod;
	deinterlaceDoubleRate: boolean;
	enableSubtitleExtraction: boolean;
	enableThrottling: boolean;
	enableSegmentDeletion: boolean;
	throttleDelaySeconds: string;
	segmentKeepSeconds: string;
}

export type EncodingField = keyof EncodingSettings;

export type EncodingNumberField =
	| 'downMixAudioBoost'
	| 'maxMuxingQueueSize'
	| 'h265Crf'
	| 'h264Crf'
	| 'throttleDelaySeconds'
	| 'segmentKeepSeconds'
	| 'tonemappingDesat'
	| 'tonemappingPeak'
	| 'tonemappingParam'
	| 'vppTonemappingBrightness'
	| 'vppTonemappingContrast';

export const ENCODING_NUMBER_FIELDS: readonly NumberFieldSpec<EncodingNumberField>[] = [
	{
		field: 'downMixAudioBoost',
		labelKey: 'LabelDownMixAudioScale',
		helpKey: 'LabelDownMixAudioScaleHelp',
		rule: { min: 0.5, max: 3 },
		step: 0.1
	},
	{
		field: 'maxMuxingQueueSize',
		labelKey: 'LabelMaxMuxingQueueSize',
		helpKey: 'LabelMaxMuxingQueueSizeHelp',
		rule: { min: 0, integer: true }
	},
	{ field: 'h265Crf', labelKey: 'LabelH265Crf', rule: { min: 0, max: 51, integer: true } },
	{
		field: 'h264Crf',
		labelKey: 'LabelH264Crf',
		helpKey: 'H264CrfHelp',
		rule: { min: 0, max: 51, integer: true }
	},
	{
		field: 'throttleDelaySeconds',
		labelKey: 'LabelThrottleDelaySeconds',
		helpKey: 'LabelThrottleDelaySecondsHelp',
		rule: { min: 10, max: 3600, integer: true }
	},
	{
		field: 'segmentKeepSeconds',
		labelKey: 'LabelSegmentKeepSeconds',
		helpKey: 'LabelSegmentKeepSecondsHelp',
		rule: { min: 10, max: 3600, integer: true }
	},
	{
		field: 'vppTonemappingBrightness',
		labelKey: 'LabelVppTonemappingBrightness',
		helpKey: 'LabelVppTonemappingBrightnessHelp',
		rule: { min: 0, max: 100 },
		step: 0.00001
	},
	{
		field: 'vppTonemappingContrast',
		labelKey: 'LabelVppTonemappingContrast',
		helpKey: 'LabelVppTonemappingContrastHelp',
		rule: { min: 1, max: 2 },
		step: 0.00001
	},
	{
		field: 'tonemappingDesat',
		labelKey: 'LabelTonemappingDesat',
		helpKey: 'LabelTonemappingDesatHelp',
		rule: { min: 0 },
		step: 0.00001
	},
	{
		field: 'tonemappingPeak',
		labelKey: 'LabelTonemappingPeak',
		helpKey: 'LabelTonemappingPeakHelp',
		rule: { min: 0 },
		step: 0.00001
	},
	{
		field: 'tonemappingParam',
		labelKey: 'LabelTonemappingParam',
		helpKey: 'LabelTonemappingParamHelp',
		rule: { min: 0, allowEmpty: true },
		step: 0.00001
	}
];

/** Champs conditionnels de la référence (rien d'autre n'est masqué). */
export function isEncodingFieldVisible(
	field: EncodingField,
	type: HardwareAccelerationType
): boolean {
	const tonemappingSection = type === 'none' || isHwaSelected(type);

	switch (field) {
		case 'vaapiDevice':
			return type === 'vaapi';
		case 'qsvDevice':
			return type === 'qsv';
		case 'enableEnhancedNvdecDecoder':
			return type === 'nvenc';
		case 'preferSystemNativeHwDecoder':
			return type === 'qsv';
		case 'enableIntelLowPowerH264HwEncoder':
		case 'enableIntelLowPowerHevcHwEncoder':
		case 'enableVppTonemapping':
		case 'vppTonemappingBrightness':
		case 'vppTonemappingContrast':
			return type === 'qsv' || type === 'vaapi';
		case 'enableVideoToolboxTonemapping':
			return type === 'videotoolbox';
		case 'enableHardwareEncoding':
			return type !== 'none';
		case 'enableTonemapping':
		case 'tonemappingDesat':
		case 'tonemappingPeak':
		case 'tonemappingParam':
			return tonemappingSection;
		case 'tonemappingMode':
			return isHwaSelected(type);
		case 'enableDecodingColorDepth10Hevc':
		case 'enableDecodingColorDepth10Vp9':
			return type !== 'none' && supportsHevcVp9TenBit(type);
		case 'enableDecodingColorDepth10HevcRext':
		case 'enableDecodingColorDepth12HevcRext':
			return type !== 'none' && supportsHevcRext(type);
		case 'hardwareDecodingCodecs':
			return type !== 'none';
		default:
			return true;
	}
}

export function readEncodingSettings(options: EncodingOptions): EncodingSettings {
	return {
		hardwareAccelerationType: options.HardwareAccelerationType ?? HardwareAccelerationType.None,
		vaapiDevice: options.VaapiDevice ?? '',
		qsvDevice: options.QsvDevice ?? '',
		hardwareDecodingCodecs: [...(options.HardwareDecodingCodecs ?? [])],
		enableDecodingColorDepth10Hevc: options.EnableDecodingColorDepth10Hevc ?? false,
		enableDecodingColorDepth10Vp9: options.EnableDecodingColorDepth10Vp9 ?? false,
		enableDecodingColorDepth10HevcRext: options.EnableDecodingColorDepth10HevcRext ?? false,
		enableDecodingColorDepth12HevcRext: options.EnableDecodingColorDepth12HevcRext ?? false,
		enableEnhancedNvdecDecoder: options.EnableEnhancedNvdecDecoder ?? false,
		preferSystemNativeHwDecoder: options.PreferSystemNativeHwDecoder ?? false,
		enableHardwareEncoding: options.EnableHardwareEncoding ?? false,
		enableIntelLowPowerH264HwEncoder: options.EnableIntelLowPowerH264HwEncoder ?? false,
		enableIntelLowPowerHevcHwEncoder: options.EnableIntelLowPowerHevcHwEncoder ?? false,
		allowHevcEncoding: options.AllowHevcEncoding ?? false,
		allowAv1Encoding: options.AllowAv1Encoding ?? false,
		enableVppTonemapping: options.EnableVppTonemapping ?? false,
		vppTonemappingBrightness: asText(options.VppTonemappingBrightness ?? 16),
		vppTonemappingContrast: asText(options.VppTonemappingContrast ?? 1),
		enableVideoToolboxTonemapping: options.EnableVideoToolboxTonemapping ?? false,
		enableTonemapping: options.EnableTonemapping ?? false,
		tonemappingAlgorithm: options.TonemappingAlgorithm ?? TonemappingAlgorithm.None,
		tonemappingMode: options.TonemappingMode ?? TonemappingMode.Auto,
		tonemappingRange: options.TonemappingRange ?? TonemappingRange.Auto,
		tonemappingDesat: asText(options.TonemappingDesat ?? 0),
		tonemappingPeak: asText(options.TonemappingPeak ?? 100),
		tonemappingParam: asText(options.TonemappingParam),
		encodingThreadCount: options.EncodingThreadCount ?? -1,
		encoderAppPathDisplay: options.EncoderAppPathDisplay ?? '',
		transcodingTempPath: options.TranscodingTempPath ?? '',
		fallbackFontPath: options.FallbackFontPath ?? '',
		enableFallbackFont: options.EnableFallbackFont ?? false,
		enableAudioVbr: options.EnableAudioVbr ?? false,
		downMixAudioBoost: asText(options.DownMixAudioBoost ?? 2),
		downMixStereoAlgorithm: options.DownMixStereoAlgorithm ?? DownMixStereoAlgorithms.None,
		hlsAudioSeekStrategy: options.HlsAudioSeekStrategy ?? HlsAudioSeekStrategy.TrimCopiedAudio,
		maxMuxingQueueSize: asText(options.MaxMuxingQueueSize ?? 2048),
		encoderPreset: options.EncoderPreset ?? EncoderPreset.Auto,
		h265Crf: asText(options.H265Crf ?? 28),
		h264Crf: asText(options.H264Crf ?? 23),
		deinterlaceMethod: options.DeinterlaceMethod ?? DeinterlaceMethod.Yadif,
		deinterlaceDoubleRate: options.DeinterlaceDoubleRate ?? false,
		enableSubtitleExtraction: options.EnableSubtitleExtraction ?? false,
		enableThrottling: options.EnableThrottling ?? false,
		enableSegmentDeletion: options.EnableSegmentDeletion ?? false,
		throttleDelaySeconds: asText(options.ThrottleDelaySeconds ?? 180),
		segmentKeepSeconds: asText(options.SegmentKeepSeconds ?? 720)
	};
}

export function applyEncodingSettings(
	options: EncodingOptions,
	settings: EncodingSettings
): EncodingOptions {
	return {
		...options,
		HardwareAccelerationType: settings.hardwareAccelerationType,
		VaapiDevice: settings.vaapiDevice,
		QsvDevice: settings.qsvDevice,
		HardwareDecodingCodecs: [...settings.hardwareDecodingCodecs],
		EnableDecodingColorDepth10Hevc: settings.enableDecodingColorDepth10Hevc,
		EnableDecodingColorDepth10Vp9: settings.enableDecodingColorDepth10Vp9,
		EnableDecodingColorDepth10HevcRext: settings.enableDecodingColorDepth10HevcRext,
		EnableDecodingColorDepth12HevcRext: settings.enableDecodingColorDepth12HevcRext,
		EnableEnhancedNvdecDecoder: settings.enableEnhancedNvdecDecoder,
		PreferSystemNativeHwDecoder: settings.preferSystemNativeHwDecoder,
		EnableHardwareEncoding: settings.enableHardwareEncoding,
		EnableIntelLowPowerH264HwEncoder: settings.enableIntelLowPowerH264HwEncoder,
		EnableIntelLowPowerHevcHwEncoder: settings.enableIntelLowPowerHevcHwEncoder,
		AllowHevcEncoding: settings.allowHevcEncoding,
		AllowAv1Encoding: settings.allowAv1Encoding,
		EnableVppTonemapping: settings.enableVppTonemapping,
		VppTonemappingBrightness: Number(settings.vppTonemappingBrightness),
		VppTonemappingContrast: Number(settings.vppTonemappingContrast),
		EnableVideoToolboxTonemapping: settings.enableVideoToolboxTonemapping,
		EnableTonemapping: settings.enableTonemapping,
		TonemappingAlgorithm: settings.tonemappingAlgorithm,
		TonemappingMode: settings.tonemappingMode,
		TonemappingRange: settings.tonemappingRange,
		TonemappingDesat: Number(settings.tonemappingDesat),
		TonemappingPeak: Number(settings.tonemappingPeak),
		TonemappingParam:
			settings.tonemappingParam.trim() === '' ? 0 : Number(settings.tonemappingParam),
		EncodingThreadCount: settings.encodingThreadCount,
		EncoderAppPathDisplay: settings.encoderAppPathDisplay,
		TranscodingTempPath: settings.transcodingTempPath,
		FallbackFontPath: settings.fallbackFontPath,
		EnableFallbackFont: settings.enableFallbackFont,
		EnableAudioVbr: settings.enableAudioVbr,
		DownMixAudioBoost: Number(settings.downMixAudioBoost),
		DownMixStereoAlgorithm: settings.downMixStereoAlgorithm,
		HlsAudioSeekStrategy: settings.hlsAudioSeekStrategy,
		MaxMuxingQueueSize: Number.parseInt(settings.maxMuxingQueueSize, 10),
		EncoderPreset: settings.encoderPreset,
		H265Crf: Number.parseInt(settings.h265Crf, 10),
		H264Crf: Number.parseInt(settings.h264Crf, 10),
		DeinterlaceMethod: settings.deinterlaceMethod,
		DeinterlaceDoubleRate: settings.deinterlaceDoubleRate,
		EnableSubtitleExtraction: settings.enableSubtitleExtraction,
		EnableThrottling: settings.enableThrottling,
		EnableSegmentDeletion: settings.enableSegmentDeletion,
		ThrottleDelaySeconds: Number.parseInt(settings.throttleDelaySeconds, 10),
		SegmentKeepSeconds: Number.parseInt(settings.segmentKeepSeconds, 10)
	};
}

export function validateEncodingSettings(
	settings: EncodingSettings
): NumberIssue<EncodingNumberField>[] {
	const issues: NumberIssue<EncodingNumberField>[] = [];

	for (const field of ENCODING_NUMBER_FIELDS) {
		if (!isEncodingFieldVisible(field.field, settings.hardwareAccelerationType)) continue;
		const issue = validateNumber(field.field, settings[field.field], field.rule);
		if (issue) issues.push(issue);
	}

	return issues;
}

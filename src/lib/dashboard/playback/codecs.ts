/**
 * Codecs décodables par accélération matérielle.
 *
 * Repris de `jellyfin-web@6d967b1`, `src/apps/dashboard/features/playback/constants/codecs.ts`.
 * La liste est la même que le sélecteur de la référence ; le filtre par type
 * d'accélération est fait par `availableCodecs`, pour que les cases affichées
 * soient toujours celles que le serveur acceptera.
 */
import type { HardwareAccelerationType } from '#lib/api/index.js';

export interface CodecSupport {
	readonly name: string;
	readonly codec: string;
	readonly types: readonly HardwareAccelerationType[];
}

export const CODECS: readonly CodecSupport[] = [
	{
		name: 'H264',
		codec: 'h264',
		types: ['amf', 'nvenc', 'qsv', 'vaapi', 'rkmpp', 'videotoolbox', 'v4l2m2m']
	},
	{
		name: 'HEVC',
		codec: 'hevc',
		types: ['amf', 'nvenc', 'qsv', 'vaapi', 'rkmpp', 'videotoolbox']
	},
	{ name: 'MPEG1', codec: 'mpeg1video', types: ['rkmpp'] },
	{
		name: 'MPEG2',
		codec: 'mpeg2video',
		types: ['amf', 'nvenc', 'qsv', 'vaapi', 'rkmpp']
	},
	{ name: 'MPEG4', codec: 'mpeg4', types: ['nvenc', 'rkmpp'] },
	{ name: 'VC1', codec: 'vc1', types: ['amf', 'nvenc', 'qsv', 'vaapi'] },
	{ name: 'VP8', codec: 'vp8', types: ['nvenc', 'qsv', 'vaapi', 'rkmpp', 'videotoolbox'] },
	{
		name: 'VP9',
		codec: 'vp9',
		types: ['amf', 'nvenc', 'qsv', 'vaapi', 'rkmpp', 'videotoolbox']
	},
	{
		name: 'AV1',
		codec: 'av1',
		types: ['amf', 'nvenc', 'qsv', 'vaapi', 'rkmpp', 'videotoolbox']
	}
];

/** Décodeurs qui supportent HEVC et VP9 en 10 bits. */
export const HEVC_VP9_HW_DECODING_TYPES: readonly HardwareAccelerationType[] = [
	'amf',
	'nvenc',
	'qsv',
	'vaapi',
	'rkmpp'
];

/** Décodeurs qui supportent HEVC RExt (8/10 et 12 bits). */
export const HEVC_REXT_DECODING_TYPES: readonly HardwareAccelerationType[] = [
	'nvenc',
	'qsv',
	'vaapi'
];

export function availableCodecs(type: HardwareAccelerationType): readonly CodecSupport[] {
	if (type === 'none') return [];

	return CODECS.filter((codec) => codec.types.includes(type));
}

/** Noms de profils techniques, comme la référence (pas des libellés traduisibles). */
export const HEVC_10BIT_PROFILE = 'HEVC 10bit';
export const VP9_10BIT_PROFILE = 'VP9 10bit';
export const HEVC_REXT_8_10_PROFILE = 'HEVC RExt 8/10bit';
export const HEVC_REXT_12_PROFILE = 'HEVC RExt 12bit';

export function supportsHevcVp9TenBit(type: HardwareAccelerationType): boolean {
	return HEVC_VP9_HW_DECODING_TYPES.includes(type);
}

export function supportsHevcRext(type: HardwareAccelerationType): boolean {
	return HEVC_REXT_DECODING_TYPES.includes(type);
}

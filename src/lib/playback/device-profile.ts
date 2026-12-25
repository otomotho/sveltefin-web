/**
 * Construction du `DeviceProfile` DLNA/Jellyfin, portée depuis
 * `jellyfin-web@6d967b1` (`src/scripts/browserDeviceProfile.js`).
 *
 * Le builder est pur : il ne lit que les capacités déclarées
 * (`DeclaredCapabilities`) et les préférences passées en `settings`. Les
 * valeurs constantes sont celles de la référence, nommées pour qu'on sache
 * d'où elles viennent — aucune capacité de codec n'est supposée ici.
 *
 * Divergences assumées (documentées dans la PR #31) :
 * - les branches TV qui dépendent de `webapis`/`NativeShell` restent pilotees
 *   par les drapeaux déclarés (`tizenFhd`) au lieu d'appeler la plateforme ;
 * - le profil est sérialisé tel que le serveur le reçoit (mêmes clés, mêmes
 *   chaînes `MinSegments` que la référence), d'où le type local
 *   `PlaybackDeviceProfile` plutôt que le modèle SDK.
 */
import type { DeclaredCapabilities, PlatformCapabilities } from './capabilities.js';

/** Plafond global de la référence (`getMaxBitrate`). */
export const REFERENCE_MAX_STREAMING_BITRATE = 120_000_000;
/** Plafond des fichiers statiques (`MaxStaticBitrate`). */
export const REFERENCE_MAX_STATIC_BITRATE = 100_000_000;
/** Plafond du transcode audio (`MusicStreamingTranscodingBitrate`). */
export const REFERENCE_MUSIC_TRANSCODING_BITRATE = 384_000;

type ProfileType = 'Video' | 'Audio' | 'VideoAudio' | 'Photo' | 'Subtitle';
type EncodingContext = 'Streaming' | 'Static';
type StreamProtocol = 'http' | 'hls';
type SubtitleMethod = 'Encode' | 'Embed' | 'External' | 'Hls';

export interface PlaybackProfileCondition {
	Condition: string;
	Property: string;
	Value: string;
	IsRequired?: boolean;
}

export interface PlaybackDirectPlayProfile {
	Container?: string;
	AudioCodec?: string | null;
	VideoCodec?: string | null;
	Type?: ProfileType;
}

export interface PlaybackTranscodingProfile {
	Container?: string;
	Type?: ProfileType;
	VideoCodec?: string;
	AudioCodec?: string;
	Context?: EncodingContext;
	Protocol?: StreamProtocol;
	MaxAudioChannels?: string | null;
	MinSegments?: string | number;
	SegmentLength?: number;
	BreakOnNonKeyFrames?: boolean | null;
	EnableAudioVbrEncoding?: boolean;
	Conditions?: PlaybackProfileCondition[];
	ApplyConditions?: PlaybackProfileCondition[];
}

export interface PlaybackCodecProfile {
	Type?: ProfileType;
	Codec?: string | null;
	Container?: string | null;
	SubContainer?: string | null;
	Conditions?: PlaybackProfileCondition[];
}

export interface PlaybackContainerProfile {
	Type?: ProfileType;
	Conditions?: PlaybackProfileCondition[];
}

export interface PlaybackSubtitleProfile {
	Format?: string | null;
	Method?: SubtitleMethod;
	Container?: string | null;
}

export interface PlaybackResponseProfile {
	Type?: ProfileType;
	Container?: string;
	MimeType?: string;
}

/** Forme sérialisée envoyée dans `PlaybackInfoDto.DeviceProfile`. */
export interface PlaybackDeviceProfile {
	MaxStreamingBitrate?: number;
	MaxStaticBitrate?: number;
	MusicStreamingTranscodingBitrate?: number;
	DirectPlayProfiles?: PlaybackDirectPlayProfile[];
	TranscodingProfiles?: PlaybackTranscodingProfile[];
	ContainerProfiles?: PlaybackContainerProfile[];
	CodecProfiles?: PlaybackCodecProfile[];
	SubtitleProfiles?: PlaybackSubtitleProfile[];
	ResponseProfiles?: PlaybackResponseProfile[];
}

/**
 * Préférences consommées par le builder. Les noms sont ceux de la référence
 * (`appSettings`/`userSettings`) ; les valeurs par défaut aussi.
 */
export interface ProfileSettings {
	readonly allowedAudioChannels: number;
	readonly alwaysRemuxFlac: boolean;
	readonly alwaysRemuxMp3: boolean;
	readonly disableVbrAudio: boolean;
	readonly enableDts: boolean;
	readonly enableHi10p: boolean;
	readonly enableTrueHd: boolean;
	readonly limitSegmentLength: boolean;
	/** `undefined` = défaut de plateforme (safari/firefox/chrome/edgeChromium). */
	readonly preferFmp4Hls: boolean | undefined;
	readonly renderPgsSubtitles: boolean;
	/** `appSettings.get('subtitleburnin')`. */
	readonly subtitleBurnIn: string | undefined;
}

export const DEFAULT_PROFILE_SETTINGS: ProfileSettings = {
	allowedAudioChannels: -1,
	alwaysRemuxFlac: false,
	alwaysRemuxMp3: false,
	disableVbrAudio: false,
	enableDts: false,
	enableHi10p: false,
	enableTrueHd: false,
	limitSegmentLength: false,
	preferFmp4Hls: undefined,
	renderPgsSubtitles: false,
	subtitleBurnIn: undefined
};

export interface DeviceProfileOptions {
	readonly settings?: Partial<ProfileSettings>;
	readonly supportsHevc?: boolean;
	readonly supportsHdr10?: boolean;
	readonly supportsHlg?: boolean;
	readonly supportsDolbyVision?: boolean;
	readonly supportsDts?: boolean;
	readonly supportsTrueHd?: boolean;
	readonly supportsMp2VideoAudio?: boolean;
	readonly audioChannels?: number;
	readonly maxVideoWidth?: number;
	readonly globalMaxVideoBitrate?: number | null;
	readonly enableHls?: boolean;
	readonly enableHlsAudio?: boolean;
	readonly enableSsaRender?: boolean;
	readonly enablePgsRender?: boolean;
	readonly isRetry?: boolean;
	readonly disableVideoAudioCodecs?: readonly string[];
	readonly disableHlsVideoAudioCodecs?: readonly string[];
}

const CONTAINER_FALLBACKS = [
	'm2ts',
	'wmv',
	'ts',
	'asf',
	'avi',
	'mpg',
	'mpeg',
	'flv',
	'3gp',
	'mts',
	'trp',
	'vob',
	'vro',
	'mov'
] as const;

const AUDIO_DIRECT_FORMATS = [
	'opus',
	'mp3',
	'mp2',
	'aac',
	'flac',
	'alac',
	'webma',
	'wma',
	'wav',
	'ogg',
	'oga'
] as const;

const AUDIO_TRANSCODE_FORMATS = ['aac', 'mp3', 'opus', 'wav'] as const;
const AUDIO_STATIC_FORMATS = ['opus', 'mp3', 'aac', 'wav'] as const;

const H264_PROFILES = 'high|main|baseline|constrained baseline';
const HEVC_PROFILES = 'main';
const AV1_PROFILES = 'main';

const H264_BASE_LEVEL = 42;
const H264_LEVEL_51 = 51;
const H264_LEVEL_52 = 52;
const HEVC_BASE_LEVEL = 120;
const HEVC_LEVEL_123 = 123;
const HEVC_LEVEL_153 = 153;
const HEVC_LEVEL_183 = 183;
const HEVC_LEVEL_186 = 186;
const AV1_BASE_LEVEL = 15;
const AV1_LEVEL_16 = 16;
const AV1_LEVEL_17 = 17;
const AV1_LEVEL_18 = 18;
const AV1_LEVEL_19 = 19;
const MAX_VIDEO_FRAMERATE = 60;

function probe(caps: DeclaredCapabilities, type: string): string {
	return caps.canPlayType(type).replace(/no/, '');
}

function platform(caps: DeclaredCapabilities): PlatformCapabilities {
	return caps.platform;
}

function versionMajor(caps: DeclaredCapabilities): number {
	return platform(caps).versionMajor ?? 0;
}

function chromeMajor(caps: DeclaredCapabilities): number {
	const p = platform(caps);
	return p.chromeVersion ?? p.versionMajor ?? 0;
}

function firefoxMajor(caps: DeclaredCapabilities): number {
	const p = platform(caps);
	return p.firefoxVersion ?? p.versionMajor ?? 0;
}

function edgeMajor(caps: DeclaredCapabilities): number {
	const p = platform(caps);
	return p.edgeChromiumVersion ?? p.versionMajor ?? 0;
}

function canPlayH264(caps: DeclaredCapabilities): boolean {
	return probe(caps, 'video/mp4; codecs="avc1.42E01E, mp4a.40.2"') !== '';
}

function canPlayHevc(caps: DeclaredCapabilities, options: DeviceProfileOptions): boolean {
	const p = platform(caps);
	if (p.tizen || p.xboxOne || p.web0s || options.supportsHevc) return true;
	if (p.ps4) return false;

	// HEVC Main Level 4.0.
	return (
		probe(caps, 'video/mp4; codecs="hvc1.1.L120"') !== '' ||
		probe(caps, 'video/mp4; codecs="hev1.1.L120"') !== '' ||
		probe(caps, 'video/mp4; codecs="hvc1.1.0.L120"') !== '' ||
		probe(caps, 'video/mp4; codecs="hev1.1.0.L120"') !== ''
	);
}

function canPlayAv1(caps: DeclaredCapabilities): boolean {
	const p = platform(caps);
	if ((p.tizenVersion ?? 0) >= 5.5 || (p.web0sVersion ?? 0) >= 5) return true;
	if (p.xboxOne) return false; // WebView2 annonce AV1 à tort sur Xbox.

	return (
		probe(caps, 'video/mp4; codecs="av01.0.15M.08"') !== '' &&
		probe(caps, 'video/mp4; codecs="av01.0.15M.10"') !== ''
	);
}

function supportsAc3(caps: DeclaredCapabilities): boolean {
	const p = platform(caps);
	if (p.edgeUwp || p.tizen || p.web0s) return true;
	if (p.iOS && (p.iOSVersion ?? 0) < 11) return false;
	return probe(caps, 'audio/mp4; codecs="ac-3"') !== '';
}

function supportsEac3(caps: DeclaredCapabilities): boolean {
	const p = platform(caps);
	if (p.tizen || p.web0s) return true;
	if (p.iOS && (p.iOSVersion ?? 0) < 11) return false;
	return probe(caps, 'audio/mp4; codecs="ec-3"') !== '';
}

function canPlayDts(caps: DeclaredCapabilities): boolean | null {
	const p = platform(caps);
	if ((p.tizenVersion ?? 0) >= 4 || ((p.web0sVersion ?? 0) >= 5 && (p.web0sVersion ?? 0) < 23)) {
		return false;
	}

	if (
		probe(caps, 'video/mp4; codecs="dts-"') !== '' ||
		probe(caps, 'video/mp4; codecs="dts+"') !== ''
	) {
		return true;
	}

	return null;
}

function supportsAc3InHls(caps: DeclaredCapabilities): boolean {
	const p = platform(caps);
	if (p.tizen || p.web0s) return true;
	return (
		probe(caps, 'application/x-mpegurl; codecs="avc1.42E01E, ac-3"') !== '' ||
		probe(caps, 'application/vnd.apple.mpegURL; codecs="avc1.42E01E, ac-3"') !== ''
	);
}

function supportsMp3InHls(caps: DeclaredCapabilities): boolean {
	return (
		probe(caps, 'application/x-mpegurl; codecs="avc1.64001E, mp4a.40.34"') !== '' ||
		probe(caps, 'application/vnd.apple.mpegURL; codecs="avc1.64001E, mp4a.40.34"') !== ''
	);
}

function canPlayAudioFormat(caps: DeclaredCapabilities, format: string): boolean {
	const p = platform(caps);
	let type: string | undefined;

	if (format === 'flac' || format === 'asf') {
		if (p.tizen || p.web0s || p.edgeUwp) return true;
	} else if (format === 'wma') {
		if (p.tizen || p.edgeUwp) return true;
	} else if (format === 'opus') {
		if (p.web0s) return (p.web0sVersion ?? 0) >= 3.5;
		if (p.xboxOne) return false;
		type = 'audio/ogg; codecs="opus"';
	} else if (format === 'alac') {
		if (p.iOS || (p.osx && p.safari)) return true;
	} else if (format === 'mp2') {
		return false;
	}

	if (format === 'webma') type = 'audio/webm';
	else if (format === 'mp2') type = 'audio/mpeg';
	else if (!type) type = `audio/${format}`;

	return probe(caps, type) !== '';
}

function testCanPlayMkv(caps: DeclaredCapabilities): boolean {
	const p = platform(caps);
	if (p.vidaa) return false;
	if (p.tizen || p.web0s) return true;
	// Avant Firefox 160, le support MKV forçait le préchargement du fichier
	// entier avant lecture (issue jellyfin 15521), d'où le refus jusqu'à 159
	// inclus.
	if (p.firefox && firefoxMajor(caps) < 160) return false;
	if (probe(caps, 'video/x-matroska') !== '' || probe(caps, 'video/mkv') !== '') return true;
	if (p.edgeChromium && p.windows) return true;
	return p.edgeUwp === true;
}

function testCanPlayTs(caps: DeclaredCapabilities): boolean {
	const p = platform(caps);
	return p.tizen === true || p.web0s === true || p.edgeUwp === true;
}

function supportsMpeg2Video(caps: DeclaredCapabilities): boolean {
	const p = platform(caps);
	return p.tizen === true || p.web0s === true || p.edgeUwp === true;
}

function supportsVc1(caps: DeclaredCapabilities): boolean {
	const p = platform(caps);
	if (p.tizen || p.web0s || p.edgeUwp) return true;
	return probe(caps, 'video/mp4; codecs="vc-1"') !== '';
}

function supportsHdr10(caps: DeclaredCapabilities, options: DeviceProfileOptions): boolean {
	const p = platform(caps);
	if (options.supportsHdr10 !== undefined) return options.supportsHdr10;

	return (
		p.vidaa === true ||
		p.tizen === true ||
		p.web0s === true ||
		(p.safari === true && ((p.iOS === true && (p.iOSVersion ?? 0) >= 11) || p.osx === true)) ||
		(p.edgeChromium === true && edgeMajor(caps) >= 121) ||
		(p.chrome === true && !p.mobile) ||
		(p.firefox === true && p.osx === true && !p.mobile && firefoxMajor(caps) >= 100)
	);
}

function supportsHlg(caps: DeclaredCapabilities, options: DeviceProfileOptions): boolean {
	if (options.supportsHlg !== undefined) return options.supportsHlg;
	return supportsHdr10(caps, options);
}

function supportsDolbyVision(caps: DeclaredCapabilities, options: DeviceProfileOptions): boolean {
	const p = platform(caps);
	if (options.supportsDolbyVision !== undefined) return options.supportsDolbyVision;
	return p.safari === true && ((p.iOS === true && (p.iOSVersion ?? 0) >= 13) || p.osx === true);
}

function supportedDolbyVisionProfilesHevc(caps: DeclaredCapabilities): number[] {
	if (platform(caps).xboxOne) return [5, 8];

	const profiles: number[] = [];
	if (probe(caps, 'video/mp4; codecs="dvh1.05.06"') !== '') profiles.push(5);
	if (
		probe(caps, 'video/mp4; codecs="dvh1.08.06"') !== '' ||
		(platform(caps).web0sVersion ?? 0) >= 4
	) {
		profiles.push(8);
	}

	return profiles;
}

function supportsDolbyVisionProfileAv1(caps: DeclaredCapabilities): boolean {
	return probe(caps, 'video/mp4; codecs="dav1.10.06"') !== '';
}

function supportsAnamorphicVideo(caps: DeclaredCapabilities): boolean {
	const p = platform(caps);
	return (
		(p.tizenVersion ?? 0) >= 6 ||
		(p.web0sVersion ?? 0) >= 5 ||
		p.chrome === true ||
		p.firefox === true ||
		p.safari === true ||
		p.edgeChromium === true ||
		p.edgeUwp === true ||
		p.iOS === true ||
		p.android === true
	);
}

function getGlobalMaxVideoBitrate(caps: DeclaredCapabilities): number | null {
	const p = platform(caps);
	if (p.ps4) return 8_000_000;
	if (p.tizen && p.tizenFhd) return 20_000_000;
	return null;
}

function getDirectPlayProfileForVideoContainer(
	caps: DeclaredCapabilities,
	options: DeviceProfileOptions,
	container: string,
	videoAudioCodecs: readonly string[]
): PlaybackDirectPlayProfile | null {
	const p = platform(caps);
	let supported = false;
	let profileContainer = container;
	const videoCodecs: string[] = [];
	let audioCodecs: readonly string[] = videoAudioCodecs;

	switch (container) {
		case 'asf':
		case 'wmv':
			supported = p.tizen === true || p.web0s === true || p.edgeUwp === true;
			audioCodecs = [];
			break;
		case 'avi':
			supported = p.tizen === true || p.web0s === true || p.edgeUwp === true;
			if ((p.tizenVersion ?? 0) >= 4) {
				videoCodecs.push('h264');
				if (canPlayHevc(caps, options)) videoCodecs.push('hevc');
			}
			break;
		case 'mpg':
		case 'mpeg':
			supported = p.tizen === true || p.web0s === true || p.edgeUwp === true;
			break;
		case 'flv':
		case '3gp':
		case 'mts':
		case 'trp':
		case 'vob':
		case 'vro':
			supported = p.tizen === true;
			break;
		case 'mov':
			supported =
				p.safari === true ||
				p.tizen === true ||
				p.web0s === true ||
				p.chrome === true ||
				p.edgeChromium === true ||
				p.edgeUwp === true;
			videoCodecs.push('h264');
			break;
		case 'm2ts':
			supported = p.tizen === true || p.web0s === true || p.edgeUwp === true;
			videoCodecs.push('h264');
			if (supportsVc1(caps)) videoCodecs.push('vc1');
			if (supportsMpeg2Video(caps)) videoCodecs.push('mpeg2video');
			break;
		case 'ts':
			supported = testCanPlayTs(caps);
			videoCodecs.push('h264');
			if ((p.tizen || p.web0s) && canPlayHevc(caps, options)) videoCodecs.push('hevc');
			if (supportsVc1(caps)) videoCodecs.push('vc1');
			if (supportsMpeg2Video(caps)) videoCodecs.push('mpeg2video');
			profileContainer = 'ts,mpegts';
			break;
		default:
			break;
	}

	if (!supported) return null;

	return {
		Container: profileContainer,
		Type: 'Video',
		VideoCodec: videoCodecs.join(','),
		AudioCodec: audioCodecs.join(',')
	};
}

function getPhysicalAudioChannels(
	caps: DeclaredCapabilities,
	settings: ProfileSettings,
	options: DeviceProfileOptions
): number {
	if (settings.allowedAudioChannels > 0) return settings.allowedAudioChannels;
	if (options.audioChannels) return options.audioChannels;

	const p = platform(caps);
	const surroundBrowser =
		p.safari === true ||
		p.chrome === true ||
		p.edgeChromium === true ||
		p.firefox === true ||
		p.tv === true ||
		p.ps4 === true ||
		p.xboxOne === true;
	const ac3Eac3 = supportsAc3(caps) || supportsEac3(caps);
	const speakers = caps.audioChannelCount;

	if (ac3Eac3 && surroundBrowser) return speakers > 6 ? speakers : 6;
	if (speakers > 2) return surroundBrowser ? speakers : 2;
	if (speakers > 0) return speakers;
	if (surroundBrowser) return 6;
	return 2;
}

function filterset(list: readonly string[], disabled: readonly string[] | undefined): string[] {
	return disabled ? list.filter((codec) => !disabled.includes(codec)) : [...list];
}

/**
 * Construit le profil de périphérique exact de la référence pour les
 * capacités déclarées.
 */
export function buildDeviceProfile(
	caps: DeclaredCapabilities,
	options: DeviceProfileOptions = {}
): PlaybackDeviceProfile {
	const settings: ProfileSettings = { ...DEFAULT_PROFILE_SETTINGS, ...options.settings };
	const p = platform(caps);
	const bitrate = REFERENCE_MAX_STREAMING_BITRATE;
	const physicalAudioChannels = getPhysicalAudioChannels(caps, settings, options);

	const canPlayVp8 = probe(caps, 'video/webm; codecs="vp8"') !== '';
	const canPlayVp9 = probe(caps, 'video/webm; codecs="vp9"') !== '';
	const safariSupportsOpus =
		p.safari === true &&
		versionMajor(caps) >= 17 &&
		probe(caps, 'audio/x-caf; codecs="opus"') !== '';
	const webmAudioCodecs = ['vorbis'];
	const canPlayMkv = testCanPlayMkv(caps);

	const profile: PlaybackDeviceProfile = {
		MaxStreamingBitrate: bitrate,
		MaxStaticBitrate: REFERENCE_MAX_STATIC_BITRATE,
		MusicStreamingTranscodingBitrate: Math.min(bitrate, REFERENCE_MUSIC_TRANSCODING_BITRATE),
		DirectPlayProfiles: []
	};

	let videoAudioCodecs: string[] = [];
	let mkvAudioCodecs: string[] = [];
	let hlsInTsVideoAudioCodecs: string[] = [];
	let hlsInFmp4VideoAudioCodecs: string[] = [];

	const supportsMp3VideoAudio =
		probe(caps, 'video/mp4; codecs="avc1.640029, mp4a.69"') !== '' ||
		probe(caps, 'video/mp4; codecs="avc1.640029, mp4a.6B"') !== '' ||
		probe(caps, 'video/mp4; codecs="avc1.640029, mp3"') !== '';

	let supportsMp2VideoAudio = options.supportsMp2VideoAudio;
	if (supportsMp2VideoAudio === undefined) {
		supportsMp2VideoAudio = p.edgeUwp === true || p.tizen === true || p.web0s === true;
		if (supportsMp3VideoAudio && (p.chrome || p.edgeChromium || firefoxMajor(caps) >= 83)) {
			supportsMp2VideoAudio = true;
		}
		if (p.android) supportsMp2VideoAudio = false;
	}

	let maxVideoWidth: number | null =
		p.xboxOne && typeof window !== 'undefined' ? (window.screen?.width ?? null) : null;
	if (options.maxVideoWidth) maxVideoWidth = options.maxVideoWidth;

	const canPlayAacVideoAudio = probe(caps, 'video/mp4; codecs="avc1.640029, mp4a.40.2"') !== '';
	const canPlayMp3VideoAudioInHls = supportsMp3InHls(caps);
	const canPlayAc3VideoAudio = supportsAc3(caps);
	const canPlayEac3VideoAudio = supportsEac3(caps);
	const canPlayAc3VideoAudioInHls = supportsAc3InHls(caps);

	if (canPlayAacVideoAudio) {
		videoAudioCodecs.push('aac');
		mkvAudioCodecs.push('aac');
		hlsInTsVideoAudioCodecs.push('aac');
		hlsInFmp4VideoAudioCodecs.push('aac');
	}

	if (supportsMp3VideoAudio) {
		videoAudioCodecs.push('mp3');
		mkvAudioCodecs.push('mp3');
	}

	if (p.safari || (supportsMp3VideoAudio && !p.ps4)) {
		hlsInTsVideoAudioCodecs.push('mp3');
	}

	if (canPlayMp3VideoAudioInHls) {
		hlsInFmp4VideoAudioCodecs.push('mp3');
	}

	if (canPlayAc3VideoAudio) {
		videoAudioCodecs.push('ac3');
		mkvAudioCodecs.push('ac3');
		if (p.edgeChromium) hlsInFmp4VideoAudioCodecs.push('ac3');

		if (canPlayEac3VideoAudio) {
			videoAudioCodecs.push('eac3');
			mkvAudioCodecs.push('eac3');
			if (p.edgeChromium) hlsInFmp4VideoAudioCodecs.push('eac3');
		}

		if (canPlayAc3VideoAudioInHls) {
			hlsInTsVideoAudioCodecs.push('ac3');
			hlsInFmp4VideoAudioCodecs.push('ac3');
			if (canPlayEac3VideoAudio) {
				hlsInTsVideoAudioCodecs.push('eac3');
				hlsInFmp4VideoAudioCodecs.push('eac3');
			}
		}
	}

	if (supportsMp2VideoAudio) {
		videoAudioCodecs.push('mp2');
		// Chromium et Firefox ne lisent pas le MP2 dans un MKV : ne l'annoncer
		// que pour les OS TV qui le font (Tizen), comme la référence à 4be956d.
		if (p.tizen) mkvAudioCodecs.push('mp2');
		hlsInTsVideoAudioCodecs.push('mp2');
		hlsInFmp4VideoAudioCodecs.push('mp2');
	}

	const configuredDts = settings.enableDts || options.supportsDts;
	const supportsDts = configuredDts === undefined ? canPlayDts(caps) : configuredDts;

	if (supportsDts) {
		videoAudioCodecs.push('dca', 'dts');
		mkvAudioCodecs.push('dca', 'dts');
	}

	if (p.tizen || p.web0s) {
		videoAudioCodecs.push('pcm_s16le', 'pcm_s24le');
		mkvAudioCodecs.push('pcm_s16le', 'pcm_s24le');
	}

	if (settings.enableTrueHd || options.supportsTrueHd) {
		videoAudioCodecs.push('truehd');
		mkvAudioCodecs.push('truehd');
	}

	if (p.tizen) {
		videoAudioCodecs.push('aac_latm');
		mkvAudioCodecs.push('aac_latm');
	}

	if (canPlayAudioFormat(caps, 'opus')) {
		if (!p.tizen) videoAudioCodecs.push('opus');
		mkvAudioCodecs.push('opus');
		webmAudioCodecs.push('opus');
		hlsInFmp4VideoAudioCodecs.push('opus');
	} else if (safariSupportsOpus) {
		videoAudioCodecs.push('opus');
		mkvAudioCodecs.push('opus');
		webmAudioCodecs.push('opus');
		hlsInFmp4VideoAudioCodecs.push('opus');
	}

	// FLAC dans une vidéo est décalé sur Tizen.
	if (canPlayAudioFormat(caps, 'flac') && !p.tizen) {
		videoAudioCodecs.push('flac');
		mkvAudioCodecs.push('flac');
		hlsInFmp4VideoAudioCodecs.push('flac');
	}

	if (canPlayAudioFormat(caps, 'alac')) {
		videoAudioCodecs.push('alac');
		mkvAudioCodecs.push('alac');
		hlsInFmp4VideoAudioCodecs.push('alac');
	}

	videoAudioCodecs = filterset(videoAudioCodecs, options.disableVideoAudioCodecs);
	mkvAudioCodecs = filterset(mkvAudioCodecs, options.disableVideoAudioCodecs);
	hlsInTsVideoAudioCodecs = filterset(hlsInTsVideoAudioCodecs, options.disableHlsVideoAudioCodecs);
	hlsInFmp4VideoAudioCodecs = filterset(
		hlsInFmp4VideoAudioCodecs,
		options.disableHlsVideoAudioCodecs
	);

	const mp4VideoCodecs: string[] = [];
	const webmVideoCodecs: string[] = [];
	const hlsInTsVideoCodecs: string[] = [];
	const hlsInFmp4VideoCodecs: string[] = [];

	if (
		canPlayAv1(caps) &&
		(p.safari ||
			p.tizen ||
			p.web0s ||
			(!p.mobile && (p.edgeChromium || p.firefox || p.chrome || p.opera)))
	) {
		hlsInFmp4VideoCodecs.push('av1');
	}

	// Firefox n'entre pas dans cette liste : même quand son `canPlayType`
	// annonce HEVC (décodage matériel via l'OS), le flux HLS-fMP4 HEVC échoue
	// dans hls.js (essai réel Firefox 158 / Windows sur un 4K HDR : un seul
	// segment demandé puis MEDIA_ERROR, « Le flux vidéo n’a pas pu être lu »).
	// Firefox transcode en H.264 (voir aussi `enableFmp4Hls = false` plus bas).
	if (
		canPlayHevc(caps, options) &&
		(p.edgeChromium ||
			p.safari ||
			p.tizen ||
			p.web0s ||
			(p.chrome && (!p.android || chromeMajor(caps) >= 105)) ||
			(p.opera && !p.mobile))
	) {
		hlsInFmp4VideoCodecs.push('hevc');
	}

	if (canPlayH264(caps)) {
		mp4VideoCodecs.push('h264');
		hlsInTsVideoCodecs.push('h264');
		hlsInFmp4VideoCodecs.push('h264');
	}

	if (canPlayHevc(caps, options)) {
		mp4VideoCodecs.push('hevc');
		if (p.tizen || p.web0s || p.vidaa) hlsInTsVideoCodecs.push('hevc');
	}

	if (supportsMpeg2Video(caps)) mp4VideoCodecs.push('mpeg2video');
	if (supportsVc1(caps)) mp4VideoCodecs.push('vc1');
	if (p.tizen) mp4VideoCodecs.push('msmpeg4v2');
	if (canPlayVp8) webmVideoCodecs.push('vp8');

	if (canPlayVp9) {
		if (!p.iOS && !(p.firefox && p.osx)) mp4VideoCodecs.push('vp9');
		if (p.safari || p.edgeChromium || p.chrome || p.firefox) hlsInFmp4VideoCodecs.push('vp9');
		if (!p.safari || (p.safari && versionMajor(caps) >= 15 && versionMajor(caps) < 17)) {
			webmVideoCodecs.push('vp9');
		}
	}

	if (canPlayAv1(caps)) {
		mp4VideoCodecs.push('av1');
		if (!p.safari || (p.safari && versionMajor(caps) >= 15 && versionMajor(caps) < 17)) {
			webmVideoCodecs.push('av1');
		}
	}

	if ((!p.safari && canPlayVp8) || p.tizen) {
		videoAudioCodecs.push('vorbis');
		mkvAudioCodecs.push('vorbis');
	}

	const direct = profile.DirectPlayProfiles as PlaybackDirectPlayProfile[];

	if (webmVideoCodecs.length) {
		direct.push({
			Container: 'webm',
			Type: 'Video',
			VideoCodec: webmVideoCodecs.join(','),
			AudioCodec: webmAudioCodecs.join(',')
		});
	}

	if (mp4VideoCodecs.length) {
		direct.push({
			Container: 'mp4,m4v',
			Type: 'Video',
			VideoCodec: mp4VideoCodecs.join(','),
			AudioCodec: videoAudioCodecs.join(',')
		});
	}

	if (canPlayMkv && mp4VideoCodecs.length) {
		direct.push({
			Container: 'mkv',
			Type: 'Video',
			VideoCodec: mp4VideoCodecs.join(','),
			AudioCodec: mkvAudioCodecs.join(',')
		});
	}

	for (const container of CONTAINER_FALLBACKS) {
		const entry = getDirectPlayProfileForVideoContainer(caps, options, container, videoAudioCodecs);
		if (entry) direct.push(entry);
	}

	for (const audioFormat of AUDIO_DIRECT_FORMATS) {
		if (!canPlayAudioFormat(caps, audioFormat)) continue;

		if (audioFormat === 'mp3' && !canPlayMp3VideoAudioInHls) {
			direct.push({ Container: 'ts', AudioCodec: 'mp3', Type: 'Audio' });
		}

		if (audioFormat === 'flac' && settings.alwaysRemuxFlac) {
			direct.push({ Container: 'mp4', AudioCodec: 'flac', Type: 'Audio' });
		} else if (audioFormat !== 'mp3' || !settings.alwaysRemuxMp3) {
			direct.push({ Container: audioFormat, Type: 'Audio' });
		}

		if (audioFormat === 'opus' || audioFormat === 'webma') {
			direct.push({ Container: 'webm', AudioCodec: audioFormat, Type: 'Audio' });
		}

		if (audioFormat === 'aac' || audioFormat === 'alac') {
			direct.push({ Container: 'm4a', AudioCodec: audioFormat, Type: 'Audio' });
			direct.push({ Container: 'm4b', AudioCodec: audioFormat, Type: 'Audio' });
		}
	}

	if (safariSupportsOpus) {
		direct.push({ Container: 'mp4', AudioCodec: 'opus', Type: 'Audio' });
	}

	const transcoding: PlaybackTranscodingProfile[] = [];
	profile.TranscodingProfiles = transcoding;

	const hlsBreakOnNonKeyFrames =
		p.iOS === true || p.osx === true || p.edge === true || !caps.canPlayNativeHls;
	let enableFmp4Hls =
		settings.preferFmp4Hls ??
		(p.safari === true || p.firefox === true || p.chrome === true || p.edgeChromium === true);
	if ((p.safari || p.tizen || p.web0s) && !caps.canPlayNativeHlsInFmp4) enableFmp4Hls = false;
	// Firefox : HLS en TS/H.264 plutôt qu'en fMP4. Le fMP4 y a un historique de
	// bugs (tfdt, bug 2026875 en 149) et le combo HEVC-fMP4 y échoue encore en
	// 158 ; le chemin TS/H.264 est celui qui marche partout.
	if (p.firefox) enableFmp4Hls = false;

	if (caps.canPlayHls && options.enableHlsAudio !== false) {
		transcoding.push({
			Container: enableFmp4Hls ? 'mp4' : 'ts',
			Type: 'Audio',
			AudioCodec: 'aac',
			Context: 'Streaming',
			Protocol: 'hls',
			MaxAudioChannels: physicalAudioChannels.toString(),
			MinSegments: p.iOS || p.osx ? '2' : '1',
			BreakOnNonKeyFrames: hlsBreakOnNonKeyFrames,
			EnableAudioVbrEncoding: !settings.disableVbrAudio
		});
	}

	for (const audioFormat of AUDIO_TRANSCODE_FORMATS) {
		if (!canPlayAudioFormat(caps, audioFormat)) continue;
		transcoding.push({
			Container: audioFormat,
			Type: 'Audio',
			AudioCodec: audioFormat,
			Context: 'Streaming',
			Protocol: 'http',
			MaxAudioChannels: physicalAudioChannels.toString()
		});
	}

	for (const audioFormat of AUDIO_STATIC_FORMATS) {
		if (!canPlayAudioFormat(caps, audioFormat)) continue;
		transcoding.push({
			Container: audioFormat,
			Type: 'Audio',
			AudioCodec: audioFormat,
			Context: 'Static',
			Protocol: 'http',
			MaxAudioChannels: physicalAudioChannels.toString()
		});
	}

	if (caps.canPlayHls && options.enableHls !== false) {
		const segmentLength = settings.limitSegmentLength ? 1 : undefined;

		if (hlsInFmp4VideoCodecs.length && hlsInFmp4VideoAudioCodecs.length && enableFmp4Hls) {
			// Pas de filtre TS/MP4 dans l'API : on annonce HLS en général, le
			// lecteur retente après un échec de direct play (parité référence).
			direct.push({
				Container: 'hls',
				Type: 'Video',
				VideoCodec: hlsInFmp4VideoCodecs.join(','),
				AudioCodec: hlsInFmp4VideoAudioCodecs.join(',')
			});

			transcoding.push({
				Container: 'mp4',
				Type: 'Video',
				AudioCodec: hlsInFmp4VideoAudioCodecs.join(','),
				VideoCodec: hlsInFmp4VideoCodecs.join(','),
				Context: 'Streaming',
				Protocol: 'hls',
				MaxAudioChannels: physicalAudioChannels.toString(),
				MinSegments: p.iOS || p.osx ? '2' : '1',
				BreakOnNonKeyFrames: hlsBreakOnNonKeyFrames,
				SegmentLength: segmentLength
			});
		}

		if (hlsInTsVideoCodecs.length && hlsInTsVideoAudioCodecs.length) {
			direct.push({
				Container: 'hls',
				Type: 'Video',
				VideoCodec: hlsInTsVideoCodecs.join(','),
				AudioCodec: hlsInTsVideoAudioCodecs.join(',')
			});

			transcoding.push({
				Container: 'ts',
				Type: 'Video',
				AudioCodec: hlsInTsVideoAudioCodecs.join(','),
				VideoCodec: hlsInTsVideoCodecs.join(','),
				Context: 'Streaming',
				Protocol: 'hls',
				MaxAudioChannels: physicalAudioChannels.toString(),
				MinSegments: p.iOS || p.osx ? '2' : '1',
				BreakOnNonKeyFrames: hlsBreakOnNonKeyFrames,
				SegmentLength: segmentLength
			});
		}
	}

	const containerProfiles: PlaybackContainerProfile[] = [];
	profile.ContainerProfiles = containerProfiles;

	if ((p.tizenVersion ?? 0) > 0 && (p.tizenVersion ?? 0) < 6.5) {
		containerProfiles.push({
			Type: 'Video',
			Conditions: [
				{
					Condition: 'LessThanEqual',
					Property: 'NumStreams',
					Value: '32',
					IsRequired: false
				}
			]
		});
	}

	const codecProfiles: PlaybackCodecProfile[] = [];
	profile.CodecProfiles = codecProfiles;

	const supportsSecondaryAudio = caps.supportsSecondaryAudio;
	const aacCodecProfileConditions: PlaybackProfileCondition[] = [];

	if (probe(caps, 'video/mp4; codecs="avc1.640029, mp4a.40.5"') === '') {
		aacCodecProfileConditions.push({
			Condition: 'NotEquals',
			Property: 'AudioProfile',
			Value: 'HE-AAC'
		});
	}

	if (!supportsSecondaryAudio) {
		aacCodecProfileConditions.push({
			Condition: 'Equals',
			Property: 'IsSecondaryAudio',
			Value: 'false',
			IsRequired: false
		});
	}

	if (aacCodecProfileConditions.length) {
		codecProfiles.push({
			Type: 'VideoAudio',
			Codec: 'aac',
			Conditions: aacCodecProfileConditions
		});
	}

	const globalAudioCodecProfileConditions: PlaybackProfileCondition[] = [];
	const globalVideoAudioCodecProfileConditions: PlaybackProfileCondition[] = [];

	if (settings.allowedAudioChannels > 0) {
		globalAudioCodecProfileConditions.push({
			Condition: 'LessThanEqual',
			Property: 'AudioChannels',
			Value: physicalAudioChannels.toString(),
			IsRequired: false
		});
		globalVideoAudioCodecProfileConditions.push({
			Condition: 'LessThanEqual',
			Property: 'AudioChannels',
			Value: physicalAudioChannels.toString(),
			IsRequired: false
		});
	}

	if (!supportsSecondaryAudio) {
		globalVideoAudioCodecProfileConditions.push({
			Condition: 'Equals',
			Property: 'IsSecondaryAudio',
			Value: 'false',
			IsRequired: false
		});
	}

	if (globalAudioCodecProfileConditions.length) {
		codecProfiles.push({ Type: 'Audio', Conditions: globalAudioCodecProfileConditions });
	}

	if (globalVideoAudioCodecProfileConditions.length) {
		codecProfiles.push({
			Type: 'VideoAudio',
			Conditions: globalVideoAudioCodecProfileConditions
		});
	}

	if (p.web0s) {
		const flacConditions: PlaybackProfileCondition[] = [
			{
				Condition: 'LessThanEqual',
				Property: 'AudioChannels',
				Value: '2',
				IsRequired: false
			}
		];

		codecProfiles.push({ Type: 'VideoAudio', Codec: 'flac', Conditions: flacConditions });

		const flacTranscodingProfiles: PlaybackTranscodingProfile[] = [];
		for (const transcodingProfile of transcoding) {
			if (transcodingProfile.Type !== 'Video') continue;
			const audioCodecs = (transcodingProfile.AudioCodec ?? '').split(',');
			if (!audioCodecs.includes('flac')) continue;

			flacTranscodingProfiles.push({
				...transcodingProfile,
				AudioCodec: 'flac',
				ApplyConditions: [...(transcodingProfile.ApplyConditions ?? []), ...flacConditions]
			});
			transcodingProfile.AudioCodec = audioCodecs.filter((codec) => codec !== 'flac').join(',');
		}

		transcoding.push(...flacTranscodingProfiles);
	}

	if (safariSupportsOpus) {
		const opusConditions: PlaybackProfileCondition[] = [
			{
				Condition: 'LessThanEqual',
				Property: 'AudioChannels',
				Value: '2',
				IsRequired: false
			}
		];

		codecProfiles.push({ Type: 'VideoAudio', Codec: 'opus', Conditions: opusConditions });

		const opusTranscodingProfiles: PlaybackTranscodingProfile[] = [];
		for (const transcodingProfile of transcoding) {
			if (transcodingProfile.Type !== 'Video') continue;
			const audioCodecs = (transcodingProfile.AudioCodec ?? '').split(',');
			if (!audioCodecs.includes('opus')) continue;

			opusTranscodingProfiles.push({
				...transcodingProfile,
				AudioCodec: 'opus',
				ApplyConditions: [...(transcodingProfile.ApplyConditions ?? []), ...opusConditions]
			});
			transcodingProfile.AudioCodec = audioCodecs.filter((codec) => codec !== 'opus').join(',');
		}

		transcoding.push(...opusTranscodingProfiles);
	}

	let maxH264Level = H264_BASE_LEVEL;
	let h264Profiles = H264_PROFILES;

	if (p.tizen || p.web0s || probe(caps, 'video/mp4; codecs="avc1.640833"') !== '') {
		maxH264Level = H264_LEVEL_51;
	}

	if (
		((p.tizenVersion ?? 0) >= 5 && typeof window !== 'undefined' && 'NativeShell' in window) ||
		probe(caps, 'video/mp4; codecs="avc1.640834"') !== ''
	) {
		maxH264Level = H264_LEVEL_52;
	}

	if (
		probe(caps, 'video/mp4; codecs="avc1.6e0033"') !== '' &&
		!p.safari &&
		!p.iOS &&
		!p.web0s &&
		!p.edge &&
		!p.mobile &&
		!p.tizen
	) {
		h264Profiles += '|high 10';
	}

	let maxHevcLevel = HEVC_BASE_LEVEL;
	let hevcProfiles = HEVC_PROFILES;

	if (
		probe(caps, 'video/mp4; codecs="hvc1.1.4.L123"') !== '' ||
		probe(caps, 'video/mp4; codecs="hev1.1.4.L123"') !== ''
	) {
		maxHevcLevel = HEVC_LEVEL_123;
	}

	if (
		probe(caps, 'video/mp4; codecs="hvc1.2.4.L123"') !== '' ||
		probe(caps, 'video/mp4; codecs="hev1.2.4.L123"') !== ''
	) {
		maxHevcLevel = HEVC_LEVEL_123;
		hevcProfiles = 'main|main 10';
	}

	if (
		probe(caps, 'video/mp4; codecs="hvc1.2.4.L153"') !== '' ||
		probe(caps, 'video/mp4; codecs="hev1.2.4.L153"') !== ''
	) {
		maxHevcLevel = HEVC_LEVEL_153;
		hevcProfiles = 'main|main 10';
	}

	if (
		probe(caps, 'video/mp4; codecs="hvc1.2.4.L183"') !== '' ||
		probe(caps, 'video/mp4; codecs="hev1.2.4.L183"') !== ''
	) {
		maxHevcLevel = HEVC_LEVEL_183;
		hevcProfiles = 'main|main 10';
	}

	if (
		probe(caps, 'video/mp4; codecs="hvc1.2.4.L186"') !== '' ||
		probe(caps, 'video/mp4; codecs="hev1.2.4.L186"') !== ''
	) {
		maxHevcLevel = HEVC_LEVEL_186;
		hevcProfiles = 'main|main 10';
	}

	let maxAv1Level = AV1_BASE_LEVEL;
	if (
		probe(caps, 'video/mp4; codecs="av01.0.16M.08"') !== '' &&
		probe(caps, 'video/mp4; codecs="av01.0.16M.10"') !== ''
	) {
		maxAv1Level = AV1_LEVEL_16;
	}
	if (
		probe(caps, 'video/mp4; codecs="av01.0.17M.08"') !== '' &&
		probe(caps, 'video/mp4; codecs="av01.0.17M.10"') !== ''
	) {
		maxAv1Level = AV1_LEVEL_17;
	}
	if (
		probe(caps, 'video/mp4; codecs="av01.0.18M.08"') !== '' &&
		probe(caps, 'video/mp4; codecs="av01.0.18M.10"') !== ''
	) {
		maxAv1Level = AV1_LEVEL_18;
	}
	if (
		probe(caps, 'video/mp4; codecs="av01.0.19M.08"') !== '' &&
		probe(caps, 'video/mp4; codecs="av01.0.19M.10"') !== ''
	) {
		maxAv1Level = AV1_LEVEL_19;
	}

	const h264VideoRangeTypes = 'SDR';
	let hevcVideoRangeTypes = 'SDR';
	let vp9VideoRangeTypes = 'SDR';
	let av1VideoRangeTypes = 'SDR';

	const webOsWithoutDolbyVision = p.web0s === true && !supportsDolbyVision(caps, options);
	if ((p.tizenVersion ?? 0) >= 3 || webOsWithoutDolbyVision) {
		hevcVideoRangeTypes += '|DOVIWithSDR';
	}

	if (supportsHdr10(caps, options)) {
		hevcVideoRangeTypes += '|HDR10|HDR10Plus';
		vp9VideoRangeTypes += '|HDR10|HDR10Plus';
		av1VideoRangeTypes += '|HDR10|HDR10Plus';

		if ((p.tizenVersion ?? 0) >= 3 || p.vidaa || webOsWithoutDolbyVision) {
			hevcVideoRangeTypes +=
				'|DOVIWithHDR10|DOVIWithHDR10Plus|DOVIWithEL|DOVIWithELHDR10Plus|DOVIInvalid';
			av1VideoRangeTypes +=
				'|DOVIWithHDR10|DOVIWithHDR10Plus|DOVIWithEL|DOVIWithELHDR10Plus|DOVIInvalid';
		}
	}

	if (supportsHlg(caps, options)) {
		hevcVideoRangeTypes += '|HLG';
		vp9VideoRangeTypes += '|HLG';
		av1VideoRangeTypes += '|HLG';
		if ((p.tizenVersion ?? 0) >= 3 || webOsWithoutDolbyVision) {
			hevcVideoRangeTypes += '|DOVIWithHLG';
		}
	}

	if (supportsDolbyVision(caps, options)) {
		const profiles = supportedDolbyVisionProfilesHevc(caps);
		if (profiles.includes(5)) hevcVideoRangeTypes += '|DOVI';
		if (profiles.includes(8)) {
			hevcVideoRangeTypes += '|DOVIWithHDR10|DOVIWithHLG|DOVIWithSDR|DOVIWithHDR10Plus';
		}
		if (p.web0s) {
			hevcVideoRangeTypes += '|DOVIWithEL|DOVIWithELHDR10Plus|DOVIInvalid';
		}
		if (supportsDolbyVisionProfileAv1(caps)) {
			av1VideoRangeTypes += '|DOVI|DOVIWithHDR10|DOVIWithHLG|DOVIWithSDR|DOVIWithHDR10Plus';
			if (p.web0s) {
				av1VideoRangeTypes += '|DOVIWithEL|DOVIWithELHDR10Plus|DOVIInvalid';
			}
		}
	}

	const h264Conditions: PlaybackProfileCondition[] = [
		{ Condition: 'EqualsAny', Property: 'VideoProfile', Value: h264Profiles, IsRequired: false },
		{
			Condition: 'EqualsAny',
			Property: 'VideoRangeType',
			Value: h264VideoRangeTypes,
			IsRequired: false
		},
		{
			Condition: 'LessThanEqual',
			Property: 'VideoLevel',
			Value: maxH264Level.toString(),
			IsRequired: false
		}
	];

	const hevcConditions: PlaybackProfileCondition[] = [
		{ Condition: 'EqualsAny', Property: 'VideoProfile', Value: hevcProfiles, IsRequired: false },
		{
			Condition: 'EqualsAny',
			Property: 'VideoRangeType',
			Value: hevcVideoRangeTypes,
			IsRequired: false
		},
		{
			Condition: 'LessThanEqual',
			Property: 'VideoLevel',
			Value: maxHevcLevel.toString(),
			IsRequired: false
		}
	];

	const vp9Conditions: PlaybackProfileCondition[] = [
		{
			Condition: 'EqualsAny',
			Property: 'VideoRangeType',
			Value: vp9VideoRangeTypes,
			IsRequired: false
		}
	];

	const av1Conditions: PlaybackProfileCondition[] = [
		{ Condition: 'EqualsAny', Property: 'VideoProfile', Value: AV1_PROFILES, IsRequired: false },
		{
			Condition: 'EqualsAny',
			Property: 'VideoRangeType',
			Value: av1VideoRangeTypes,
			IsRequired: false
		},
		{
			Condition: 'LessThanEqual',
			Property: 'VideoLevel',
			Value: maxAv1Level.toString(),
			IsRequired: false
		}
	];

	if (!supportsAnamorphicVideo(caps)) {
		for (const conditions of [h264Conditions, hevcConditions, av1Conditions]) {
			conditions.push({
				Condition: 'NotEquals',
				Property: 'IsAnamorphic',
				Value: 'true',
				IsRequired: false
			});
		}
	}

	if (!p.edgeUwp && !p.tizen && !p.web0s) {
		h264Conditions.push({
			Condition: 'NotEquals',
			Property: 'IsInterlaced',
			Value: 'true',
			IsRequired: false
		});
		hevcConditions.push({
			Condition: 'NotEquals',
			Property: 'IsInterlaced',
			Value: 'true',
			IsRequired: false
		});
	}

	if (maxVideoWidth) {
		const width = maxVideoWidth.toString();
		for (const conditions of [h264Conditions, hevcConditions, av1Conditions]) {
			conditions.push({
				Condition: 'LessThanEqual',
				Property: 'Width',
				Value: width,
				IsRequired: false
			});
		}
	}

	const globalMaxVideoBitrate = (
		options.globalMaxVideoBitrate ||
		getGlobalMaxVideoBitrate(caps) ||
		''
	).toString();

	if (globalMaxVideoBitrate) {
		h264Conditions.push({
			Condition: 'LessThanEqual',
			Property: 'VideoBitrate',
			Value: globalMaxVideoBitrate,
			IsRequired: true
		});
		hevcConditions.push({
			Condition: 'LessThanEqual',
			Property: 'VideoBitrate',
			Value: globalMaxVideoBitrate,
			IsRequired: true
		});
		av1Conditions.push({
			Condition: 'LessThanEqual',
			Property: 'VideoBitrate',
			Value: globalMaxVideoBitrate,
			IsRequired: true
		});
	}

	if (p.safari) {
		hevcConditions.push({
			Condition: 'EqualsAny',
			Property: 'VideoCodecTag',
			Value: 'hvc1|dvh1',
			IsRequired: true
		});
		hevcConditions.push({
			Condition: 'LessThanEqual',
			Property: 'VideoFramerate',
			Value: MAX_VIDEO_FRAMERATE.toString(),
			IsRequired: true
		});
	}

	if (p.iOS && (p.iOSVersion ?? 0) < 13) {
		for (const container of ['ts', 'mp4']) {
			codecProfiles.push({
				Type: 'Video',
				Codec: 'h264',
				Container: container,
				Conditions: [
					...h264Conditions.filter((condition) => condition.Property !== 'VideoLevel'),
					{
						Condition: 'LessThanEqual',
						Property: 'VideoLevel',
						Value: H264_BASE_LEVEL.toString(),
						IsRequired: false
					}
				]
			});
		}
	}

	if (p.safari && settings.enableHi10p) {
		codecProfiles.push({
			Type: 'Video',
			Container: 'hls',
			SubContainer: 'mp4',
			Codec: 'h264',
			Conditions: [
				{
					Condition: 'EqualsAny',
					Property: 'VideoProfile',
					Value: `${h264Profiles}|high 10`,
					IsRequired: false
				}
			]
		});
	}

	codecProfiles.push({ Type: 'Video', Codec: 'h264', Conditions: h264Conditions });

	if (p.web0s && supportsDolbyVision(caps, options)) {
		const allowedContainers = (p.web0sVersion ?? 0) >= 25 ? ['mp4', 'ts', 'mkv'] : ['mp4', 'ts'];
		codecProfiles.push({
			Type: 'Video',
			Container: `-${allowedContainers.join(',')}`,
			Codec: 'hevc',
			Conditions: [
				{
					Condition: 'EqualsAny',
					Property: 'VideoRangeType',
					Value: hevcVideoRangeTypes
						.split('|')
						.filter((value) => !value.startsWith('DOVI'))
						.join('|'),
					IsRequired: false
				}
			]
		});
	}

	codecProfiles.push({ Type: 'Video', Codec: 'hevc', Conditions: hevcConditions });
	codecProfiles.push({ Type: 'Video', Codec: 'vp9', Conditions: vp9Conditions });
	codecProfiles.push({ Type: 'Video', Codec: 'av1', Conditions: av1Conditions });

	const globalVideoConditions: PlaybackProfileCondition[] = [];
	if (globalMaxVideoBitrate) {
		globalVideoConditions.push({
			Condition: 'LessThanEqual',
			Property: 'VideoBitrate',
			Value: globalMaxVideoBitrate
		});
	}
	if (maxVideoWidth) {
		globalVideoConditions.push({
			Condition: 'LessThanEqual',
			Property: 'Width',
			Value: maxVideoWidth.toString(),
			IsRequired: false
		});
	}
	if (globalVideoConditions.length) {
		codecProfiles.push({ Type: 'Video', Conditions: globalVideoConditions });
	}

	const subtitleProfiles: PlaybackSubtitleProfile[] = [];
	profile.SubtitleProfiles = subtitleProfiles;
	const burnIn = settings.subtitleBurnIn;

	if (burnIn !== 'all') {
		if (caps.supportsTextTracks) {
			subtitleProfiles.push({ Format: 'vtt', Method: 'External' });
		}
		if (options.enableSsaRender !== false && !options.isRetry && burnIn !== 'allcomplexformats') {
			subtitleProfiles.push({ Format: 'ass', Method: 'External' });
			subtitleProfiles.push({ Format: 'ssa', Method: 'External' });
		}
		if (
			caps.supportsCanvas2D &&
			options.enablePgsRender !== false &&
			!options.isRetry &&
			settings.renderPgsSubtitles &&
			burnIn !== 'allcomplexformats' &&
			burnIn !== 'onlyimageformats'
		) {
			// PGS est rendu par libbitsub (SubtitleOverlay) ; VobSub n'est pas
			// encore implémenté côté client, donc on ne l'annonce pas en External
			// et le serveur continue de l'incruster.
			subtitleProfiles.push({ Format: 'pgssub', Method: 'External' });
		}
	}

	profile.ResponseProfiles = [{ Type: 'Video', Container: 'm4v', MimeType: 'video/mp4' }];

	return profile;
}

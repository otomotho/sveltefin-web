/**
 * Capacités déclarées pour la parité DeviceProfile.
 *
 * Ce jeu décrit un Chromium 120 sur macOS avec 2 haut-parleurs, tel que mesuré
 * par `jellyfin-web@6d967b1` (`src/scripts/browserDeviceProfile.js`). Chaque
 * valeur est une réponse `canPlayType()` ou une capacité d'API — aucune liste
 * de codecs n'est codée en dur dans le builder.
 *
 * Le profil attendu (`reference-device-profile.json`) a été produit en
 * exécutant le builder de la référence avec exactement cette déclaration
 * (voir la PR #31) : il n'est pas recopié à la main.
 */
import type {
	DeclaredCapabilities,
	PlatformCapabilities
} from '../../../src/lib/playback/index.js';

/** Réponses de `HTMLMediaElement.canPlayType` déclarées par l'appareil. */
export const REFERENCE_PROBES: Readonly<Record<string, string>> = {
	'video/mp4; codecs="avc1.42E01E, mp4a.40.2"': 'probably',
	'video/mp4; codecs="hvc1.1.L120"': 'probably',
	'video/mp4; codecs="hev1.1.L120"': '',
	'video/mp4; codecs="hvc1.1.0.L120"': 'probably',
	'video/mp4; codecs="hev1.1.0.L120"': '',
	'video/mp4; codecs="hvc1.1.4.L123"': 'probably',
	'video/mp4; codecs="hev1.1.4.L123"': '',
	'video/mp4; codecs="hvc1.2.4.L123"': 'probably',
	'video/mp4; codecs="hev1.2.4.L123"': '',
	'video/mp4; codecs="hvc1.2.4.L153"': 'probably',
	'video/mp4; codecs="hev1.2.4.L153"': '',
	'video/mp4; codecs="hvc1.2.4.L183"': '',
	'video/mp4; codecs="hev1.2.4.L183"': '',
	'video/mp4; codecs="hvc1.2.4.L186"': '',
	'video/mp4; codecs="hev1.2.4.L186"': '',
	'video/mp4; codecs="avc1.640833"': 'probably',
	'video/mp4; codecs="avc1.640834"': 'probably',
	'video/mp4; codecs="avc1.6e0033"': '',
	'video/mp4; codecs="avc1.640029, mp4a.40.2"': 'probably',
	'video/mp4; codecs="avc1.640029, mp4a.40.5"': '',
	'video/mp4; codecs="avc1.640029, mp4a.69"': '',
	'video/mp4; codecs="avc1.640029, mp4a.6B"': '',
	'video/mp4; codecs="avc1.640029, mp3"': '',
	'audio/mp4; codecs="ac-3"': 'probably',
	'audio/mp4; codecs="ec-3"': 'probably',
	'application/x-mpegurl; codecs="avc1.42E01E, ac-3"': '',
	'application/vnd.apple.mpegURL; codecs="avc1.42E01E, ac-3"': '',
	'application/x-mpegurl; codecs="avc1.64001E, mp4a.40.34"': '',
	'application/vnd.apple.mpegURL; codecs="avc1.64001E, mp4a.40.34"': '',
	'audio/ogg; codecs="opus"': 'probably',
	'audio/flac': 'probably',
	'audio/mp3': 'probably',
	'audio/aac': 'probably',
	'audio/webm': '',
	'audio/wav': '',
	'audio/ogg': '',
	'audio/oga': '',
	'audio/alac': '',
	'audio/wma': '',
	'audio/asf': '',
	'video/webm; codecs="vp8"': 'probably',
	'video/webm; codecs="vp9"': 'probably',
	'video/x-matroska': 'probably',
	'video/mkv': 'probably',
	'video/mp4; codecs="vc-1"': '',
	'video/mp4; codecs="dvh1.05.06"': '',
	'video/mp4; codecs="dvh1.08.06"': '',
	'video/mp4; codecs="dav1.10.06"': '',
	'video/mp4; codecs="av01.0.15M.08"': '',
	'video/mp4; codecs="av01.0.15M.10"': '',
	'application/x-mpegURL': '',
	'application/vnd.apple.mpegURL': ''
};

/** Plateforme déclarée : Chrome 120 sur macOS, bureau. */
export const REFERENCE_PLATFORM: PlatformCapabilities = {
	chrome: true,
	versionMajor: 120,
	osx: true
};

export function createReferenceCapabilities(
	overrides: Partial<DeclaredCapabilities> = {},
	canPlayType: (type: string) => string = (type) => REFERENCE_PROBES[type] ?? ''
): DeclaredCapabilities {
	return {
		canPlayType,
		supportsTextTracks: true,
		supportsCanvas2D: true,
		canPlayHls: true,
		canPlayNativeHls: false,
		canPlayNativeHlsInFmp4: false,
		supportsSecondaryAudio: false,
		audioChannelCount: 2,
		platform: REFERENCE_PLATFORM,
		...overrides
	};
}

/** Options passées au builder pour reproduire le profil de référence. */
export const REFERENCE_PROFILE_OPTIONS = {
	supportsHdr10: true,
	supportsHlg: true,
	supportsDolbyVision: false
} as const;

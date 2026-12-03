/**
 * Capacités de lecture **déclarées** par l'appareil.
 *
 * Le builder de `DeviceProfile` ne devine rien : il reçoit les réponses de
 * `HTMLMediaElement.canPlayType()` et les capacités d'API réellement exposées
 * (`MediaSource`, `textTracks`, `AudioContext`, Canvas2D). Ces mêmes valeurs
 * sont injectables en test, ce qui permet de comparer le profil produit à
 * celui de `jellyfin-web@6d967b1` sans navigateur.
 *
 * Les drapeaux `platform` ne remplacent pas une sonde : ils couvrent les
 * comportements que le navigateur n'expose pas (`canPlayType` ment sur le HDR,
 * le rendu des couleurs, etc.), exactement comme `src/scripts/browser.js` dans
 * la référence. Aucun codec n'est listé ici.
 */

/** Identité de la plateforme, pour les cas que `canPlayType` ne dit pas. */
export interface PlatformCapabilities {
	readonly chrome?: boolean;
	readonly chromeVersion?: number;
	readonly edge?: boolean;
	readonly edgeChromium?: boolean;
	readonly edgeChromiumVersion?: number;
	readonly edgeUwp?: boolean;
	readonly safari?: boolean;
	readonly firefox?: boolean;
	readonly firefoxVersion?: number;
	readonly iOS?: boolean;
	readonly iOSVersion?: number;
	readonly osx?: boolean;
	readonly android?: boolean;
	readonly mobile?: boolean;
	readonly windows?: boolean;
	readonly opera?: boolean;
	readonly ps4?: boolean;
	readonly xboxOne?: boolean;
	readonly tizen?: boolean;
	readonly tizenVersion?: number;
	/** Panneau Tizen FHD (limite 20 Mbit/s), fourni par `webapis` sur les TV. */
	readonly tizenFhd?: boolean;
	readonly web0s?: boolean;
	readonly web0sVersion?: number;
	readonly vidaa?: boolean;
	readonly tv?: boolean;
	/** Version majeure du moteur, quel que soit le navigateur (`browser.versionMajor`). */
	readonly versionMajor?: number;
}

/** Tout ce que le builder a le droit de lire sur l'appareil. */
export interface DeclaredCapabilities {
	/** Résultat brut de `canPlayType`, jamais normalisé par l'appelant. */
	readonly canPlayType: (type: string) => string;
	readonly supportsTextTracks: boolean;
	readonly supportsCanvas2D: boolean;
	/** `canPlayNativeHls() || MediaSource != null`. */
	readonly canPlayHls: boolean;
	readonly canPlayNativeHls: boolean;
	readonly canPlayNativeHlsInFmp4: boolean;
	/** `HTMLMediaElement.audioTracks` utilisable (pistes secondaires). */
	readonly supportsSecondaryAudio: boolean;
	/** `AudioContext.destination.maxChannelCount`, `-1` si inconnu. */
	readonly audioChannelCount: number;
	readonly platform: PlatformCapabilities;
}

export interface DetectCapabilitiesOptions {
	/** Surcharge de la plateforme détectée (tests, shells natifs). */
	readonly platform?: PlatformCapabilities;
}

function browserUserAgent(): string {
	return typeof navigator === 'undefined' ? '' : navigator.userAgent;
}

/**
 * Détection minimale de la plateforme à partir du User-Agent. Elle sert
 * uniquement aux comportements non sondables ; les codecs restent décidés par
 * `canPlayType`.
 */
export function detectPlatform(userAgent: string = browserUserAgent()): PlatformCapabilities {
	const ua = userAgent.toLowerCase();
	const iOSMatch = /(?:iphone|ipad|ipod).*?os (\d+)[._](\d+)/.exec(ua);
	const iOSVersion = iOSMatch
		? Number.parseInt(iOSMatch[1], 10) + Number.parseInt(iOSMatch[2], 10) / 10
		: undefined;

	const tizenMatch = /tizen (\d+)\.(\d+)/.exec(ua);
	const tizenVersion = tizenMatch
		? Number.parseInt(tizenMatch[1], 10) + Number.parseInt(tizenMatch[2], 10) / 10
		: undefined;

	const chrome = /\bchrome\/(\d+)/.exec(ua);
	const edgeChromium = /\b(?:edg|edga|edgios)\/(\d+)/.exec(ua);
	const firefox = /\bfirefox\/(\d+)/.exec(ua);
	const web0s = ua.includes('web0s') || ua.includes('netcast');
	const mobile = /mobi|ipad|iphone|ipod|kindle|silk/.test(ua);

	const chromeVersion = chrome ? Number.parseInt(chrome[1], 10) : undefined;
	const edgeChromiumVersion = edgeChromium ? Number.parseInt(edgeChromium[1], 10) : undefined;
	const firefoxVersion = firefox ? Number.parseInt(firefox[1], 10) : undefined;

	return {
		chrome: Boolean(chrome) && !edgeChromium,
		chromeVersion,
		edge: /\bedge\//.test(ua),
		edgeChromium: Boolean(edgeChromium),
		edgeChromiumVersion,
		edgeUwp: Boolean(edgeChromium) && (ua.includes('msapphost') || ua.includes('webview')),
		safari:
			!chrome &&
			!edgeChromium &&
			!firefox &&
			!ua.includes('crios') &&
			!ua.includes('fxios') &&
			ua.includes('webkit'),
		firefox: Boolean(firefox),
		firefoxVersion,
		iOS: Boolean(iOSMatch),
		iOSVersion,
		osx: ua.includes('mac os x'),
		android: ua.includes('android'),
		mobile,
		windows: ua.includes('windows'),
		opera: ua.includes('opr/'),
		ps4: ua.includes('playstation 4'),
		xboxOne: ua.includes('xbox'),
		tizen: tizenVersion !== undefined || ua.includes('tizen'),
		tizenVersion,
		web0s,
		web0sVersion: web0s ? detectWebOsVersion(chrome) : undefined,
		vidaa: ua.includes('vidaa'),
		tv: ua.includes('tv') || ua.includes('viera') || web0s,
		versionMajor: chromeVersion ?? edgeChromiumVersion ?? firefoxVersion
	};
}

/**
 * Version webOS déduite du moteur, comme la référence (le UA ne la porte pas
 * de façon fiable). `undefined` sur NetCast.
 */
function detectWebOsVersion(chrome: RegExpExecArray | null): number | undefined {
	if (!chrome) return undefined;
	const version = Number.parseInt(chrome[1], 10);

	if (version >= 120) return 25;
	if (version >= 108) return 24;
	if (version >= 94) return 23;
	if (version >= 87) return 22;
	if (version >= 79) return 6;
	if (version >= 68) return 5;
	if (version >= 53) return 4;
	if (version >= 38) return 3;
	if (version >= 34) return 2;
	if (version >= 26) return 1;
	return undefined;
}

function readAudioChannelCount(): number {
	if (typeof window === 'undefined') return -1;
	const AudioContext =
		window.AudioContext ??
		(window as Window & { webkitAudioContext?: typeof window.AudioContext }).webkitAudioContext;

	if (!AudioContext) return -1;

	try {
		const context = new AudioContext();
		return context.destination?.maxChannelCount ?? -1;
	} catch {
		return -1;
	}
}

/**
 * Lit les capacités réelles de l'environnement courant. Le résultat est ensuite
 * passé à `buildDeviceProfile`, qui reste pur et testable.
 */
export function detectCapabilities(options: DetectCapabilitiesOptions = {}): DeclaredCapabilities {
	const platform = options.platform ?? detectPlatform();
	const video = typeof document === 'undefined' ? null : document.createElement('video');
	const canPlayType = (type: string): string => video?.canPlayType?.(type) ?? '';

	const nativeHls =
		!!canPlayType('application/x-mpegURL').replace(/no/, '') ||
		!!canPlayType('application/vnd.apple.mpegURL').replace(/no/, '');
	const mediaSource = typeof MediaSource !== 'undefined';
	const supportsCanvas2D =
		typeof document !== 'undefined' && document.createElement('canvas').getContext('2d') != null;

	const supportsSecondaryAudio = Boolean(
		video &&
		'audioTracks' in video &&
		!platform.firefox &&
		((platform.tizenVersion !== undefined &&
			platform.tizenVersion >= 5.5 &&
			platform.tizenVersion < 8) ||
			platform.tizenVersion === undefined) &&
		((platform.web0sVersion !== undefined && platform.web0sVersion >= 4) ||
			platform.web0sVersion === undefined)
	);

	return {
		canPlayType,
		supportsTextTracks: platform.tizen === true || (video != null && video.textTracks != null),
		supportsCanvas2D,
		canPlayHls: nativeHls || mediaSource,
		canPlayNativeHls: nativeHls,
		canPlayNativeHlsInFmp4:
			(platform.iOS === true && (platform.iOSVersion ?? 0) >= 11) || platform.osx === true,
		supportsSecondaryAudio,
		audioChannelCount: readAudioChannelCount(),
		platform
	};
}

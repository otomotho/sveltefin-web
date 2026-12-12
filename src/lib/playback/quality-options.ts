/**
 * Options du menu Qualité du lecteur, portage de `jellyfin-web@0a580ce`
 * (`src/components/qualityOptions.js`, `getVideoQualityOptions`).
 *
 * La liste est filtrée par le débit de la source : on n'affiche pas 120 Mbit/s
 * pour un film à 8 Mbit/s, mais on garde **une** option au-dessus du débit
 * source pour pouvoir le lire sans bridage quand Auto est limité. Le choix
 * `bitrate: 0` est « Auto » (détection de bande passante).
 */

export interface VideoQualityOption {
	/** Libellé de la référence (`1080p` n'apparaît pas : la référence n'affiche que le débit). */
	readonly name: string;
	/** Débit maximal en bits/s ; `0` = Auto. */
	readonly bitrate: number;
	/** Hauteur indicative de la référence ; inutilisée par le menu. */
	readonly maxHeight?: number;
	/** Option courante (Auto quand la détection automatique est active). */
	selected?: boolean;
}

/** `bitrateConfigurations` de la référence, dans l'ordre. */
export const VIDEO_BITRATE_CONFIGURATIONS: readonly {
	readonly name: string;
	readonly maxHeight: number;
	readonly bitrate: number;
}[] = [
	{ name: '120 Mbps', maxHeight: 2160, bitrate: 120_000_000 },
	{ name: '80 Mbps', maxHeight: 2160, bitrate: 80_000_000 },
	{ name: '60 Mbps', maxHeight: 2160, bitrate: 60_000_000 },
	{ name: '40 Mbps', maxHeight: 2160, bitrate: 40_000_000 },
	{ name: '20 Mbps', maxHeight: 2160, bitrate: 20_000_000 },
	{ name: '15 Mbps', maxHeight: 1440, bitrate: 15_000_000 },
	{ name: '10 Mbps', maxHeight: 1440, bitrate: 10_000_000 },
	{ name: '8 Mbps', maxHeight: 1080, bitrate: 8_000_000 },
	{ name: '6 Mbps', maxHeight: 1080, bitrate: 6_000_000 },
	{ name: '4 Mbps', maxHeight: 720, bitrate: 4_000_000 },
	{ name: '3 Mbps', maxHeight: 720, bitrate: 3_000_000 },
	{ name: '1.5 Mbps', maxHeight: 720, bitrate: 1_500_000 },
	{ name: '720 kbps', maxHeight: 480, bitrate: 720_000 },
	{ name: '420 kbps', maxHeight: 360, bitrate: 420_000 }
];

/** Codecs pour lesquels la référence augmente le débit de référence. */
const EFFICIENT_CODECS = ['hevc', 'av1', 'vp9'];

export interface VideoQualityOptionsInput {
	/** Plafond actuellement négocié (`effectiveBitrate`). */
	readonly currentMaxBitrate: number;
	/** Détection automatique active (`enableautobitrate…`). */
	readonly isAutomaticBitrateEnabled: boolean;
	/** Débit de la piste vidéo de la source jouée ; `null`/0 = inconnu. */
	readonly videoBitRate?: number | null;
	readonly videoCodec?: string | null;
	/** `true` par défaut : la référence ajoute toujours « Auto » dans le lecteur. */
	readonly enableAuto?: boolean;
}

/** Construit la liste du menu Qualité, dans l'ordre de la référence. */
export function getVideoQualityOptions(
	input: VideoQualityOptionsInput
): VideoQualityOption[] {
	const maxStreamingBitrate = input.currentMaxBitrate;
	const videoBitRate = input.videoBitRate ?? -1;
	let referenceBitRate = videoBitRate;

	const options: VideoQualityOption[] = [];
	const autoOption: VideoQualityOption = {
		name: 'Auto',
		bitrate: 0,
		selected: input.isAutomaticBitrateEnabled
	};

	if (input.enableAuto !== false) options.push(autoOption);

	if (videoBitRate > 0 && videoBitRate < VIDEO_BITRATE_CONFIGURATIONS[0].bitrate) {
		// La référence majore le débit de référence pour les codecs efficaces:
		// un HEVC à 8 Mbit/s est qualitativement comparable à ~12 Mbit/s H.264.
		if (
			input.videoCodec &&
			EFFICIENT_CODECS.includes(input.videoCodec) &&
			referenceBitRate <= 20_000_000
		) {
			referenceBitRate *= 1.5;
		}

		// Une option au-dessus du débit source, pour lire sans bridage.
		const sourceOption = VIDEO_BITRATE_CONFIGURATIONS.filter(
			(configuration) => configuration.bitrate > referenceBitRate
		).pop();
		if (sourceOption) options.push({ ...sourceOption });
	}

	for (const configuration of VIDEO_BITRATE_CONFIGURATIONS) {
		if (videoBitRate <= 0 || configuration.bitrate <= referenceBitRate) {
			options.push({ ...configuration });
		}
	}

	if (maxStreamingBitrate) {
		let selectedIndex = options.length - 1;
		for (let index = 0; index < options.length; index += 1) {
			const option = options[index];
			if (option.bitrate > 0 && option.bitrate <= maxStreamingBitrate) {
				selectedIndex = index;
				break;
			}
		}

		// En automatique, l'option « Auto » reste la sélection visible.
		if (!input.isAutomaticBitrateEnabled) {
			options[selectedIndex].selected = true;
		}
	}

	return options;
}

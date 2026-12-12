/**
 * Détection de bande passante, portée de `src/utils/bitrateTest.ts`
 * (`jellyfin-web@6d967b1`).
 *
 * La référence télécharge `/Playback/BitrateTest?size=…` en trois paliers et
 * s'arrête dès que le débit mesuré passe sous le seuil du palier. Le résultat
 * est réduit de 30 % (surcoût réseau), plafonné par `navigator.connection.
 * downlinkMax` quand il existe, et mis en cache une heure. En réseau local le
 * minimum est 140 Mbit/s.
 *
 * `fetchBytes` est injecté : le client API fournit `getBitrateTestBytes`, les
 * tests fournissent une mesure déterministe.
 */

/** Plafond `Int32` de la référence. */
export const MAX_BITRATE = 2_147_483_647;
/** Débit minimal considéré en réseau local. */
export const LAN_BITRATE = 140_000_000;
/** Durée de validité du cache. */
export const BITRATE_CACHE_DURATION_MS = 3_600_000;
/** Abattement réseau appliqué au débit mesuré. */
export const BITRATE_OVERHEAD = 0.7;

interface BitrateTest {
	readonly bytes: number;
	readonly threshold: number;
}

/** Paliers de la référence, dans l'ordre. */
export const BITRATE_TESTS: readonly BitrateTest[] = [
	{ bytes: 500_000, threshold: 500_000 },
	{ bytes: 1_000_000, threshold: 20_000_000 },
	{ bytes: 3_000_000, threshold: 50_000_000 }
];

export interface DetectBitrateOptions {
	readonly fetchBytes: (size: number) => Promise<ArrayBuffer>;
	readonly now?: () => number;
	readonly isInNetwork: boolean;
	/** `navigator.connection.downlinkMax`, en Mbit/s. */
	readonly downlinkMaxMbps?: number;
	readonly force?: boolean;
}

let lastDetectedBitrate: number | undefined;
let lastDetectedBitrateTime = 0;
let pendingDetection: Promise<number> | null = null;

/** Vide le cache et la mesure en cours (tests, changement de serveur). */
export function resetBitrateCache(): void {
	lastDetectedBitrate = undefined;
	lastDetectedBitrateTime = 0;
	pendingDetection = null;
}

function maxBandwidthFromDownlink(downlinkMaxMbps: number | undefined): number | null {
	if (!downlinkMaxMbps || !Number.isFinite(downlinkMaxMbps) || downlinkMaxMbps <= 0) {
		return null;
	}

	// Mbit/s → octets/s, puis abattement réseau comme la référence.
	return (downlinkMaxMbps / 8) * 1_000_000 * BITRATE_OVERHEAD;
}

function normalize(
	bitrate: number,
	now: () => number,
	downlinkMaxMbps: number | undefined
): number {
	if (!bitrate && lastDetectedBitrate) return lastDetectedBitrate;

	let result = Math.min(Math.round(bitrate * BITRATE_OVERHEAD), MAX_BITRATE);
	const maxRate = maxBandwidthFromDownlink(downlinkMaxMbps);
	if (maxRate !== null) result = Math.min(result, maxRate);

	lastDetectedBitrate = result;
	lastDetectedBitrateTime = now();

	return result;
}

async function detectInternal(
	options: DetectBitrateOptions,
	index: number,
	current: number | undefined
): Promise<number> {
	const now = options.now ?? Date.now;

	if (index >= BITRATE_TESTS.length) {
		return normalize(current ?? 0, now, options.downlinkMaxMbps);
	}

	const test = BITRATE_TESTS[index];

	try {
		const startedAt = now();
		const buffer = await options.fetchBytes(test.bytes);
		const elapsedSeconds = (now() - startedAt) / 1000;
		const bitrate = elapsedSeconds > 0 ? Math.round((buffer.byteLength / elapsedSeconds) * 8) : 0;

		if (bitrate < test.threshold) {
			return normalize(bitrate, now, options.downlinkMaxMbps);
		}

		return detectInternal(options, index + 1, bitrate);
	} catch {
		return normalize(current ?? 0, now, options.downlinkMaxMbps);
	}
}

/**
 * Mesure le débit disponible. Une mesure simultanée partage la même promesse,
 * comme `pendingBitrateDetection` dans la référence.
 *
 * En réseau local, le résultat est de toute façon plancheré à `LAN_BITRATE` :
 * les trois requêtes `/Playback/BitrateTest` (4,5 Mo) qui précédaient
 * `PlaybackInfo` ne pouvaient donc pas changer la décision. On les supprime et
 * on rend directement le plancher — `force` continue de mesurer pour les
 * contrats d'API et les diagnostics explicites.
 */
export function detectBitrate(options: DetectBitrateOptions): Promise<number> {
	const now = options.now ?? Date.now;

	if (options.isInNetwork && !options.force) {
		return Promise.resolve(LAN_BITRATE);
	}

	if (
		!options.force &&
		lastDetectedBitrate !== undefined &&
		now() - lastDetectedBitrateTime <= BITRATE_CACHE_DURATION_MS
	) {
		return Promise.resolve(lastDetectedBitrate);
	}

	if (pendingDetection) return pendingDetection;

	pendingDetection = detectInternal(options, 0, undefined)
		.then((result) => {
			if (!options.isInNetwork) return result;

			const floored = Math.max(result || 0, LAN_BITRATE);
			lastDetectedBitrate = floored;
			lastDetectedBitrateTime = now();
			return floored;
		})
		.finally(() => {
			pendingDetection = null;
		});

	return pendingDetection;
}

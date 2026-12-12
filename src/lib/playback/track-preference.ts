/**
 * Piste audio / sous-titres choisie sur la fiche, avant lecture.
 *
 * La référence jellyfin-web propose deux `<select>` sur la page détails et
 * transmet les index choisis à `PlaybackInfo` (champs `AudioStreamIndex` et
 * `SubtitleStreamIndex`). Le lecteur de Sveltefin recharge l'item depuis le
 * serveur : le choix ne peut donc pas vivre sur le DTO. Il est mémorisé pour la
 * session, par item, puis relu par `VideoPage` à la négociation.
 *
 * Valeurs :
 * - `audio` : index d'une piste audio (`>= 0`) ;
 * - `subtitle` : index d'une piste, `-1` pour désactiver explicitement (même
 *   convention que `selectSubtitleIndex`) ;
 * - champ absent : aucun choix explicite, les préférences décident.
 *
 * `sessionStorage` peut être indisponible (mode privé, quota, tests) : la carte
 * mémoire du module reste la source de vérité de la session en cours et le
 * stockage n'est qu'un miroir. Aucune exception ne remonte.
 */

export interface TrackPreference {
	readonly audio?: number;
	readonly subtitle?: number;
}

type TrackStorage = Pick<Storage, 'getItem' | 'setItem'> & Partial<Pick<Storage, 'removeItem'>>;

const KEY_PREFIX = 'sveltefin:track-preference:';

/** Miroir de session : vivant tant que le module est chargé. */
const memory = new Map<string, TrackPreference>();

function defaultStorage(): TrackStorage | null {
	try {
		return typeof sessionStorage === 'undefined' ? null : sessionStorage;
	} catch {
		return null;
	}
}

function isValidIndex(value: unknown, minimum: number): value is number {
	return typeof value === 'number' && Number.isInteger(value) && value >= minimum;
}

function normalize(value: unknown): TrackPreference | null {
	if (typeof value !== 'object' || value === null) return null;

	const record = value as Record<string, unknown>;
	const preference: { audio?: number; subtitle?: number } = {};
	if (isValidIndex(record.audio, 0)) preference.audio = record.audio;
	if (isValidIndex(record.subtitle, -1)) preference.subtitle = record.subtitle;

	return Object.keys(preference).length > 0 ? preference : null;
}

function storageKey(itemId: string): string {
	return `${KEY_PREFIX}${itemId}`;
}

/** Choix mémorisé pour un item, ou `null` sans choix explicite. */
export function readTrackPreference(
	itemId: string | null | undefined,
	storage: Pick<Storage, 'getItem'> | null = defaultStorage()
): TrackPreference | null {
	if (!itemId) return null;

	const cached = memory.get(itemId);
	if (cached) return cached;

	let raw: string | null;
	try {
		raw = storage?.getItem(storageKey(itemId)) ?? null;
	} catch {
		return null;
	}
	if (!raw) return null;

	try {
		const parsed = normalize(JSON.parse(raw));
		if (parsed) memory.set(itemId, parsed);
		return parsed;
	} catch {
		return null;
	}
}

/**
 * Enregistre un changement partiel ; un champ absent du patch est conservé
 * (l'audio et le sous-titre se choisissent séparément).
 */
export function writeTrackPreference(
	itemId: string | null | undefined,
	patch: { audio?: number; subtitle?: number },
	storage: TrackStorage | null = defaultStorage()
): TrackPreference | null {
	if (!itemId) return null;

	const merged = normalize({
		...readTrackPreference(itemId, storage),
		...patch
	});

	if (!merged) {
		memory.delete(itemId);
		try {
			storage?.removeItem?.(storageKey(itemId));
		} catch {
			// Stockage indisponible : la mémoire de session suffit.
		}
		return null;
	}

	memory.set(itemId, merged);
	try {
		storage?.setItem(storageKey(itemId), JSON.stringify(merged));
	} catch {
		// Stockage indisponible : la mémoire de session suffit.
	}
	return merged;
}

/** Vide le miroir mémoire (tests uniquement, aucun effet sur le stockage). */
export function resetTrackPreferenceMemory(): void {
	memory.clear();
}

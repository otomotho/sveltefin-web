/**
 * Contrôle d'accès à la lecture (#42), aligné sur la politique serveur de la
 * référence.
 *
 * La référence a un plugin client (`src/plugins/playAccessValidation/plugin.js`)
 * qui refuse la lecture quand `UserDto.Policy.EnableMediaPlayback` est faux et
 * affiche `MessagePlayAccessRestricted`. Le serveur applique en plus la note
 * parentale (`MaxParentalRating`), les tags et les dossiers autorisés
 * (`EnableAllFolders`/`EnabledFolders`, `BlockUnratedItems`). On évalue ces
 * règles côté client **avant** de négocier le flux : un item interdit ne doit
 * jamais monter de `<video>` ni produire une erreur technique.
 *
 * Le refus rendu est unique, celui de la référence : le message
 * `MessagePlayAccessRestricted`.
 */
import type { BaseItemDto, ParentalRating, UserDto } from '../api/index.js';

/** Valeur de note inconnue (aucun barème ne porte ce nom). */
export const PARENTAL_RATING_UNKNOWN = -1;

export type PlayAccessReason =
	| 'media-playback-disabled'
	| 'folder'
	| 'blocked-tag'
	| 'allowed-tags'
	| 'unrated'
	| 'parental-rating';

export interface PlayAccessContext {
	readonly user: Pick<UserDto, 'Policy'> | null | undefined;
	readonly item: BaseItemDto | null | undefined;
	/** Ancêtres de l'item (`GET /Items/{id}/Ancestors`), si chargés. */
	readonly ancestors?: readonly BaseItemDto[] | null;
	/** Barème du serveur (`GET /Localization/ParentalRatings`), si chargé. */
	readonly parentalRatings?: readonly ParentalRating[] | null;
}

type Policy = NonNullable<UserDto['Policy']>;

function normalizedTags(tags: readonly (string | null | undefined)[] | null | undefined): string[] {
	return (tags ?? [])
		.filter((tag): tag is string => typeof tag === 'string' && tag.length > 0)
		.map((tag) => tag.toLowerCase());
}

function intersects(left: readonly string[], right: readonly string[]): boolean {
	return left.some((value) => right.includes(value));
}

/**
 * Résout `OfficialRating` (ou `CustomRating`) dans le barème du serveur.
 * `RatingScore.Value` est la valeur utilisée par `MaxParentalRating`, `Value`
 * est le repli quand le serveur ne fournit pas le score.
 */
export function resolveParentalRatingValue(
	rating: string | null | undefined,
	ratings: readonly ParentalRating[] | null | undefined
): number {
	if (typeof rating !== 'string' || rating.trim() === '') return PARENTAL_RATING_UNKNOWN;

	const target = rating.trim().toLowerCase();
	for (const entry of ratings ?? []) {
		if (typeof entry.Name !== 'string' || entry.Name.toLowerCase() !== target) continue;

		// Le SDK 1.0.2 déclare `score` (minuscule) ; certaines versions serveur
		// renvoient `Score`. Les deux sont acceptés, `Value` sert de repli.
		const score = entry.RatingScore as { score?: number; Score?: number } | undefined;
		const value = score?.score ?? score?.Score ?? entry.Value;
		if (typeof value === 'number' && Number.isFinite(value)) return value;
	}

	return PARENTAL_RATING_UNKNOWN;
}

/** Catégorie `UnratedItem` à laquelle le serveur rattache l'item. */
function unratedKind(item: BaseItemDto): string {
	switch (item.Type) {
		case 'Movie':
			return 'Movie';
		case 'Trailer':
			return 'Trailer';
		case 'Series':
		case 'Season':
		case 'Episode':
			return 'Series';
		case 'Audio':
		case 'MusicAlbum':
		case 'MusicArtist':
			return 'Music';
		case 'Book':
			return 'Book';
		default:
			return 'Other';
	}
}

function hasLibraryAccess(
	policy: Policy,
	item: BaseItemDto,
	ancestors: readonly BaseItemDto[] | null | undefined
): boolean {
	if (policy.EnableAllFolders !== false) return true;

	const enabled = (policy.EnabledFolders ?? []).filter(
		(id): id is string => typeof id === 'string' && id.length > 0
	);
	if (enabled.length === 0) return false;
	// Sans ancêtres chargés, le serveur a déjà filtré `getItems` : ne pas inventer
	// un refus sur une information absente.
	if (ancestors == null) return true;

	const ids = [item.Id, ...ancestors.map((entry) => entry.Id)].filter(
		(id): id is string => typeof id === 'string' && id.length > 0
	);
	return ids.some((id) => enabled.includes(id));
}

/**
 * Raison du refus, `null` quand la lecture est autorisée. L'ordre suit les
 * contrôles du serveur : lecture activée, dossiers, tags, non classé, note.
 */
export function evaluatePlayAccess(context: PlayAccessContext): PlayAccessReason | null {
	const policy = context.user?.Policy;
	const item = context.item;
	if (!policy || !item) return null;

	if (policy.EnableMediaPlayback === false) return 'media-playback-disabled';

	if (!hasLibraryAccess(policy, item, context.ancestors)) return 'folder';

	const itemTags = normalizedTags(item.Tags);
	const blockedTags = normalizedTags(policy.BlockedTags);
	if (blockedTags.length > 0 && intersects(itemTags, blockedTags)) return 'blocked-tag';

	const allowedTags = normalizedTags(policy.AllowedTags);
	if (allowedTags.length > 0 && !intersects(itemTags, allowedTags)) return 'allowed-tags';

	const rating = item.OfficialRating ?? item.CustomRating ?? null;
	if (
		rating == null &&
		(policy.BlockUnratedItems ?? []).some((kind) => kind === unratedKind(item))
	) {
		return 'unrated';
	}

	const maxRating = policy.MaxParentalRating;
	if (typeof maxRating === 'number' && Number.isFinite(maxRating)) {
		const value = resolveParentalRatingValue(rating, context.parentalRatings);
		if (value !== PARENTAL_RATING_UNKNOWN && value > maxRating) return 'parental-rating';
	}

	return null;
}

/** Clé i18n du refus : celle de la référence, un seul message pour tous les cas. */
export function playAccessMessageKey(): 'MessagePlayAccessRestricted' {
	return 'MessagePlayAccessRestricted';
}

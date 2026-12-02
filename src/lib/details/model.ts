/**
 * Modèle de la page détails (`#/details?id=…`), aligné sur
 * `jellyfin-web@6d967b1` (`src/apps/legacy/controllers/itemDetails/index.js`).
 *
 * Le module ne fait aucun appel réseau : il déduit le type d'item, les sections
 * à demander, les pistes et le lien lecteur. Le store consomme ces décisions.
 */
import type { BaseItemDto, ChapterInfo, MediaSourceInfo, MediaStream } from '../api/index.js';
import type { CardImage } from '../ui/media-card/image.js';

export type DetailsKind =
	| 'movie'
	| 'series'
	| 'season'
	| 'episode'
	| 'album'
	| 'audio'
	| 'artist'
	| 'book'
	| 'person'
	| 'playlist'
	| 'boxset'
	| 'other';

export function detailsKind(item: BaseItemDto | null | undefined): DetailsKind {
	switch (item?.Type) {
		case 'Movie':
			return 'movie';
		case 'Series':
			return 'series';
		case 'Season':
			return 'season';
		case 'Episode':
			return 'episode';
		case 'MusicAlbum':
			return 'album';
		case 'Audio':
			return 'audio';
		case 'MusicArtist':
			return 'artist';
		case 'Book':
			return 'book';
		case 'Person':
			return 'person';
		case 'Playlist':
			return 'playlist';
		case 'BoxSet':
			return 'boxset';
		default:
			return 'other';
	}
}

export type DetailsSectionKind =
	| 'seasons'
	| 'episodes'
	| 'tracks'
	| 'nextup'
	| 'similar'
	| 'trailers'
	| 'filmography'
	| 'children'
	| 'playlistItems';

export interface DetailsSectionSpec {
	readonly id: string;
	readonly kind: DetailsSectionKind;
	/** Clé i18n du titre de section. */
	readonly titleKey: string;
}

/**
 * Sections par type, comme la référence : le film montre bande-annonce et
 * similaires, la série ses saisons et l'à-suivre, la saison et l'épisode leurs
 * épisodes, l'album ses pistes, la personne sa filmographie.
 */
export function detailsSections(item: BaseItemDto): DetailsSectionSpec[] {
	const similar: DetailsSectionSpec = {
		id: 'similar',
		kind: 'similar',
		titleKey: 'HeaderMoreLikeThis'
	};

	switch (detailsKind(item)) {
		case 'movie':
			return [
				{ id: 'trailers', kind: 'trailers', titleKey: 'ButtonTrailer' },
				similar
			];
		case 'series':
			return [
				{ id: 'seasons', kind: 'seasons', titleKey: 'HeaderSeasons' },
				{ id: 'nextup', kind: 'nextup', titleKey: 'NextUp' },
				similar
			];
		case 'season':
		case 'episode':
			return [{ id: 'episodes', kind: 'episodes', titleKey: 'Episodes' }];
		case 'album':
			return [
				{ id: 'tracks', kind: 'tracks', titleKey: 'HeaderTracks' },
				similar
			];
		case 'audio':
		case 'artist':
			return [similar];
		case 'person':
			return [
				{ id: 'filmography', kind: 'filmography', titleKey: 'App.DetailsFilmography' }
			];
		case 'playlist':
			// Les éléments d'une playlist gardent l'ordre exact du serveur
			// (`/Playlists/{id}/Items`) : jamais de tri alphabétique.
			return [{ id: 'playlist', kind: 'playlistItems', titleKey: 'Items' }];
		case 'boxset':
			return [{ id: 'children', kind: 'children', titleKey: 'Items' }];
		default:
			return [];
	}
}

/** Code `S1:E2` d'un épisode, sinon `null`. */
export function episodeCode(item: BaseItemDto): string | null {
	if (detailsKind(item) !== 'episode') return null;

	const season = item.ParentIndexNumber;
	const episode = item.IndexNumber;
	if (season !== undefined && season !== null && episode !== undefined && episode !== null) {
		return `S${season}:E${episode}`;
	}

	return episode !== undefined && episode !== null ? `E${episode}` : null;
}

export function primaryMediaSource(item: BaseItemDto | null | undefined): MediaSourceInfo | null {
	return item?.MediaSources?.[0] ?? null;
}

function streamsOfType(item: BaseItemDto, type: 'Audio' | 'Subtitle' | 'Video'): MediaStream[] {
	return (primaryMediaSource(item)?.MediaStreams ?? []).filter((stream) => stream.Type === type);
}

export function audioStreams(item: BaseItemDto): MediaStream[] {
	return streamsOfType(item, 'Audio');
}

export function subtitleStreams(item: BaseItemDto): MediaStream[] {
	return streamsOfType(item, 'Subtitle');
}

export function videoStreams(item: BaseItemDto): MediaStream[] {
	return streamsOfType(item, 'Video');
}

export function mediaChapters(item: BaseItemDto | null | undefined): ChapterInfo[] {
	return item?.Chapters ?? [];
}

/**
 * « Marquer comme vu » n'est proposé que par type, comme
 * `itemHelper.canMarkPlayed` de la référence (`src/components/itemHelper.js`) :
 * vidéo (sauf chaîne TV), livre audio, séries/saisons/coffrets/dossiers, livres.
 *
 * Une **playlist** n'y figure pas : sa `MediaType` est nulle côté serveur et son
 * `Type` n'est ni dossier ni coffret, donc l'action est masquée — même si le
 * favori reste disponible (`canRate` de la référence, générique).
 */
export function canMarkPlayed(item: BaseItemDto | null | undefined): boolean {
	if (!item || item.Type === 'Program') return false;

	if (item.MediaType === 'Video') {
		if (item.Type !== 'TvChannel') return true;
	} else if (item.MediaType === 'Audio') {
		if (item.Type === 'AudioBook') return true;
	}

	return (
		item.Type === 'Series' ||
		item.Type === 'Season' ||
		item.Type === 'BoxSet' ||
		item.Type === 'Folder' ||
		item.MediaType === 'Book'
	);
}

export function isResumable(item: BaseItemDto | null | undefined): boolean {
	return (item?.UserData?.PlaybackPositionTicks ?? 0) > 0;
}

/**
 * Épisode dont la première diffusion est encore à venir. La référence affiche
 * ces épisodes avec leur date de diffusion ; un film ou une date illisible
 * n'est jamais « non diffusé ».
 */
export function isUnaired(item: BaseItemDto | null | undefined, now = Date.now()): boolean {
	if (detailsKind(item) !== 'episode' || !item?.PremiereDate) return false;

	const premiere = Date.parse(item.PremiereDate);
	return Number.isFinite(premiere) && premiere > now;
}

/** Lien lecteur de M3 ; la position de reprise est passée en ticks. */
export function playbackHref(item: BaseItemDto, startPositionTicks?: number): string {
	const params = new URLSearchParams({ id: item.Id ?? '' });
	const start = startPositionTicks ?? item.UserData?.PlaybackPositionTicks ?? 0;
	if (start > 0) params.set('startPositionTicks', String(start));

	return `#/video?${params.toString()}`;
}

export function trailerHref(trailerId: string): string {
	return `#/video?${new URLSearchParams({ id: trailerId }).toString()}`;
}

export function detailsPoster(item: BaseItemDto): CardImage | null {
	if (item.Id && item.ImageTags?.Primary) {
		return { id: item.Id, type: 'Primary', tag: item.ImageTags.Primary };
	}

	if (item.SeriesId && item.SeriesPrimaryImageTag) {
		return { id: item.SeriesId, type: 'Primary', tag: item.SeriesPrimaryImageTag };
	}

	if (item.ParentPrimaryImageItemId && item.ParentPrimaryImageTag) {
		return { id: item.ParentPrimaryImageItemId, type: 'Primary', tag: item.ParentPrimaryImageTag };
	}

	return null;
}

export function detailsBackdrop(item: BaseItemDto): CardImage | null {
	const tag = item.BackdropImageTags?.[0];
	if (item.Id && tag) return { id: item.Id, type: 'Backdrop', tag };

	const parentTag = item.ParentBackdropImageTags?.[0];
	if (item.ParentBackdropItemId && parentTag) {
		return { id: item.ParentBackdropItemId, type: 'Backdrop', tag: parentTag };
	}

	return detailsPoster(item);
}

export function detailsLogo(item: BaseItemDto): CardImage | null {
	if (item.Id && item.ImageTags?.Logo) {
		return { id: item.Id, type: 'Logo', tag: item.ImageTags.Logo };
	}

	if (item.ParentLogoItemId && item.ParentLogoImageTag) {
		return { id: item.ParentLogoItemId, type: 'Logo', tag: item.ParentLogoImageTag };
	}

	return null;
}

export interface PersonCredit {
	readonly name: string;
	readonly role?: string;
	readonly type?: string;
}

/** Distribution principale (acteurs), dédupliquée par nom, limitée. */
export function topCast(item: BaseItemDto, limit = 8): PersonCredit[] {
	const seen = new Set<string>();
	const people: PersonCredit[] = [];

	for (const person of item.People ?? []) {
		if (person.Type !== 'Actor' || !person.Name || seen.has(person.Name)) continue;
		seen.add(person.Name);
		people.push({ name: person.Name, role: person.Role ?? undefined, type: person.Type });
		if (people.length >= limit) break;
	}

	return people;
}

/** Équipe (réalisateur, scénariste) : la référence regroupe les rôles. */
export function crewCredits(item: BaseItemDto, limit = 6): PersonCredit[] {
	const credits: PersonCredit[] = [];

	for (const person of item.People ?? []) {
		if (!person.Name) continue;
		if (person.Type !== 'Director' && person.Type !== 'Writer') continue;
		credits.push({ name: person.Name, role: person.Role ?? undefined, type: person.Type });
		if (credits.length >= limit) break;
	}

	return credits;
}

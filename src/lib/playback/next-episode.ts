/**
 * Enchaînement d'épisodes (#36), comme `jellyfin-web@6d967b1`
 * (`playbackmanager.js:3620` : après un `Stopped` sans erreur, si
 * `user.Configuration.EnableNextEpisodeAutoPlay`, la file avance).
 *
 * Le lecteur vidéo ne tient pas de file : on retrouve l'épisode suivant dans
 * la liste ordonnée de la série, puis on le présente sous la forme du
 * `PlaybackRequest` existant (module musique) pour que la page puisse le
 * consommer sans connaître les détails.
 */
import type { BaseItemDto, JellyfinApiClient } from '../api/index.js';
import { createPlaybackRequest, type PlaybackRequest } from '../music/playback.js';

function seasonOf(item: BaseItemDto): number {
	return item.ParentIndexNumber ?? 1;
}

function episodeOf(item: BaseItemDto): number {
	return item.IndexNumber ?? 0;
}

function compareEpisodes(left: BaseItemDto, right: BaseItemDto): number {
	return seasonOf(left) - seasonOf(right) || episodeOf(left) - episodeOf(right);
}

/** Épisode qui suit `current` dans l'ordre saison/numéro, sans boucler. */
export function nextEpisodeOf(
	episodes: readonly BaseItemDto[],
	current: BaseItemDto
): BaseItemDto | null {
	if (!current.Id) return null;

	const currentKey = { season: seasonOf(current), episode: episodeOf(current) };
	const ordered = [...episodes].filter((item) => item.Id).sort(compareEpisodes);
	const currentIndex = ordered.findIndex((item) => item.Id === current.Id);

	if (currentIndex >= 0) {
		return ordered[currentIndex + 1] ?? null;
	}

	// L'épisode courant n'est pas dans la liste (filtre serveur) : on prend le
	// premier strictement après lui, jamais le premier de la série.
	return (
		ordered.find(
			(item) =>
				seasonOf(item) > currentKey.season ||
				(seasonOf(item) === currentKey.season && episodeOf(item) > currentKey.episode)
		) ?? null
	);
}

/** `PlaybackRequest` d'un seul épisode, prêt pour la page de lecture. */
export function nextEpisodePlaybackRequest(episode: BaseItemDto): PlaybackRequest | null {
	return createPlaybackRequest([episode], { source: 'episode' });
}

/**
 * Résout l'épisode suivant côté serveur. Retourne `null` pour tout ce qui
 * n'est pas un épisode, ou quand la série est terminée.
 */
export async function resolveNextEpisode(
	client: Pick<JellyfinApiClient, 'getEpisodes'>,
	item: BaseItemDto | null | undefined,
	userId: string | null | undefined
): Promise<BaseItemDto | null> {
	if (!item || item.Type !== 'Episode' || !item.SeriesId || !item.Id) return null;

	const result = await client.getEpisodes(item.SeriesId, {
		userId: userId ?? undefined,
		enableImages: false
	});

	return nextEpisodeOf(result.Items ?? [], item);
}

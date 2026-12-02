/**
 * Réponses Jellyfin de référence, reconstruites depuis `@jellyfin/sdk` 1.0.2
 * (modèles générés depuis l'OpenAPI de Jellyfin). Aucun champ inventé :
 * chaque objet est un littéral typé `satisfies` le modèle du SDK, donc
 * `svelte-check` échoue si un nom ou un type diverge.
 *
 * Les valeurs sont sérialisables telles quelles dans un handler MSW :
 * `HttpResponse.json(itemsResponse)`.
 */
export {
	HOME_VIEW_IDS,
	emptyQueryResult,
	latestForView,
	latestMoviesResponse,
	latestMusicResponse,
	latestShowsResponse,
	nextUpResponse,
	resumeAudioResponse,
	resumeBookResponse,
	resumeResponse
} from './home';
export { itemsResponse } from './items';
export { librariesResponse } from './libraries';
export { playbackInfoResponse } from './playback-info';
export { publicSystemInfoResponse } from './public-info';
export {
	artistsResponse,
	emptySearchResponse,
	peopleResponse,
	searchItemsResponse,
	suggestionsResponse,
	studiosResponse,
	videosResponse
} from './search';
export { userResponse } from './user';

/** Identifiant du serveur Jellyfin factice, partagé par toutes les fixtures. */
export const DEMO_SERVER_ID = '9c8f0e0a1b2c4d3e8f7a6b5c4d3e2f10';

/** Identifiant de l'utilisateur factice (`GET /Users/Me`). */
export const DEMO_USER_ID = 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f';

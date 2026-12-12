/**
 * Couche API du client : un seul point d'entrée HTTP, typé et traçable.
 *
 * Les composants et stores importent depuis `$lib/api` ; ils ne doivent jamais
 * toucher `@jellyfin/sdk` ni `fetch` (règle ESLint dédiée).
 *
 * Les domaines sont agrégés par `export *` : ajouter un module dans
 * `src/lib/api/domains/` se résume à une ligne ici, sans réécrire de liste
 * d'imports triée (source des conflits Git entre PR du dashboard).
 */
export {
	createJellyfinApiClient,
	type ApiContext,
	type ApiOperation,
	type ApiRequestOptions,
	type ApiRetryOptions,
	type ApiRun,
	type CreateApiClientOptions,
	type JellyfinApiClient
} from './client.js';
export { ApiRequestError, isApiError, normalizeApiError, type ApiErrorKind } from './errors.js';
export { fetchTextResource, type FetchTextResourceOptions } from './text.js';
export {
	probeServerPage,
	type ProbeServerPageOptions,
	type ServerPageProbe
} from './asset.js';
export { fetchLocalJson, type FetchLocalJsonOptions } from './local.js';
export {
	sanitizeQuery,
	type ApiTraceEntry,
	type ApiTraceQueryValue,
	type ApiTraceSink
} from './trace.js';

/* Types et valeurs du SDK communs (hors domaine). */
export * from './sdk.js';

/* Un domaine = une ligne. */
export * from './domains/branding.js';
export * from './domains/collections.js';
export * from './domains/devices.js';
export * from './domains/items.js';
export * from './domains/keys.js';
export * from './domains/libraries.js';
export * from './domains/livestream.js';
export * from './domains/localization.js';
export * from './domains/logs.js';
export * from './domains/music.js';
export * from './domains/networking.js';
export * from './domains/playback.js';
export * from './domains/playlists.js';
export * from './domains/plugins.js';
export * from './domains/quickconnect.js';
export * from './domains/sessions.js';
export * from './domains/shows.js';
export * from './domains/startup.js';
export * from './domains/system.js';
export * from './domains/tasks.js';
export * from './domains/users.js';

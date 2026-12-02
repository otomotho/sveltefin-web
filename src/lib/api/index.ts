/**
 * Couche API du client : un seul point d'entrée HTTP, typé et traçable.
 *
 * Les composants et stores importent depuis `$lib/api` ; ils ne doivent jamais
 * toucher `@jellyfin/sdk` ni `fetch` (règle ESLint dédiée).
 */
export {
	createJellyfinApiClient,
	type ApiRequestOptions,
	type ApiRetryOptions,
	type CreateApiClientOptions,
	type JellyfinApiClient
} from './client.js';
export { ApiRequestError, isApiError, normalizeApiError, type ApiErrorKind } from './errors.js';
export { fetchLocalJson, type FetchLocalJsonOptions } from './local.js';
export {
	sanitizeQuery,
	type ApiTraceEntry,
	type ApiTraceQueryValue,
	type ApiTraceSink
} from './trace.js';
/**
 * Version minimale de Jellyfin supportée, telle que définie par le SDK.
 * Re-exportée ici parce que `src/lib/api/` est le seul module autorisé à
 * importer `@jellyfin/sdk` : les autres couches la lisent par `$lib/api`.
 */
export { MINIMUM_VERSION } from '@jellyfin/sdk/lib/versions';

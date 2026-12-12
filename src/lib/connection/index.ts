/**
 * Découverte et gestion multi-serveurs, au format de `jellyfin-apiclient`.
 *
 * Aucune UI ici : ce module trouve, valide et mémorise les serveurs ; les écrans
 * (#50, #52) et la session (#12) consommeront ces fonctions.
 */
export {
	CREDENTIALS_STORAGE_KEY,
	addOrUpdateServer,
	defaultStorage,
	getLastUsedServer,
	readCredentials,
	removeServer,
	saveServer,
	switchServer,
	writeCredentials,
	type StorageLike
} from './credentials.js';
export {
	candidateUrls,
	classifyAddress,
	getServerAddress,
	isLocalAddress,
	normalizeAddress
} from './address.js';
export {
	convertEndpointAddressToManualAddress,
	findNativeCandidates,
	readNativeShellBridge,
	type NativeServerDiscovery,
	type NativeShellBridge
} from './native-shell.js';
export { probeServer, type ServerProbeOptions } from './probe.js';
export {
	resolveServers,
	sameOriginAddress,
	type LocationLike,
	type ResolveServersOptions,
	type SameOriginProvider
} from './resolve.js';
export {
	ConnectionMode,
	ServerValidationError,
	type ConnectionFailureKind,
	type Credentials,
	type PublicServerInfo,
	type ResolvedServer,
	type ResolutionFailure,
	type ResolutionResult,
	type ServerCandidate,
	type ServerSource,
	type SourceOutcome,
	type StoredServer
} from './types.js';
export {
	MIN_SERVER_VERSION,
	compareVersions,
	isCertificateFailure,
	parsePublicServerInfo,
	validateServer,
	type ServerProbe
} from './validate.js';
export { loadConfigCandidates, type LoadConfigOptions } from './web-config.js';

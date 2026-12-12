import { candidateUrls, classifyAddress, normalizeAddress } from './address.js';
import { defaultStorage, readCredentials, saveServer, type StorageLike } from './credentials.js';
import { findNativeCandidates, readNativeShellBridge } from './native-shell.js';
import { probeServer } from './probe.js';
import type {
	ResolvedServer,
	ResolutionFailure,
	ResolutionResult,
	ServerCandidate,
	ServerSource,
	SourceOutcome,
	StoredServer
} from './types.js';
import { ConnectionMode, ServerValidationError } from './types.js';
import { loadConfigCandidates } from './web-config.js';
import { validateServer, type ServerProbe } from './validate.js';

/**
 * Origine du document quand le client est servi par le serveur lui-même.
 * `null` hors navigateur, hors HTTP(S), ou hors du montage `/web` (Vite, fichier local).
 */
export interface LocationLike {
	readonly origin: string;
	readonly protocol: string;
	readonly pathname: string;
}

/** Le client est monté sous `/web` par Jellyfin (ADR-0001) : ailleurs, l'origine n'est pas un serveur. */
const CLIENT_BASE_PATH = '/web';

/**
 * Adresse du serveur qui sert ce document, si l'application est bien servie depuis
 * le montage `/web` de Jellyfin.
 *
 * C'est le candidat de première visite : `window.location.origin` est par
 * définition joignable, sans saisie d'URL. La validation reste faite par
 * `/System/Info/Public` (le même serveur peut servir un autre site).
 */
export function sameOriginAddress(
	location: LocationLike | null = typeof window === 'undefined' ? null : window.location
): string | null {
	if (!location) return null;
	if (location.protocol !== 'http:' && location.protocol !== 'https:') return null;
	if (location.pathname !== CLIENT_BASE_PATH && !location.pathname.startsWith(`${CLIENT_BASE_PATH}/`))
		return null;

	const origin = location.origin.replace(/\/+$/, '');
	return origin.length > 0 && origin !== 'null' ? origin : null;
}

/** Origine fournie par l'appelant (`null` : pas de candidat same-origin à essayer). */
export type SameOriginProvider = string | null | (() => string | null);

export interface ResolveServersOptions {
	/** URL saisie par l'utilisateur, essayée en dernier. */
	readonly manualUrls?: readonly string[];
	readonly storage?: StorageLike | null;
	readonly now?: () => number;
	readonly probe?: ServerProbe;
	/** Remplace la lecture de `config.json`. */
	readonly configLoader?: () => Promise<readonly ServerCandidate[]> | readonly ServerCandidate[];
	/** Remplace le pont `window.NativeShell.findServers()`. */
	readonly nativeCandidates?: () =>
		Promise<readonly ServerCandidate[]> | readonly ServerCandidate[];
	/**
	 * Candidat same-origin, essayé après les sources de découverte. Par défaut
	 * `sameOriginAddress()` : `null` en test ou hors montage `/web`.
	 */
	readonly sameOrigin?: SameOriginProvider;
	/** `false` : résout sans écrire dans `jellyfin_credentials` (tests, aperçu). */
	readonly persist?: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCandidate(value: unknown): value is ServerCandidate {
	return isRecord(value) && typeof value.url === 'string' && value.url.trim().length > 0;
}

function withSource(source: ServerSource, value: unknown): ServerCandidate[] {
	if (!Array.isArray(value)) return [];

	return value.filter(isCandidate).map((candidate) => ({ ...candidate, source }));
}

/** Une adresse sans protocole devient deux candidats (https puis http). */
function expandCandidates(candidates: readonly ServerCandidate[]): ServerCandidate[] {
	return candidates.flatMap((candidate) =>
		candidateUrls(candidate.url).map((url) => ({ ...candidate, url }))
	);
}

function hostLabel(address: string): string {
	try {
		return new URL(address).hostname;
	} catch {
		return address;
	}
}

async function collectSource(
	load: () => Promise<readonly ServerCandidate[]> | readonly ServerCandidate[]
): Promise<{ candidates: ServerCandidate[]; outcome: SourceOutcome }> {
	try {
		const candidates = expandCandidates(await load());
		return { candidates, outcome: { ok: true, count: candidates.length } };
	} catch {
		return { candidates: [], outcome: { ok: false, count: 0, reason: 'unavailable' } };
	}
}

function resolveSameOrigin(provider: SameOriginProvider | undefined): string | null {
	const value = typeof provider === 'function' ? provider() : (provider ?? sameOriginAddress());

	return typeof value === 'string' && value.trim().length > 0 ? normalizeAddress(value) : null;
}

function sameOriginSource(url: string | null): {
	candidates: ServerCandidate[];
	outcome: SourceOutcome;
} {
	if (!url) return { candidates: [], outcome: { ok: true, count: 0 } };

	return {
		candidates: [{ source: 'same-origin', url, mode: ConnectionMode.Manual }],
		outcome: { ok: true, count: 1 }
	};
}

function addressKey(address: string | undefined): string | null {
	return address ? normalizeAddress(address).toLowerCase() : null;
}

/**
 * Un serveur déjà mémorisé est laissé intact : le candidat same-origin ne doit
 * ni changer son adresse ni faire reculer le serveur courant (`DateLastAccessed`).
 */
function isMemorized(servers: readonly StoredServer[], url: string): boolean {
	const key = addressKey(url);
	if (!key) return false;

	return servers.some((server) =>
		[server.ManualAddress, server.LocalAddress, server.RemoteAddress].some(
			(address) => addressKey(address) === key
		)
	);
}

function manualSource(urls: readonly string[]): {
	candidates: ServerCandidate[];
	outcome: SourceOutcome;
} {
	const raw = urls
		.filter((url) => typeof url === 'string' && url.trim().length > 0)
		.map<ServerCandidate>((url) => ({
			source: 'manual',
			url,
			mode: ConnectionMode.Manual
		}));
	const candidates = expandCandidates(raw);

	return { candidates, outcome: { ok: true, count: candidates.length } };
}

function toValidationError(caught: unknown, url: string): ServerValidationError {
	return caught instanceof ServerValidationError
		? caught
		: new ServerValidationError('unreachable', url);
}

function dedupeByUrl(candidates: readonly ServerCandidate[]): ServerCandidate[] {
	const seen = new Set<string>();
	const unique: ServerCandidate[] = [];

	for (const candidate of candidates) {
		const key = normalizeAddress(candidate.url).toLowerCase();
		if (seen.has(key)) continue;
		seen.add(key);
		unique.push(candidate);
	}

	return unique;
}

/**
 * Résout les serveurs dans l'ordre : `config.json`, pont `NativeShell.findServers()`,
 * origine qui sert le document, puis adresses manuelles.
 *
 * Chaque candidat est validé indépendamment : un serveur injoignable produit une
 * entrée dans `failures` mais n'empêche ni les suivants ni une autre source.
 * Par défaut, chaque serveur validé est mémorisé dans `jellyfin_credentials` —
 * sauf le candidat same-origin, qui ne réécrit jamais un serveur déjà mémorisé.
 */
export async function resolveServers(
	options: ResolveServersOptions = {}
): Promise<ResolutionResult> {
	const now = options.now ?? Date.now;
	const storage = options.storage === undefined ? defaultStorage() : options.storage;
	const probe = options.probe ?? probeServer;

	const config = await collectSource(
		options.configLoader ?? (async () => withSource('config', await loadConfigCandidates()))
	);
	const native = await collectSource(
		options.nativeCandidates ??
			(async () => withSource('native', await findNativeCandidates(readNativeShellBridge())))
	);
	const sameOrigin = sameOriginSource(resolveSameOrigin(options.sameOrigin));
	const manual = manualSource(options.manualUrls ?? []);

	const candidates = dedupeByUrl([
		...config.candidates,
		...native.candidates,
		...sameOrigin.candidates,
		...manual.candidates
	]);
	const memorized = readCredentials(storage).Servers;

	const servers: ResolvedServer[] = [];
	const failures: ResolutionFailure[] = [];
	const resolvedIds = new Set<string>();

	for (const candidate of candidates) {
		// Le serveur qui sert le document est déjà connu : ne rien réécrire.
		if (candidate.source === 'same-origin' && isMemorized(memorized, candidate.url)) continue;

		try {
			const info = await validateServer(candidate.url, probe, candidate.id);
			if (resolvedIds.has(info.Id)) continue;

			const address = candidate.url;
			const mode = candidate.mode ?? ConnectionMode.Manual;
			const record: StoredServer = {
				Id: info.Id,
				Name: info.ServerName || candidate.name || hostLabel(address),
				ManualAddress: address,
				LastConnectionMode: mode
			};

			if (candidate.localAddress) record.LocalAddress = candidate.localAddress;
			else if (info.LocalAddress) record.LocalAddress = info.LocalAddress;

			if (candidate.remoteAddress) record.RemoteAddress = candidate.remoteAddress;
			if (mode === ConnectionMode.Local && !record.LocalAddress) record.LocalAddress = address;
			if (mode === ConnectionMode.Remote && !record.RemoteAddress) record.RemoteAddress = address;
			if (candidate.manualAddressOnly) record.manualAddressOnly = true;

			// Même serveur mémorisé sous une autre adresse : on garde son entrée
			// (et sa date d'accès) au lieu de renommer le serveur courant.
			const knownById =
				candidate.source === 'same-origin'
					? memorized.find((entry) => entry.Id === info.Id)
					: undefined;

			const saved =
				options.persist === false
					? { ...record, DateLastAccessed: now() }
					: (knownById ?? saveServer(record, storage, now()));

			resolvedIds.add(info.Id);
			servers.push({
				server: saved,
				info,
				source: candidate.source,
				address,
				mode,
				isLocal: classifyAddress(address, info) === 'local'
			});
		} catch (caught) {
			failures.push({ candidate, error: toValidationError(caught, candidate.url) });
		}
	}

	return {
		servers,
		failures,
		sources: {
			config: config.outcome,
			native: native.outcome,
			'same-origin': sameOrigin.outcome,
			manual: manual.outcome
		}
	};
}

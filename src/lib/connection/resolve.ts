import { candidateUrls, classifyAddress, normalizeAddress } from './address.js';
import { defaultStorage, saveServer, type StorageLike } from './credentials.js';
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
 * Résout les serveurs dans l'ordre de la référence : `config.json`, pont
 * `NativeShell.findServers()` s'il existe, puis adresses manuelles.
 *
 * Chaque candidat est validé indépendamment : un serveur injoignable produit une
 * entrée dans `failures` mais n'empêche ni les suivants ni une autre source.
 * Par défaut, chaque serveur validé est mémorisé dans `jellyfin_credentials`.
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
	const manual = manualSource(options.manualUrls ?? []);

	const candidates = dedupeByUrl([
		...config.candidates,
		...native.candidates,
		...manual.candidates
	]);

	const servers: ResolvedServer[] = [];
	const failures: ResolutionFailure[] = [];
	const resolvedIds = new Set<string>();

	for (const candidate of candidates) {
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

			const saved =
				options.persist === false
					? { ...record, DateLastAccessed: now() }
					: saveServer(record, storage, now());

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
			manual: manual.outcome
		}
	};
}

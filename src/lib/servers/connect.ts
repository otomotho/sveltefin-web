import {
	ServerValidationError,
	candidateUrls,
	classifyAddress,
	normalizeAddress,
	probeServer,
	validateServer,
	type ConnectionFailureKind,
	type PublicServerInfo,
	type ServerProbe,
	type StoredServer
} from '#lib/connection/index.js';

/**
 * Motifs d'échec propres à l'écran d'ajout, au-delà de `ConnectionFailureKind` :
 * l'URL est refusée avant tout réseau et un doublon n'est pas une panne.
 */
export type AddServerFailureKind = ConnectionFailureKind | 'invalid-url';

export interface AddServerSuccess {
	readonly ok: true;
	readonly info: PublicServerInfo;
	/** URL qui a réellement répondu, à mémoriser dans les credentials. */
	readonly url: string;
	readonly isLocal: boolean;
}

export interface AddServerFailure {
	readonly ok: false;
	readonly kind: AddServerFailureKind;
	/** Adresse testée (jamais un jeton). */
	readonly url: string;
	/** Version annoncée par le serveur, pour `version-too-old`. */
	readonly version?: string;
}

export type AddServerOutcome = AddServerSuccess | AddServerFailure;

function isHttpUrl(url: string): boolean {
	try {
		const parsed = new URL(url);
		return (
			(parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
			parsed.hostname.length > 0 &&
			parsed.username === '' &&
			parsed.password === ''
		);
	} catch {
		return false;
	}
}

/**
 * Adresse acceptable avant tout appel réseau : hôte nu (`guinness`), `hôte:port`
 * ou URL `http(s)`. Une saisie vide, un schéma non HTTP ou un espace sont refusés.
 */
export function isValidServerAddress(raw: string): boolean {
	const normalized = normalizeAddress(raw);
	if (!normalized || /\s/.test(normalized)) return false;

	const urls = candidateUrls(normalized);
	return urls.length > 0 && urls.every(isHttpUrl);
}

function preferred(current: AddServerFailure | null, next: AddServerFailure): AddServerFailure {
	if (!current) return next;
	// `unreachable` est le repli le moins informatif : toute autre cause le remplace.
	return current.kind === 'unreachable' ? next : current;
}

function toFailure(caught: unknown, url: string): AddServerFailure {
	if (caught instanceof ServerValidationError) {
		return {
			ok: false,
			kind: caught.kind,
			url,
			...(caught.version === undefined ? {} : { version: caught.version })
		};
	}

	return { ok: false, kind: 'unreachable', url };
}

/**
 * Valide une adresse saisie avec la logique de #11 : sans protocole, `https://`
 * puis `http://`. Les motifs d'échec viennent de `ServerValidationError.kind`,
 * y compris `certificate`, classé par la couche de connexion.
 */
export async function connectToAddress(
	raw: string,
	probe: ServerProbe = probeServer
): Promise<AddServerOutcome> {
	if (!isValidServerAddress(raw)) {
		return { ok: false, kind: 'invalid-url', url: raw.trim() };
	}

	let failure: AddServerFailure | null = null;

	for (const url of candidateUrls(raw)) {
		try {
			const info = await validateServer(url, probe);
			return {
				ok: true,
				info,
				url,
				isLocal: classifyAddress(url, info) === 'local'
			};
		} catch (caught) {
			const next = toFailure(caught, url);
			failure = preferred(failure, next);
			// Une réponse HTTP tranche : inutile d'interroger l'autre schéma. Seul
			// l'injoignable (dont le certificat) justifie le repli `https` → `http`.
			if (next.kind !== 'unreachable' && next.kind !== 'certificate') break;
		}
	}

	return failure ?? { ok: false, kind: 'unreachable', url: raw.trim() };
}

/** Entrée existante qui décrit déjà ce serveur (même Id ou même adresse). */
export function findDuplicateServer(
	servers: readonly StoredServer[],
	info: PublicServerInfo,
	url: string
): StoredServer | undefined {
	const key = normalizeAddress(url).toLowerCase();

	return servers.find((server) => {
		if (server.Id === info.Id) return true;

		return [server.ManualAddress, server.LocalAddress, server.RemoteAddress].some(
			(address) => address !== undefined && normalizeAddress(address).toLowerCase() === key
		);
	});
}

import { isApiError } from '#lib/api/index.js';
import {
	ServerValidationError,
	candidateUrls,
	classifyAddress,
	normalizeAddress,
	probeServer,
	validateServer,
	type PublicServerInfo,
	type ServerProbe,
	type StoredServer
} from '#lib/connection/index.js';

/**
 * Motifs d'échec propres à l'écran d'ajout, au-delà de `ConnectionFailureKind` :
 * l'URL est refusée avant tout réseau et un doublon n'est pas une panne.
 */
export type AddServerFailureKind =
	| 'invalid-url'
	| 'unreachable'
	| 'not-jellyfin'
	| 'version-too-old'
	| 'certificate'
	| 'id-mismatch';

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

// Les navigateurs et Axios n'exposent pas de code d'erreur TLS normalisé : la seule
// information exploitable est le texte de la cause (`self-signed certificate`,
// `ERR_CERT_AUTHORITY_INVALID`, `CERT_HAS_EXPIRED`, …).
const CERTIFICATE_PATTERN = /certificate|certificat|CERT_|ERR_CERT|self[- ]signed|\bSSL\b|\bTLS\b/i;

/** `true` si la panne réseau est un refus de certificat, pas un hôte injoignable. */
export function isCertificateFailure(caught: unknown): boolean {
	if (!isApiError(caught)) return false;

	return CERTIFICATE_PATTERN.test(caught.causeText ?? caught.message ?? '');
}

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

function toFailure(caught: ServerValidationError, rawError: unknown, url: string): AddServerFailure {
	const kind: AddServerFailureKind =
		caught.kind === 'unreachable' && isCertificateFailure(rawError) ? 'certificate' : caught.kind;

	return {
		ok: false,
		kind,
		url,
		...(caught.version === undefined ? {} : { version: caught.version })
	};
}

function preferred(current: AddServerFailure | null, next: AddServerFailure): AddServerFailure {
	if (!current) return next;
	// `unreachable` est le repli le moins informatif : toute autre cause le remplace.
	return current.kind === 'unreachable' ? next : current;
}

/**
 * Valide une adresse saisie avec la logique de #11 : sans protocole, `https://`
 * puis `http://`. Le certificat est distingué de l'injoignable grâce à la cause
 * brute de la sonde (la couche de connexion, elle, ne descend que jusqu'à
 * `unreachable`).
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
		let rawError: unknown;
		const recordingProbe: ServerProbe = async (target) => {
			try {
				return await probe(target);
			} catch (caught) {
				rawError = caught;
				throw caught;
			}
		};

		try {
			const info = await validateServer(url, recordingProbe);
			return {
				ok: true,
				info,
				url,
				isLocal: classifyAddress(url, info) === 'local'
			};
		} catch (caught) {
			const next =
				caught instanceof ServerValidationError
					? toFailure(caught, rawError, url)
					: { ok: false as const, kind: 'unreachable' as const, url };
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

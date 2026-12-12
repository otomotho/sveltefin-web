/**
 * Types de la découverte et de la gestion multi-serveurs.
 *
 * Les noms de champs de `StoredServer` viennent de `jellyfin-apiclient`
 * (`credentials.js` / `connectionManager.js`) et sont écrits tels quels dans
 * `localStorage` : c'est le format que la référence relit au démarrage.
 */

/** Modes de connexion de la référence (`connectionMode.ts`). */
export const ConnectionMode = {
	Local: 0,
	Remote: 1,
	Manual: 2
} as const;

export type ConnectionMode = (typeof ConnectionMode)[keyof typeof ConnectionMode];

/**
 * Serveur mémorisé dans `jellyfin_credentials\\.Servers[]`.
 *
 * L'index signature garde les champs que la référence ou une version future
 * auraient écrits : une migration ne doit rien perdre, même inconnu de ce client.
 */
export interface StoredServer {
	Id: string;
	Name?: string;
	/** `null` explicite après déconnexion, comme la référence (et non supprimé). */
	AccessToken?: string | null;
	UserId?: string | null;
	ManualAddress?: string;
	LocalAddress?: string;
	RemoteAddress?: string;
	LastConnectionMode?: ConnectionMode;
	DateLastAccessed?: number;
	UserLinkType?: string;
	ExchangeToken?: string | null;
	ConnectServerId?: string;
	manualAddressOnly?: boolean;
	[key: string]: unknown;
}

/** Contenu complet du blob `jellyfin_credentials`. */
export interface Credentials {
	Servers: StoredServer[];
	[key: string]: unknown;
}

/** Réponse utile de `GET /System/Info/Public` (validée à l'exécution). */
export interface PublicServerInfo {
	Id: string;
	ServerName: string;
	Version: string;
	LocalAddress?: string;
}

/**
 * Origine d'un serveur, dans l'ordre de résolution de l'issue.
 *
 * `same-origin` couvre le client servi par le serveur lui-même (`/web`) : un
 * premier visiteur n'a alors aucune URL à saisir.
 */
export type ServerSource = 'config' | 'same-origin' | 'native' | 'manual';

/** URL proposée par une source, avant validation. */
export interface ServerCandidate {
	readonly source: ServerSource;
	readonly url: string;
	readonly name?: string;
	readonly id?: string;
	readonly mode?: ConnectionMode;
	readonly manualAddressOnly?: boolean;
	readonly localAddress?: string;
	readonly remoteAddress?: string;
}

/** Motifs d'échec distincts, décidables sans lire le message. */
export type ConnectionFailureKind =
	'unreachable' | 'not-jellyfin' | 'version-too-old' | 'id-mismatch' | 'certificate';

export class ServerValidationError extends Error {
	readonly kind: ConnectionFailureKind;
	/** URL testée (jamais un jeton). */
	readonly url: string;
	/** Version annoncée par le serveur, pour `version-too-old`. */
	readonly version?: string;
	/** Statut HTTP quand le serveur a répondu. */
	readonly status?: number;

	constructor(
		kind: ConnectionFailureKind,
		url: string,
		options: { version?: string; status?: number } = {}
	) {
		super(describeFailure(kind, url, options.version));
		this.name = 'ServerValidationError';
		this.kind = kind;
		this.url = url;
		this.version = options.version;
		this.status = options.status;
	}
}

function describeFailure(kind: ConnectionFailureKind, url: string, version?: string): string {
	switch (kind) {
		case 'unreachable':
			return `Serveur injoignable : ${url}`;
		case 'not-jellyfin':
			return `Le service à ${url} n'est pas un serveur Jellyfin`;
		case 'version-too-old':
			return `Version Jellyfin trop ancienne (${version ?? 'inconnue'}) sur ${url}`;
		case 'id-mismatch':
			return `L'identifiant du serveur ne correspond pas à ${url}`;
		case 'certificate':
			return `Le certificat TLS de ${url} n'est pas reconnu`;
	}
}

export interface ResolutionFailure {
	readonly candidate: ServerCandidate;
	readonly error: ServerValidationError;
}

export interface ResolvedServer {
	readonly server: StoredServer;
	readonly info: PublicServerInfo;
	readonly source: ServerSource;
	/** URL qui a réellement répondu (celle à mémoriser comme ManualAddress). */
	readonly address: string;
	readonly mode: ConnectionMode;
	readonly isLocal: boolean;
}

/** Bilan d'une source : absente/vide n'est pas une erreur bloquante. */
export interface SourceOutcome {
	readonly ok: boolean;
	readonly count: number;
	readonly reason?: 'missing' | 'unavailable' | 'invalid';
}

export interface ResolutionResult {
	readonly servers: ResolvedServer[];
	readonly failures: ResolutionFailure[];
	readonly sources: Record<ServerSource, SourceOutcome>;
}

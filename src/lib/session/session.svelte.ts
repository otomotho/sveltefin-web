import {
	createJellyfinApiClient,
	isApiError,
	type ApiRequestError,
	type ApiRetryOptions,
	type ApiTraceSink,
	type CreateApiClientOptions,
	type JellyfinApiClient
} from '../api/index.js';
import {
	addOrUpdateServer,
	defaultStorage,
	getLastUsedServer,
	getServerAddress,
	readCredentials,
	saveServer,
	writeCredentials,
	type StorageLike,
	type StoredServer
} from '../connection/index.js';
import {
	UNKNOWN_CONNECTION,
	connectedState,
	createConnectionStore,
	disconnectedState,
	unavailableState,
	type ConnectionStore
} from './connection.svelte.js';
import { DEVICE_NAME, readDeviceId, resetStoredDeviceId } from './device.js';

/**
 * Machine d'état de session (#12) :
 *
 * ```
 * unknown ──restore──▶ restoring ──200──▶ signedIn
 *                          │ └──401──▶ signedOut
 *                          └──réseau──▶ error (jeton conservé, transitoire)
 *                                       │
 *                       login ──────────┘
 * ```
 *
 * `signedOut` est terminal pour `restore()` (aucun jeton, donc aucune requête)
 * et `error` ne s'auto-répète pas : c'est l'écran (#52) ou un retry explicite
 * qui relance la restauration. Un 401 en cours de session passe par
 * `invalidate()` une seule fois, sans rejouer `/Users/Me`.
 */
export type SessionStatus = 'unknown' | 'restoring' | 'signedIn' | 'signedOut' | 'error';

/** Motifs d'échec décidables sans lire le message. */
export type SessionErrorKind =
	| 'invalid-credentials'
	| 'account-disabled'
	| 'password-policy'
	| 'unreachable'
	| 'no-server'
	| 'unknown';

export class SessionError extends Error {
	readonly kind: SessionErrorKind;
	readonly status?: number;

	constructor(kind: SessionErrorKind, message?: string, status?: number) {
		super(message ?? describeSessionError(kind));
		this.name = 'SessionError';
		this.kind = kind;
		this.status = status;
	}
}

export function isSessionError(value: unknown): value is SessionError {
	return value instanceof SessionError;
}

function describeSessionError(kind: SessionErrorKind): string {
	switch (kind) {
		case 'invalid-credentials':
			return 'Nom d’utilisateur ou mot de passe invalide.';
		case 'account-disabled':
			return 'Ce compte est désactivé ou n’a pas accès à ce serveur.';
		case 'password-policy':
			return 'Le mot de passe ne respecte pas la politique du serveur.';
		case 'unreachable':
			return 'Impossible de joindre le serveur.';
		case 'no-server':
			return 'Aucun serveur n’est configuré.';
		case 'unknown':
			return 'Échec de la connexion.';
	}
}

export interface SessionUser {
	readonly id: string;
	readonly name: string;
	readonly isAdmin: boolean;
}

export interface CreateSessionOptions {
	/** Par défaut `localStorage`. */
	readonly storage?: StorageLike | null;
	/** Serveur ciblé ; par défaut le dernier serveur utilisé. */
	readonly serverId?: string;
	readonly now?: () => number;
	readonly userAgent?: string;
	readonly deviceName?: string;
	readonly clientInfo?: CreateApiClientOptions['clientInfo'];
	readonly timeoutMs?: number;
	readonly retry?: ApiRetryOptions;
	readonly trace?: ApiTraceSink;
	/** Remplace la fabrique de client API (tests, instrumentation). */
	readonly createClient?: (options: CreateApiClientOptions) => JellyfinApiClient;
}

interface UserLike {
	Id?: string | null;
	Name?: string | null;
	Policy?: { IsAdministrator?: boolean } | null;
}

interface AuthenticationResultLike {
	AccessToken?: string;
	ServerId?: string;
	User?: UserLike | null;
}

function toSessionError(caught: unknown): SessionError {
	if (caught instanceof SessionError) return caught;

	if (isApiError(caught)) {
		const error = caught as ApiRequestError;
		if (error.kind === 'unauthorized') {
			return new SessionError('invalid-credentials', error.message, error.status ?? 401);
		}
		if (error.status === 403) {
			return new SessionError('account-disabled', error.message, 403);
		}
		if (error.status === 400) {
			return new SessionError('password-policy', error.message, 400);
		}
		if (error.kind === 'network' || error.kind === 'timeout' || error.kind === 'server') {
			return new SessionError('unreachable', error.message, error.status);
		}

		return new SessionError('unknown', error.message, error.status);
	}

	return new SessionError('unknown', caught instanceof Error ? caught.message : String(caught));
}

function readUser(raw: UserLike | null | undefined): SessionUser | null {
	if (!raw || typeof raw.Id !== 'string' || raw.Id.length === 0) return null;

	return {
		id: raw.Id,
		name: typeof raw.Name === 'string' ? raw.Name : '',
		isAdmin: raw.Policy?.IsAdministrator === true
	};
}

/** 401 : la référence vide `UserId` et `AccessToken` (pas l'ExchangeToken). */
function clearServerSession(server: StoredServer): StoredServer {
	return {
		...server,
		AccessToken: null,
		UserId: null
	};
}

/** Déconnexion : `logoutOfServer` vide aussi `ExchangeToken`, serveur conservé. */
function clearServerLogout(server: StoredServer): StoredServer {
	return {
		...clearServerSession(server),
		ExchangeToken: null
	};
}

export class SessionStore {
	readonly #storage: StorageLike | null;
	readonly #now: () => number;
	readonly #userAgent: string;
	readonly #deviceName: string;
	readonly #clientInfo: CreateSessionOptions['clientInfo'];
	readonly #timeoutMs: number | undefined;
	readonly #retry: ApiRetryOptions | undefined;
	readonly #trace: ApiTraceSink | undefined;
	readonly #createClient: (options: CreateApiClientOptions) => JellyfinApiClient;
	readonly #connection = createConnectionStore();

	#serverId: string | undefined;
	#device: string | undefined;
	#client: JellyfinApiClient | null = null;
	#restorePromise: Promise<SessionUser | null> | null = null;

	#status = $state.raw<SessionStatus>('unknown');
	#user = $state.raw<SessionUser | null>(null);
	#error = $state.raw<SessionError | null>(null);

	constructor(options: CreateSessionOptions = {}) {
		this.#storage = options.storage === undefined ? defaultStorage() : options.storage;
		this.#serverId = options.serverId;
		this.#now = options.now ?? Date.now;
		this.#userAgent =
			options.userAgent ?? (typeof navigator === 'undefined' ? '' : navigator.userAgent);
		this.#deviceName = options.deviceName ?? DEVICE_NAME;
		this.#clientInfo = options.clientInfo;
		this.#timeoutMs = options.timeoutMs;
		this.#retry = options.retry;
		this.#trace = options.trace;
		this.#createClient = options.createClient ?? createJellyfinApiClient;
	}

	get status(): SessionStatus {
		return this.#status;
	}

	get user(): SessionUser | null {
		return this.#user;
	}

	/** Alias explicite demandé par le contrat de l'issue. */
	get currentUser(): SessionUser | null {
		return this.#user;
	}

	get error(): SessionError | null {
		return this.#error;
	}

	/**
	 * Client API de la session restaurée, `null` avant `restore()` et après
	 * déconnexion. Sert aux canaux globaux (WebSocket de télécommande) qui ne
	 * doivent pas reconstruire un client à partir des credentials.
	 */
	get client(): JellyfinApiClient | null {
		return this.#client;
	}

	get connection(): ConnectionStore {
		return this.#connection;
	}

	get deviceId(): string {
		if (!this.#device) {
			this.#device = readDeviceId(this.#storage, {
				userAgent: this.#userAgent,
				now: this.#now
			});
		}

		return this.#device;
	}

	get serverId(): string | undefined {
		return this.#serverId;
	}

	/**
	 * Restaure la session persistée : jeton → `GET /Users/Me`.
	 * - sans jeton : `signedOut`, zéro requête ;
	 * - 401 : jeton effacé, `signedOut`, une seule requête ;
	 * - réseau/timeout : `error` transitoire, jeton conservé.
	 */
	async restore(): Promise<SessionUser | null> {
		if (this.#restorePromise) return this.#restorePromise;
		if (this.#status === 'signedIn') return this.#user;

		const server = this.#findServer();
		const token = server?.AccessToken;
		if (!server || !token) {
			this.#setSignedOut();
			return null;
		}

		this.#serverId = server.Id;
		this.#error = null;
		this.#status = 'restoring';
		this.#syncConnection();

		const promise = this.#restoreFrom(server, token).finally(() => {
			this.#restorePromise = null;
		});
		this.#restorePromise = promise;

		return promise;
	}

	async #restoreFrom(server: StoredServer, token: string): Promise<SessionUser | null> {
		const client = this.#makeClient(server, token);
		if (!client) {
			this.#setSignedOut();
			return null;
		}

		try {
			const user = readUser(await client.getCurrentUser());
			if (!user) throw new SessionError('unknown', 'Réponse /Users/Me incomplète.');

			this.#client = client;
			this.#user = user;
			this.#error = null;
			this.#status = 'signedIn';
			this.#syncConnection();
			return user;
		} catch (caught) {
			if (this.handleUnauthorized(caught)) {
				return null;
			}

			this.#client = null;
			this.#user = null;
			this.#error = toSessionError(caught);
			this.#status = 'error';
			this.#syncConnection();
			return null;
		}
	}

	/**
	 * Authentifie l'utilisateur courant contre le serveur configuré.
	 * Lève une `SessionError` discriminée ; l'état reste `signedOut`.
	 */
	async login(username: string, password: string): Promise<SessionUser> {
		const server = this.#findServer();
		if (!server) {
			const error = new SessionError('no-server');
			this.#error = error;
			this.#setSignedOut();
			throw error;
		}

		const client = this.#makeClient(server);
		if (!client) {
			const error = new SessionError('no-server');
			this.#error = error;
			this.#setSignedOut();
			throw error;
		}

		try {
			const result = (await client.authenticate(username, password)) as AuthenticationResultLike;
			return this.#completeLogin(server, result, client);
		} catch (caught) {
			const error = toSessionError(caught);
			// Un échec de login ne doit pas laisser un ancien jeton restaurer
			// silencieusement l'utilisateur précédent au prochain démarrage.
			this.#forgetToken(this.#serverId ?? server.Id);
			this.#client = null;
			this.#user = null;
			this.#error = error;
			this.#setSignedOut();
			throw error;
		}
	}

	/**
	 * Connexion rapide : échange le `secret` approuvé sur un autre appareil
	 * (`POST /Users/AuthenticateWithQuickConnect`) contre un jeton de session.
	 * Sans serveur mémorisé, lève `no-server` comme `login()`.
	 */
	async loginWithQuickConnect(secret: string): Promise<SessionUser> {
		const server = this.#findServer();
		if (!server) {
			const error = new SessionError('no-server');
			this.#error = error;
			this.#setSignedOut();
			throw error;
		}

		const client = this.#makeClient(server);
		if (!client) {
			const error = new SessionError('no-server');
			this.#error = error;
			this.#setSignedOut();
			throw error;
		}

		try {
			const result = (await client.authenticateWithQuickConnect(
				secret
			)) as AuthenticationResultLike;
			return this.#completeLogin(server, result, client);
		} catch (caught) {
			const error = toSessionError(caught);
			this.#forgetToken(this.#serverId ?? server.Id);
			this.#client = null;
			this.#user = null;
			this.#error = error;
			this.#setSignedOut();
			throw error;
		}
	}

	/** Mémorise l'authentification réussie et bascule la session en `signedIn`. */
	#completeLogin(
		server: StoredServer,
		result: AuthenticationResultLike,
		client: JellyfinApiClient
	): SessionUser {
		const user = readUser(result.User);
		const token = result.AccessToken;
		if (!user || !token) {
			throw new SessionError('unknown', 'Réponse d’authentification incomplète.');
		}

		const saved = saveServer(
			{
				...server,
				Id: result.ServerId || server.Id,
				AccessToken: token,
				UserId: user.id
			},
			this.#storage,
			this.#now()
		);

		// `saveServer` efface le jeton quand l'Id change (serveur réinstallé,
		// même adresse). Une authentification qui vient de réussir est
		// autoritaire : on réécrit le jeton sur l'entrée fusionnée.
		if (saved.AccessToken !== token || saved.UserId !== user.id) {
			const credentials = readCredentials(this.#storage);
			addOrUpdateServer(credentials.Servers, {
				Id: saved.Id,
				AccessToken: token,
				UserId: user.id,
				DateLastAccessed: saved.DateLastAccessed
			});
			writeCredentials(credentials, this.#storage);
		}

		this.#serverId = saved.Id;
		this.#client = client;
		this.#user = user;
		this.#error = null;
		this.#status = 'signedIn';
		this.#syncConnection();
		return user;
	}

	/**
	 * Revalide l'utilisateur courant. Un 401 invalide la session **une fois**
	 * et ne relance aucune requête : `restore()` ensuite ne trouvera plus de
	 * jeton et rendra la main immédiatement.
	 */
	async refreshUser(): Promise<SessionUser | null> {
		if (this.#status !== 'signedIn' || !this.#client) return this.#user;

		try {
			const user = readUser(await this.#client.getCurrentUser());
			if (!user) throw new SessionError('unknown', 'Réponse /Users/Me incomplète.');

			this.#user = user;
			this.#syncConnection();
			return user;
		} catch (caught) {
			if (this.handleUnauthorized(caught)) {
				return null;
			}

			throw toSessionError(caught);
		}
	}

	/**
	 * Point d'entrée unique pour les 401 des futurs stores authentifiés : un
	 * appel qui échoue en `unauthorized` invalide la session une seule fois,
	 * puis rend `true` (l'appelant n'a plus de jeton et ne doit pas réessayer).
	 */
	handleUnauthorized(error: unknown): boolean {
		if (!isApiError(error) || error.kind !== 'unauthorized') return false;

		this.invalidate();
		return true;
	}

	/**
	 * Déconnexion : ferme d'abord la session côté serveur
	 * (`POST /Sessions/Logout`), puis efface l'état local quoi qu'il arrive.
	 *
	 * Les jetons sont nettoyés **après** l'appel distant, avec le jeton encore
	 * porté par le client : sinon le serveur ne saurait pas quelle session
	 * fermer. Une panne réseau ou une 5xx ne bloque jamais la déconnexion
	 * locale ; seuls les invités conservent leurs jetons, comme la référence.
	 * Les entrées serveur gardent leur nom et leurs adresses, avec `UserId`,
	 * `AccessToken` et `ExchangeToken` à `null`.
	 */
	async logout(): Promise<void> {
		const client = this.#client;

		if (client) {
			try {
				await client.logoutSession();
			} catch {
				// La session locale doit aboutir même si le serveur est injoignable.
			}
		}

		this.#client = null;
		this.#user = null;
		this.#error = null;
		this.#clearAllTokens();
		this.#setSignedOut();
	}

	/**
	 * Invalide la session courante (401 en cours de session, changement de
	 * `deviceId`). Le serveur n'est pas appelé : le jeton est effacé pour que
	 * `restore()` ne puisse pas boucler.
	 */
	invalidate(): void {
		const serverId = this.#serverId ?? this.#findServer()?.Id;
		if (serverId) this.#forgetToken(serverId);

		this.#client = null;
		this.#user = null;
		this.#error = null;
		this.#setSignedOut();
	}

	/** Régénère le `deviceId` sur demande explicite ; invalide la session liée. */
	resetDeviceId(): string {
		resetStoredDeviceId(this.#storage);
		this.#device = undefined;
		const id = this.deviceId;

		if (this.#status === 'signedIn' || this.#findServer()?.AccessToken) {
			this.invalidate();
		}

		return id;
	}

	#findServer(serverId = this.#serverId): StoredServer | null {
		const servers = readCredentials(this.#storage).Servers;

		// Un serveur demandé explicitement ne doit jamais être remplacé par un
		// autre : authentifier l'utilisateur contre un serveur inattendu serait
		// une fuite de mot de passe, pas une commodité.
		if (serverId) {
			return servers.find((server) => server.Id === serverId) ?? null;
		}

		return getLastUsedServer({ Servers: servers });
	}

	#serverAddress(server: StoredServer): string | undefined {
		return (
			getServerAddress(server) ??
			server.ManualAddress ??
			server.LocalAddress ??
			server.RemoteAddress
		);
	}

	#makeClient(server: StoredServer, accessToken?: string): JellyfinApiClient | null {
		const baseUrl = this.#serverAddress(server);
		if (!baseUrl) return null;

		return this.#createClient({
			baseUrl,
			accessToken,
			clientInfo: this.#clientInfo,
			deviceInfo: { id: this.deviceId, name: this.#deviceName },
			timeoutMs: this.#timeoutMs,
			retry: this.#retry,
			trace: this.#trace
		});
	}

	#forgetToken(serverId: string): void {
		const credentials = readCredentials(this.#storage);
		const servers = credentials.Servers.map((server) =>
			server.Id === serverId ? clearServerSession(server) : server
		);

		writeCredentials({ ...credentials, Servers: servers }, this.#storage);
	}

	/** La référence efface les jetons de tous les serveurs non invités. */
	#clearAllTokens(): void {
		const credentials = readCredentials(this.#storage);
		const servers = credentials.Servers.map((server) =>
			server.UserLinkType === 'Guest' ? server : clearServerLogout(server)
		);

		writeCredentials({ ...credentials, Servers: servers }, this.#storage);
	}

	#setSignedOut(): void {
		this.#user = null;
		this.#status = 'signedOut';
		this.#syncConnection();
	}

	#syncConnection(): void {
		if (this.#status === 'signedIn' && this.#user) {
			this.#connection.set(
				connectedState({
					id: this.#user.id,
					name: this.#user.name,
					isAdmin: this.#user.isAdmin
				})
			);
			return;
		}

		if (this.#status === 'error') {
			this.#connection.set(unavailableState());
			return;
		}

		if (this.#status === 'signedOut') {
			this.#connection.set(disconnectedState());
			return;
		}

		// Une reprise partie de l'écran « serveur indisponible » garde cet écran
		// pendant la tentative : ni clignotement, ni remise à zéro du backoff.
		if (this.#status === 'restoring' && this.#connection.state.status === 'error') return;

		this.#connection.set(UNKNOWN_CONNECTION);
	}
}

export function createSessionStore(options: CreateSessionOptions = {}): SessionStore {
	return new SessionStore(options);
}

let defaultStore: SessionStore | null = null;

/**
 * Session applicative partagée : le layout et le futur formulaire (#52)
 * doivent agir sur la même machine d'état, sinon un `login` laisserait le
 * shell `signedOut`. Les tests et les aperçus créent leur instance via
 * `createSessionStore()`.
 */
export function getSessionStore(options?: CreateSessionOptions): SessionStore {
	defaultStore ??= createSessionStore(options);
	return defaultStore;
}

/** Remplace la session par défaut (injection, tests) ; `null` réinitialise. */
export function setSessionStore(store: SessionStore | null): void {
	defaultStore = store;
}

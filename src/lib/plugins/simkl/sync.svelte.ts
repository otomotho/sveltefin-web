/**
 * Logique du plugin Simkl : device flow AUTH V2, file locale et push des notes.
 *
 * La note Jellyfin est la source de vérité : ce module ne l'écrit jamais et ne
 * l'annule jamais. Un échec Simkl (429, 500, réseau) laisse l'entrée en file ;
 * elle sera retentée au prochain montage, avec un nombre d'essais borné.
 *
 * Les jetons (accès 7 j, rafraîchissement 180 j glissants) sont par utilisateur
 * et ne sortent jamais du `localStorage`. Aucun « vu »/scrobble n'est envoyé :
 * seules les notes (ADR-0017).
 */
import type { StorageLike } from '../../connection/index.js';
import type { RatingWrittenEvent } from '../events.js';
import {
	type DevicePollResult,
	SimklError,
	pollDeviceToken,
	pushRating,
	refreshTokens,
	removeRating,
	requestDeviceCode,
	revokeToken,
	type SimklClientConfig,
	type TokenGrant
} from './api.js';
import {
	enqueueRating,
	readQueue,
	readSession,
	type SimklQueueEntry,
	type SimklSession,
	type SimklSettings,
	targetFromRatingEvent,
	writeQueue,
	writeSession
} from './model.js';

const RETRY_ATTEMPTS = 3;
const RETRY_DELAY_MS = 1_000;
const REFRESH_MARGIN_MS = 60_000;
const SLOW_DOWN_SECONDS = 5;

export interface SimklAuthState {
	readonly deviceCode: string;
	readonly userCode: string;
	readonly verificationUri: string;
	readonly verificationUriComplete: string;
	readonly expiresAt: number;
	readonly intervalSeconds: number;
}

export interface CreateSimklSyncOptions {
	readonly settings: SimklSettings;
	readonly userId: string;
	readonly storage: StorageLike | null;
	readonly fetchImpl?: typeof fetch;
	readonly baseUrl?: string;
	readonly appName?: string;
	readonly appVersion?: string;
	readonly now?: () => number;
	readonly retryDelayMs?: number;
	readonly setTimer?: (callback: () => void, delayMs: number) => unknown;
	readonly clearTimer?: (handle: unknown) => void;
}

function sleep(delayMs: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, delayMs));
}

export class SimklSync {
	readonly #config: SimklClientConfig;
	readonly #userId: string;
	readonly #storage: StorageLike | null;
	readonly #now: () => number;
	readonly #retryDelayMs: number;
	readonly #setTimer: (callback: () => void, delayMs: number) => unknown;
	readonly #clearTimer: (handle: unknown) => void;

	#session = $state<SimklSession | null>(null);
	#queue = $state.raw<SimklQueueEntry[]>([]);
	#auth = $state.raw<SimklAuthState | null>(null);
	#timer: unknown = null;
	#stopped = false;

	constructor(options: CreateSimklSyncOptions) {
		this.#userId = options.userId;
		this.#storage = options.storage;
		this.#config = {
			clientId: options.settings.clientId,
			fetchImpl: options.fetchImpl,
			baseUrl: options.baseUrl,
			appName: options.appName,
			appVersion: options.appVersion
		};
		this.#now = options.now ?? (() => Date.now());
		this.#retryDelayMs = options.retryDelayMs ?? RETRY_DELAY_MS;
		this.#setTimer =
			options.setTimer ??
			((callback, delayMs) => setTimeout(callback, delayMs) as unknown);
		this.#clearTimer =
			options.clearTimer ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));

		this.#session = readSession(this.#storage, this.#userId);
		this.#queue = readQueue(this.#storage, this.#userId);
	}

	get token(): string | null {
		return this.#session?.accessToken ?? null;
	}

	get session(): SimklSession | null {
		return this.#session;
	}

	get connected(): boolean {
		return this.#session !== null;
	}

	get queue(): readonly SimklQueueEntry[] {
		return this.#queue;
	}

	/** Vrai tant qu'une note n'est pas passée chez Simkl (ou la connexion pend). */
	get pending(): boolean {
		return this.#queue.length > 0;
	}

	get auth(): SimklAuthState | null {
		return this.#auth;
	}

	/** Au montage : rafraîchit si besoin et retente la file si connecté ; sinon rien. */
	async start(): Promise<void> {
		if (this.#stopped || !this.#session) return;
		await this.#refreshIfNeeded();
		await this.flush(RETRY_ATTEMPTS);
	}

	stop(): void {
		this.#stopped = true;
		this.#clearPoll();
	}

	/** Événement d'écriture Jellyfin réussie : met en file puis pousse. */
	async handleRating(event: RatingWrittenEvent): Promise<void> {
		if (this.#stopped || !this.#session) return;
		if (!(await this.#refreshIfNeeded())) return;

		const target = targetFromRatingEvent(event);
		if (!target) return;

		this.#queue = enqueueRating(this.#queue, {
			...target,
			itemId: event.itemId,
			rating: event.rating
		});
		this.#persist();

		await this.flush(1);
	}

	/**
	 * Pousse la file. `attempts` borne les essais : `start` en fait trois,
	 * un événement utilisateur un seul. Un échec retryable garde la file.
	 */
	async flush(attempts = 1): Promise<void> {
		if (!this.#session) return;

		for (let attempt = 0; attempt < Math.max(1, attempts); attempt += 1) {
			if (this.#queue.length === 0) return;

			let retryable = false;
			for (const entry of [...this.#queue]) {
				try {
					if (entry.rating === null) {
						await removeRating(entry, this.#session.accessToken, this.#config);
					} else {
						await pushRating(entry, entry.rating, this.#session.accessToken, this.#config);
					}
					this.#drop(entry);
				} catch (error) {
					if (error instanceof SimklError && error.kind === 'auth') {
						// Jeton invalide : la file reste, l'utilisateur devra se reconnecter.
						this.#clearSession();
						return;
					}
					if (error instanceof SimklError && error.kind === 'permanent') {
						// ID refusé : inutile de boucler, on abandonne cette entrée.
						this.#drop(entry);
						continue;
					}
					retryable = true;
					break;
				}
			}

			if (!retryable || attempt === attempts - 1) return;
			if (this.#retryDelayMs > 0) await sleep(this.#retryDelayMs);
		}
	}

	/** Démarre le device flow et planifie le premier poll. */
	async beginDeviceAuth(): Promise<void> {
		if (this.#stopped || this.#auth || this.#session) return;

		try {
			const code = await requestDeviceCode(this.#config);
			this.#auth = {
				deviceCode: code.deviceCode,
				userCode: code.userCode,
				verificationUri: code.verificationUri,
				verificationUriComplete: code.verificationUriComplete,
				expiresAt: this.#now() + code.expiresIn * 1_000,
				intervalSeconds: code.interval
			};
			this.#schedulePoll(code.interval);
		} catch {
			// Réseau ou config : l'indicateur reste muet, un prochain montage réessaie.
			this.#auth = null;
		}
	}

	/** Un poll (testé directement ; le composant le planifie). */
	async pollNow(): Promise<DevicePollResult | null> {
		const auth = this.#auth;
		if (!auth || this.#stopped) return null;

		if (this.#now() >= auth.expiresAt) {
			this.#auth = null;
			return { status: 'expired' };
		}

		let result: DevicePollResult;
		try {
			result = await pollDeviceToken(auth.deviceCode, this.#config);
		} catch (error) {
			if (error instanceof SimklError && error.kind === 'auth') {
				// `invalid_client` : aucun poll ne réparera l'inscription.
				this.#auth = null;
				return { status: 'expired' };
			}
			this.#schedulePoll(auth.intervalSeconds);
			return { status: 'pending' };
		}

		if (result.status === 'ok') {
			this.#setSession(result.grant);
			this.#auth = null;
			await this.flush(RETRY_ATTEMPTS);
		} else if (result.status === 'expired') {
			this.#auth = null;
		} else if (result.status === 'slow_down') {
			this.#auth = { ...auth, intervalSeconds: auth.intervalSeconds + SLOW_DOWN_SECONDS };
			this.#schedulePoll(this.#auth.intervalSeconds);
		} else {
			this.#schedulePoll(auth.intervalSeconds);
		}

		return result;
	}

	/** Annule le code en cours (l'utilisateur ferme le dialogue). */
	cancelDeviceAuth(): void {
		this.#auth = null;
		this.#clearPoll();
	}

	/** Déconnexion explicite : révoque au mieux, efface la session, garde la file. */
	disconnect(): void {
		const token = this.#session?.accessToken;
		this.#clearSession();
		this.#auth = null;
		this.#clearPoll();
		if (token) void revokeToken(token, this.#config);
	}

	#schedulePoll(intervalSeconds: number): void {
		this.#clearPoll();
		const delay = Math.max(1, intervalSeconds) * 1_000;
		this.#timer = this.#setTimer(() => {
			this.#timer = null;
			void this.pollNow();
		}, delay);
	}

	#clearPoll(): void {
		if (this.#timer === null) return;
		this.#clearTimer(this.#timer);
		this.#timer = null;
	}

	#setSession(grant: TokenGrant): void {
		this.#session = {
			accessToken: grant.accessToken,
			refreshToken: grant.refreshToken,
			expiresAt: grant.expiresIn > 0 ? this.#now() + grant.expiresIn * 1_000 : 0
		};
		writeSession(this.#storage, this.#userId, this.#session);
	}

	#clearSession(): void {
		this.#session = null;
		writeSession(this.#storage, this.#userId, null);
	}

	/**
	 * Rafraîchit le jeton d'accès s'il expire bientôt. Rend `false` seulement
	 * quand la session est morte (erreur d'authentification) ; une panne
	 * réseau laisse la session et la note sera mise en file puis retentée.
	 */
	async #refreshIfNeeded(): Promise<boolean> {
		const session = this.#session;
		if (!session) return false;
		if (session.expiresAt === 0) return true;
		if (session.expiresAt - this.#now() > REFRESH_MARGIN_MS) return true;

		try {
			this.#setSession(await refreshTokens(session.refreshToken, this.#config));
			return true;
		} catch (error) {
			if (error instanceof SimklError && error.kind === 'auth') {
				this.#clearSession();
				return false;
			}
			return true;
		}
	}

	#drop(entry: SimklQueueEntry): void {
		this.#queue = this.#queue.filter((candidate) => candidate.itemId !== entry.itemId);
		this.#persist();
	}

	#persist(): void {
		writeQueue(this.#storage, this.#userId, this.#queue);
	}
}

export function createSimklSync(options: CreateSimklSyncOptions): SimklSync {
	return new SimklSync(options);
}

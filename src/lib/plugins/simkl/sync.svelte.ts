/**
 * Logique du plugin Simkl : PIN flow, file locale et push des notes.
 *
 * La note Jellyfin est la source de vérité : ce module ne l'écrit jamais et ne
 * l'annule jamais. Un échec Simkl (429, 500, réseau) laisse l'entrée en file ;
 * elle sera retentée au prochain montage, avec un nombre d'essais borné.
 *
 * Aucun « vu »/scrobble n'est envoyé : seules les notes (ADR-0017).
 */
import type { StorageLike } from '../../connection/index.js';
import type { RatingWrittenEvent } from '../events.js';
import {
	type PinPollResult,
	SimklError,
	pollPin,
	pushRating,
	removeRating,
	requestPin,
	type SimklClientConfig
} from './api.js';
import {
	enqueueRating,
	readQueue,
	readToken,
	type SimklQueueEntry,
	type SimklSettings,
	targetFromRatingEvent,
	writeQueue,
	writeToken
} from './model.js';

const RETRY_ATTEMPTS = 3;
const RETRY_DELAY_MS = 1_000;

export interface SimklPinState {
	readonly userCode: string;
	readonly verificationUri: string;
	readonly expiresAt: number;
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

	#token = $state<string | null>(null);
	#queue = $state.raw<SimklQueueEntry[]>([]);
	#pin = $state.raw<SimklPinState | null>(null);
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

		this.#token = readToken(this.#storage, this.#userId);
		this.#queue = readQueue(this.#storage, this.#userId);
	}

	get token(): string | null {
		return this.#token;
	}

	get queue(): readonly SimklQueueEntry[] {
		return this.#queue;
	}

	/** Vrai tant qu'une note n'est pas passée chez Simkl (ou la connexion pend). */
	get pending(): boolean {
		return this.#queue.length > 0;
	}

	get pin(): SimklPinState | null {
		return this.#pin;
	}

	/** Au montage : retente la file si l'utilisateur est connecté ; sinon rien. */
	async start(): Promise<void> {
		if (this.#stopped || !this.#token) return;
		await this.flush(RETRY_ATTEMPTS);
	}

	stop(): void {
		this.#stopped = true;
		if (this.#timer !== null) {
			this.#clearTimer(this.#timer);
			this.#timer = null;
		}
	}

	/** Événement d'écriture Jellyfin réussie : met en file puis pousse. */
	async handleRating(event: RatingWrittenEvent): Promise<void> {
		if (this.#stopped || !this.#token) return;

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
		if (!this.#token) return;

		for (let attempt = 0; attempt < Math.max(1, attempts); attempt += 1) {
			if (this.#queue.length === 0) return;

			let retryable = false;
			for (const entry of [...this.#queue]) {
				try {
					if (entry.rating === null) {
						await removeRating(entry, this.#token, this.#config);
					} else {
						await pushRating(entry, entry.rating, this.#token, this.#config);
					}
					this.#drop(entry);
				} catch (error) {
					if (error instanceof SimklError && error.kind === 'auth') {
						// Token invalide : la file reste, l'utilisateur devra se reconnecter.
						this.#setToken(null);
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

	/** Démarre le PIN flow et planifie le premier poll. */
	async beginPin(): Promise<void> {
		if (this.#stopped || this.#pin || this.#token) return;

		try {
			const pin = await requestPin(this.#config);
			this.#pin = {
				userCode: pin.userCode,
				verificationUri: pin.verificationUri,
				expiresAt: this.#now() + pin.expiresIn * 1_000
			};
			this.#schedulePoll(pin.interval);
		} catch {
			// Réseau ou config : l'indicateur reste muet, un prochain montage réessaie.
			this.#pin = null;
		}
	}

	/** Un poll (testé directement ; le composant le planifie). */
	async pollNow(): Promise<PinPollResult | null> {
		const pin = this.#pin;
		if (!pin || this.#stopped) return null;

		if (this.#now() >= pin.expiresAt) {
			this.#pin = null;
			return { status: 'expired' };
		}

		let result: PinPollResult;
		try {
			result = await pollPin(pin.userCode, this.#config);
		} catch {
			this.#schedulePoll(5);
			return { status: 'pending' };
		}

		if (result.status === 'ok') {
			this.#setToken(result.token);
			this.#pin = null;
			await this.flush(RETRY_ATTEMPTS);
		} else if (result.status === 'expired') {
			this.#pin = null;
		} else {
			this.#schedulePoll(5);
		}

		return result;
	}

	/** Annule le PIN en cours (l'utilisateur ferme le dialogue). */
	cancelPin(): void {
		this.#pin = null;
		if (this.#timer !== null) {
			this.#clearTimer(this.#timer);
			this.#timer = null;
		}
	}

	/** Déconnexion explicite : le token disparaît, la file reste inerte. */
	disconnect(): void {
		this.#setToken(null);
		this.#pin = null;
		if (this.#timer !== null) {
			this.#clearTimer(this.#timer);
			this.#timer = null;
		}
	}

	#schedulePoll(intervalSeconds: number): void {
		if (this.#timer !== null) this.#clearTimer(this.#timer);
		const delay = Math.max(1, intervalSeconds) * 1_000;
		this.#timer = this.#setTimer(() => {
			this.#timer = null;
			void this.pollNow();
		}, delay);
	}

	#setToken(token: string | null): void {
		this.#token = token;
		writeToken(this.#storage, this.#userId, token);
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

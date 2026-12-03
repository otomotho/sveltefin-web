import {
	isApiError,
	type ApiRequestError,
	type AuthenticationResult,
	type JellyfinApiClient
} from '#lib/api/index.js';

import { isCompleteCode, normalizeCode } from './code.js';

/**
 * Intervalle de polling de la référence : `authenticateQuickConnect` relance
 * `GET /QuickConnect/Connect` toutes les 5 s (`setInterval(…, 5000)`).
 */
export const QUICK_CONNECT_POLL_INTERVAL_MS = 5_000;

/**
 * Durée de vie d'une demande côté serveur : `QuickConnectManager` retire les
 * requêtes de plus de 10 minutes (`Timeout = 10`). Le client s'arrête au même
 * moment au lieu d'attendre le 404, pour ne jamais poller au-delà du code.
 */
export const QUICK_CONNECT_CODE_LIFETIME_MS = 10 * 60_000;

/**
 * Échecs de polling consécutifs tolérés avant d'abandonner. Sur un 5xx isolé on
 * réessaie ; au-delà, la boucle serait infinie (le défaut de la référence).
 */
export const QUICK_CONNECT_MAX_POLL_FAILURES = 3;

export type QuickConnectPhase =
	| 'idle'
	| 'initiating'
	| 'waiting'
	| 'authenticating'
	| 'success'
	| 'expired'
	| 'refused'
	| 'disabled'
	| 'error'
	| 'cancelled';

export type QuickConnectFailure = 'unavailable' | 'network' | 'unknown';

export interface QuickConnectScheduler {
	set(callback: () => void, delayMs: number): unknown;
	clear(handle: unknown): void;
}

export const defaultQuickConnectScheduler: QuickConnectScheduler = {
	set(callback, delayMs) {
		return setTimeout(callback, delayMs);
	},
	clear(handle) {
		if (handle !== undefined) clearTimeout(handle as ReturnType<typeof setTimeout>);
	}
};

export interface QuickConnectStoreOptions {
	/** Client sans jeton : l'initiation n'en demande pas. */
	readonly client: JellyfinApiClient | null;
	/** Appelé une fois l'échange réussi ; l'écran y ouvre la session et redirige. */
	readonly onApproved?: (result: AuthenticationResult) => void | Promise<void>;
	readonly scheduler?: QuickConnectScheduler;
	readonly now?: () => number;
	readonly pollIntervalMs?: number;
	readonly lifetimeMs?: number;
	readonly maxPollFailures?: number;
}

/**
 * Machine d'état de la connexion rapide (issue #52).
 *
 * ```
 * idle ─start─▶ initiating ─200─▶ waiting ─┬─ Authenticated ─▶ authenticating ─▶ success
 *                       │                  ├─ 404 ───────────▶ expired
 *                       ├─401─▶ disabled   ├─ 401 ───────────▶ disabled
 *                       └─réseau─▶ error   └─ 5xx ×3 ────────▶ error
 * ```
 *
 * Le polling est borné deux fois : par l'intervalle (5 s) et par la durée de
 * vie du code (10 min), plus un plafond d'échecs consécutifs. Aucune promesse
 * ni timer ne survit à `dispose()`.
 */
export class QuickConnectStore {
	readonly #client: JellyfinApiClient | null;
	readonly #onApproved: ((result: AuthenticationResult) => void | Promise<void>) | undefined;
	readonly #scheduler: QuickConnectScheduler;
	readonly #now: () => number;
	readonly #pollIntervalMs: number;
	readonly #lifetimeMs: number;
	readonly #maxPollFailures: number;

	#phase = $state.raw<QuickConnectPhase>('idle');
	#code = $state.raw<string | null>(null);
	#failure = $state.raw<QuickConnectFailure | null>(null);

	#secret: string | null = null;
	#deadline = 0;
	#timer: unknown = null;
	#failures = 0;
	#request: AbortController | null = null;
	#disposed = false;

	constructor(options: QuickConnectStoreOptions) {
		this.#client = options.client;
		this.#onApproved = options.onApproved;
		this.#scheduler = options.scheduler ?? defaultQuickConnectScheduler;
		this.#now = options.now ?? Date.now;
		this.#pollIntervalMs = options.pollIntervalMs ?? QUICK_CONNECT_POLL_INTERVAL_MS;
		this.#lifetimeMs = options.lifetimeMs ?? QUICK_CONNECT_CODE_LIFETIME_MS;
		this.#maxPollFailures = options.maxPollFailures ?? QUICK_CONNECT_MAX_POLL_FAILURES;
	}

	get phase(): QuickConnectPhase {
		return this.#phase;
	}

	/** Code à six chiffres, affiché une fois l'initiation réussie. */
	get code(): string | null {
		return this.#code;
	}

	/** Précision de l'état `error` (serveur absent, réseau, réponse inattendue). */
	get failure(): QuickConnectFailure | null {
		return this.#failure;
	}

	/** Initie une demande. Sans effet si une demande est déjà en cours. */
	async start(): Promise<void> {
		if (
			this.#phase === 'initiating' ||
			this.#phase === 'waiting' ||
			this.#phase === 'authenticating' ||
			this.#phase === 'success'
		) {
			return;
		}

		this.#clearTimer();
		this.#request?.abort();
		this.#disposed = false;
		this.#failures = 0;
		this.#code = null;
		this.#secret = null;
		this.#failure = null;

		const client = this.#client;
		if (!client) {
			this.#fail('unavailable');
			return;
		}

		const request = new AbortController();
		this.#request = request;
		this.#phase = 'initiating';

		try {
			const result = await client.initiateQuickConnect({ signal: request.signal });
			if (this.#stale(request.signal)) return;

			const code = normalizeCode(result.Code ?? '');
			if (!isCompleteCode(code) || !result.Secret) {
				this.#fail('unknown');
				return;
			}

			this.#secret = result.Secret;
			this.#code = code;
			this.#deadline = this.#now() + this.#lifetimeMs;
			this.#phase = 'waiting';
			this.#schedulePoll();
		} catch (caught) {
			if (this.#stale(request.signal)) return;
			this.#failFromInitiate(caught);
		}
	}

	/** Abandonne la demande en cours et rend la main à l'écran. */
	cancel(): void {
		this.#clearTimer();
		this.#request?.abort();
		this.#phase = 'cancelled';
	}

	/** Démontage : plus aucun timer, plus aucune requête, plus aucun état publié. */
	dispose(): void {
		this.#disposed = true;
		this.#clearTimer();
		this.#request?.abort();
	}

	#stale(signal: AbortSignal): boolean {
		return this.#disposed || signal.aborted;
	}

	#schedulePoll(): void {
		this.#clearTimer();
		this.#timer = this.#scheduler.set(() => {
			this.#timer = null;
			void this.#poll();
		}, this.#pollIntervalMs);
	}

	#clearTimer(): void {
		if (this.#timer === null) return;
		this.#scheduler.clear(this.#timer);
		this.#timer = null;
	}

	async #poll(): Promise<void> {
		if (this.#disposed || this.#phase !== 'waiting') return;

		const client = this.#client;
		const secret = this.#secret;
		const signal = this.#request?.signal;
		if (!client || !secret || !signal) return;

		if (this.#now() >= this.#deadline) {
			this.#phase = 'expired';
			return;
		}

		try {
			const state = await client.getQuickConnectState(secret, { signal });
			if (this.#stale(signal)) return;

			this.#failures = 0;

			if (state.Authenticated === true) {
				await this.#exchange(client, secret, signal);
				return;
			}

			this.#schedulePoll();
		} catch (caught) {
			if (this.#stale(signal)) return;
			this.#handlePollError(caught);
		}
	}

	async #exchange(
		client: JellyfinApiClient,
		secret: string,
		signal: AbortSignal
	): Promise<void> {
		this.#clearTimer();
		this.#phase = 'authenticating';

		let result: AuthenticationResult;
		try {
			result = await client.authenticateWithQuickConnect(secret, { signal });
		} catch (caught) {
			if (this.#stale(signal)) return;
			this.#handleExchangeError(caught);
			return;
		}

		if (this.#stale(signal)) return;
		if (!result.AccessToken) {
			this.#fail('unknown');
			return;
		}

		try {
			await this.#onApproved?.(result);
		} catch {
			if (this.#stale(signal)) return;
			this.#fail('unknown');
			return;
		}

		if (this.#stale(signal)) return;
		this.#phase = 'success';
	}

	#handlePollError(caught: unknown): void {
		if (!isApiError(caught)) {
			this.#fail('unknown');
			return;
		}

		const error = caught as ApiRequestError;
		if (error.kind === 'aborted') return;
		if (error.kind === 'notFound') {
			this.#phase = 'expired';
			return;
		}
		if (error.kind === 'unauthorized') {
			this.#phase = 'disabled';
			return;
		}

		this.#failures += 1;
		if (this.#failures >= this.#maxPollFailures) {
			this.#fail('network');
			return;
		}

		this.#schedulePoll();
	}

	#handleExchangeError(caught: unknown): void {
		if (!isApiError(caught)) {
			this.#fail('unknown');
			return;
		}

		const error = caught as ApiRequestError;
		if (error.kind === 'aborted') return;
		if (error.kind === 'notFound') {
			this.#phase = 'expired';
			return;
		}
		if (error.status === 403) {
			this.#phase = 'refused';
			return;
		}
		if (error.kind === 'unauthorized' || error.status === 401) {
			this.#phase = 'disabled';
			return;
		}

		this.#fail('network');
	}

	#failFromInitiate(caught: unknown): void {
		if (isApiError(caught) && (caught as ApiRequestError).kind === 'unauthorized') {
			this.#phase = 'disabled';
			return;
		}

		this.#fail('network');
	}

	#fail(failure: QuickConnectFailure): void {
		this.#clearTimer();
		this.#failure = failure;
		this.#phase = 'error';
	}
}

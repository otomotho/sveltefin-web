/**
 * Sessions live de l'accueil du dashboard (issue 155).
 *
 * La référence reçoit les sessions par WebSocket
 * (`OutboundWebSocketMessageType.Sessions`) en complément de
 * `getSessions({ activeWithinSeconds: 960 })`. La couche admin Svelte n'a pas
 * de canal temps réel : le rafraîchissement est un polling borné, **une seule
 * minuterie à la fois**, arrêtée au démontage de l'accueil. Le code reprend
 * l'implémentation retirée de #55 (`89b813a`) en l'adaptant au widget.
 *
 * Invariants :
 * - un seul timer à la fois, jamais deux requêtes en parallèle ;
 * - `destroy()` annule le timer et les requêtes en cours ;
 * - une réponse obsolète ne remplace jamais l'état courant (générations) ;
 * - une action réussie recharge la liste, comme l'invalidation de la référence.
 */
import type { JellyfinApiClient } from '#lib/api/index.js';
import type { SessionApiGetSessionsRequest } from '#lib/api/index.js';

import { SESSION_MESSAGE_TIMEOUT_MS, buildLiveSessions, type LiveSession } from './model.js';

/** Cadence du polling : 5 s, borne raisonnable sans WebSocket admin. */
export const SESSIONS_POLL_INTERVAL_MS = 5_000;

/** Fenêtre demandée au serveur, identique à `useLiveSessions` de la référence. */
export const SESSIONS_ACTIVE_WITHIN_SECONDS = 960;

export interface LiveSessionsTimer {
	set(callback: () => void, delayMs: number): unknown;
	clear(handle: unknown): void;
}

const defaultTimer: LiveSessionsTimer = {
	set(callback, delayMs) {
		return globalThis.setTimeout(callback, delayMs);
	},
	clear(handle) {
		globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>);
	}
};

export type LiveSessionsApi = Pick<
	JellyfinApiClient,
	'getSessions' | 'sendSessionMessage' | 'stopSession'
>;

export type LiveSessionsStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'error';

export interface CreateLiveSessionsStoreOptions {
	readonly client?: LiveSessionsApi | null;
	readonly timer?: LiveSessionsTimer;
	readonly pollMs?: number;
	/** Horloge injectable en test ; `Date.now` sinon. */
	readonly now?: () => number;
}

function isAbortError(error: unknown): boolean {
	if (typeof error !== 'object' || error === null) return false;
	return (error as { kind?: unknown }).kind === 'aborted';
}

export class LiveSessionsStore {
	readonly #client: LiveSessionsApi | null;
	readonly #timer: LiveSessionsTimer;
	readonly #pollMs: number;
	readonly #now: () => number;
	readonly #controller = new AbortController();

	#status = $state.raw<LiveSessionsStatus>('idle');
	#sessions = $state.raw<readonly LiveSession[]>([]);
	#error = $state.raw<unknown>(null);
	#actionError = $state.raw<unknown>(null);
	#busyId = $state.raw<string | null>(null);
	#pollHandle: unknown = null;
	#generation = 0;
	#destroyed = false;

	constructor(options: CreateLiveSessionsStoreOptions = {}) {
		this.#client = options.client ?? null;
		this.#timer = options.timer ?? defaultTimer;
		this.#pollMs = options.pollMs ?? SESSIONS_POLL_INTERVAL_MS;
		this.#now = options.now ?? Date.now;
	}

	get status(): LiveSessionsStatus {
		return this.#status;
	}

	get sessions(): readonly LiveSession[] {
		return this.#sessions;
	}

	get error(): unknown {
		return this.#error;
	}

	get actionError(): unknown {
		return this.#actionError;
	}

	/** Session dont une action est en cours, `null` sinon. */
	get busyId(): string | null {
		return this.#busyId;
	}

	/** Vrai quand un timer de polling est armé. */
	get polling(): boolean {
		return this.#pollHandle !== null;
	}

	async load(): Promise<void> {
		await this.#fetch(true);
	}

	async refresh(): Promise<void> {
		await this.#fetch(false);
	}

	async sendMessage(sessionId: string, text: string): Promise<boolean> {
		const message = text.trim();
		const client = this.#client;
		if (!client || !sessionId || message.length === 0) return false;
		if (this.#busyId !== null) return false;

		return this.#act(sessionId, () =>
			client.sendSessionMessage(sessionId, {
				Text: message,
				TimeoutMs: SESSION_MESSAGE_TIMEOUT_MS
			})
		);
	}

	async stopSession(sessionId: string): Promise<boolean> {
		const client = this.#client;
		if (!client || !sessionId) return false;
		if (this.#busyId !== null) return false;

		return this.#act(sessionId, () => client.stopSession(sessionId));
	}

	destroy(): void {
		this.#destroyed = true;
		this.#controller.abort();
		this.#clearPoll();
	}

	async #act(sessionId: string, action: () => Promise<void>): Promise<boolean> {
		this.#busyId = sessionId;
		this.#actionError = null;

		try {
			await action();
			await this.#fetch(false);
			return true;
		} catch (caught) {
			if (!isAbortError(caught)) this.#actionError = caught;
			return false;
		} finally {
			this.#busyId = null;
		}
	}

	async #fetch(showLoading: boolean): Promise<void> {
		if (!this.#client || this.#destroyed) return;

		const generation = (this.#generation += 1);
		if (showLoading) this.#status = 'loading';

		const params: SessionApiGetSessionsRequest = {
			activeWithinSeconds: SESSIONS_ACTIVE_WITHIN_SECONDS
		};

		try {
			const sessions = await this.#client.getSessions(params, {
				signal: this.#controller.signal
			});
			if (generation !== this.#generation || this.#destroyed) return;

			this.#sessions = buildLiveSessions(sessions, this.#now());
			this.#error = null;
			this.#status = this.#sessions.length > 0 ? 'ready' : 'empty';
		} catch (caught) {
			if (isAbortError(caught) || this.#destroyed) return;
			if (generation !== this.#generation) return;

			this.#error = caught;
			if (this.#sessions.length === 0) this.#status = 'error';
			this.#clearPoll();
			return;
		}

		this.#schedulePoll();
	}

	#schedulePoll(): void {
		if (this.#destroyed) return;
		if (this.#pollHandle !== null) return;

		this.#pollHandle = this.#timer.set(() => {
			this.#pollHandle = null;
			void this.#fetch(false);
		}, this.#pollMs);
	}

	#clearPoll(): void {
		if (this.#pollHandle === null) return;
		this.#timer.clear(this.#pollHandle);
		this.#pollHandle = null;
	}
}

export function createLiveSessionsStore(
	options: CreateLiveSessionsStoreOptions = {}
): LiveSessionsStore {
	return new LiveSessionsStore(options);
}

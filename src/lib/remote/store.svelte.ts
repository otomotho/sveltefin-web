/**
 * État de la télécommande distante (issue 216) : polling de `GET /Sessions`, choix
 * de la session pilotée et envoi des commandes.
 *
 * Invariants :
 * - **aucun état optimiste** : après chaque commande, l'état affiché est
 *   rechargé depuis le serveur ; une commande refusée laisse l'affichage tel
 *   que le serveur le décrit ;
 * - un seul timer de polling à la fois, arrêté quand le panneau se replie ou
 *   quand le composant est détruit ;
 * - une réponse obsolète ne remplace jamais l'état courant (générations) ;
 * - la sélection reste stable tant que la session existe ; elle retombe sur la
 *   première cible disponible sinon.
 */
import type { GeneralCommand, JellyfinApiClient, MessageCommand } from '#lib/api/index.js';
import type { SessionApiGetSessionsRequest } from '#lib/api/index.js';

import {
	REMOTE_MESSAGE_TIMEOUT_MS,
	buildRemoteTargets,
	resolveTarget,
	type RemoteTarget
} from './model.js';

/** Cadence de rafraîchissement : même borne que les sessions du dashboard. */
export const REMOTE_POLL_INTERVAL_MS = 5_000;

/** Fenêtre demandée au serveur, identique à `useLiveSessions` de la référence. */
export const REMOTE_ACTIVE_WITHIN_SECONDS = 960;

export type RemoteControlApi = Pick<
	JellyfinApiClient,
	'getSessions' | 'sendSessionMessage' | 'sendCommand' | 'sendPlayStateCommand'
>;

export interface RemoteTimer {
	set(callback: () => void, delayMs: number): unknown;
	clear(handle: unknown): void;
}

const defaultTimer: RemoteTimer = {
	set(callback, delayMs) {
		return globalThis.setTimeout(callback, delayMs);
	},
	clear(handle) {
		globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>);
	}
};

export type RemoteStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'error';

export interface CreateRemoteControlStoreOptions {
	readonly client?: RemoteControlApi | null;
	readonly ownDeviceId?: string | null;
	readonly timer?: RemoteTimer;
	readonly pollMs?: number;
}

function isAbortError(error: unknown): boolean {
	if (typeof error !== 'object' || error === null) return false;
	return (error as { kind?: unknown }).kind === 'aborted';
}

export class RemoteControlStore {
	readonly #client: RemoteControlApi | null;
	readonly #ownDeviceId: string | null;
	readonly #timer: RemoteTimer;
	readonly #pollMs: number;
	readonly #controller = new AbortController();

	#status = $state.raw<RemoteStatus>('idle');
	#targets = $state.raw<readonly RemoteTarget[]>([]);
	#selectedId = $state<string | null>(null);
	#error = $state.raw<unknown>(null);
	#actionError = $state.raw<unknown>(null);
	#busy = $state.raw<boolean>(false);
	#active = false;
	#pollHandle: unknown = null;
	#generation = 0;
	#destroyed = false;

	constructor(options: CreateRemoteControlStoreOptions = {}) {
		this.#client = options.client ?? null;
		this.#ownDeviceId = options.ownDeviceId ?? null;
		this.#timer = options.timer ?? defaultTimer;
		this.#pollMs = options.pollMs ?? REMOTE_POLL_INTERVAL_MS;
	}

	get status(): RemoteStatus {
		return this.#status;
	}

	get targets(): readonly RemoteTarget[] {
		return this.#targets;
	}

	get error(): unknown {
		return this.#error;
	}

	get actionError(): unknown {
		return this.#actionError;
	}

	get busy(): boolean {
		return this.#busy;
	}

	/** Vrai quand le panneau est ouvert (polling armé). */
	get active(): boolean {
		return this.#active;
	}

	get selectedId(): string | null {
		return this.#selectedId;
	}

	get selected(): RemoteTarget | null {
		return resolveTarget(this.#targets, this.#selectedId);
	}

	/** Ouvre le panneau : charge puis entretient la liste des sessions. */
	start(): void {
		if (this.#destroyed || this.#active) return;
		this.#active = true;
		void this.refresh();
	}

	/** Replie le panneau : plus aucun appel périodique. La dernière liste reste. */
	stop(): void {
		this.#active = false;
		this.#clearPoll();
	}

	destroy(): void {
		this.#destroyed = true;
		this.#active = false;
		this.#controller.abort();
		this.#clearPoll();
	}

	select(sessionId: string): void {
		if (this.#targets.some((target) => target.id === sessionId)) {
			this.#selectedId = sessionId;
		}
	}

	async refresh(): Promise<void> {
		if (!this.#client || this.#destroyed) return;

		const generation = (this.#generation += 1);
		if (this.#targets.length === 0) this.#status = 'loading';

		const params: SessionApiGetSessionsRequest = {
			activeWithinSeconds: REMOTE_ACTIVE_WITHIN_SECONDS
		};

		try {
			const sessions = await this.#client.getSessions(params, {
				signal: this.#controller.signal
			});
			if (generation !== this.#generation || this.#destroyed) return;

			this.#apply(buildRemoteTargets(sessions, this.#ownDeviceId));
			this.#error = null;
			this.#status = this.#targets.length > 0 ? 'ready' : 'empty';
		} catch (caught) {
			if (isAbortError(caught) || this.#destroyed) return;
			if (generation !== this.#generation) return;

			this.#error = caught;
			if (this.#targets.length === 0) this.#status = 'error';
			this.#clearPoll();
			return;
		}

		this.#schedulePoll();
	}

	/** Pause/reprise selon ce que le serveur dit, jamais selon un toggle local. */
	async togglePlayPause(): Promise<boolean> {
		const target = this.selected;
		if (!target?.hasMedia) return false;

		return this.#act((client) =>
			client.sendPlayStateCommand(target.id, target.paused ? 'Unpause' : 'Pause')
		);
	}

	async stopPlayback(): Promise<boolean> {
		const target = this.selected;
		if (!target?.hasMedia) return false;

		return this.#act((client) => client.sendPlayStateCommand(target.id, 'Stop'));
	}

	async nextTrack(): Promise<boolean> {
		const target = this.selected;
		if (!target?.hasMedia) return false;

		return this.#act((client) => client.sendPlayStateCommand(target.id, 'NextTrack'));
	}

	async previousTrack(): Promise<boolean> {
		const target = this.selected;
		if (!target?.hasMedia) return false;

		return this.#act((client) => client.sendPlayStateCommand(target.id, 'PreviousTrack'));
	}

	async seekTo(positionTicks: number): Promise<boolean> {
		const target = this.selected;
		if (!target?.canSeek || !Number.isFinite(positionTicks)) return false;

		return this.#act((client) =>
			client.sendPlayStateCommand(target.id, 'Seek', {
				seekPositionTicks: Math.round(positionTicks)
			})
		);
	}

	/** Commande de navigation (`MoveUp`, `Select`, `Back`…). */
	async navigate(command: NonNullable<GeneralCommand['Name']>): Promise<boolean> {
		const target = this.selected;
		if (!target) return false;

		return this.#act((client) => client.sendCommand(target.id, { Name: command }));
	}

	/** `DisplayMessage` : titre + texte affichés sur la session pilotée. */
	async sendMessage(header: string, text: string): Promise<boolean> {
		const target = this.selected;
		const message = text.trim();
		if (!target || message.length === 0) return false;

		const command: MessageCommand = {
			Header: header.trim() || undefined,
			Text: message,
			TimeoutMs: REMOTE_MESSAGE_TIMEOUT_MS
		};

		return this.#act((client) => client.sendSessionMessage(target.id, command));
	}

	/** `SendString` : texte saisi dans le champ de la session pilotée. */
	async sendText(text: string): Promise<boolean> {
		const target = this.selected;
		const value = text.trim();
		if (!target || value.length === 0) return false;

		return this.#act((client) =>
			client.sendCommand(target.id, {
				Name: 'SendString',
				Arguments: { String: value }
			})
		);
	}

	#apply(targets: readonly RemoteTarget[]): void {
		this.#targets = targets;

		const selected = resolveTarget(targets, this.#selectedId);
		this.#selectedId = selected?.id ?? null;
	}

	async #act(action: (client: RemoteControlApi) => Promise<void>): Promise<boolean> {
		const client = this.#client;
		if (!client || this.#destroyed || this.#busy) return false;

		this.#busy = true;
		this.#actionError = null;

		try {
			await action(client);
			// La vérité vient du serveur : on relit son état, sans bascule locale.
			await this.refresh();
			return true;
		} catch (caught) {
			if (!isAbortError(caught)) this.#actionError = caught;
			return false;
		} finally {
			this.#busy = false;
		}
	}

	#schedulePoll(): void {
		if (this.#destroyed || !this.#active) return;
		if (this.#pollHandle !== null) return;

		this.#pollHandle = this.#timer.set(() => {
			this.#pollHandle = null;
			void this.refresh();
		}, this.#pollMs);
	}

	#clearPoll(): void {
		if (this.#pollHandle === null) return;
		this.#timer.clear(this.#pollHandle);
		this.#pollHandle = null;
	}
}

export function createRemoteControlStore(
	options: CreateRemoteControlStoreOptions = {}
): RemoteControlStore {
	return new RemoteControlStore(options);
}

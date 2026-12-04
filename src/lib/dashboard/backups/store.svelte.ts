/**
 * État de l'écran `#/dashboard/backups` (#66).
 *
 * Invariants :
 * - une action en cours bloque les autres (`creating`) et la liste reste lisible ;
 * - après une création, la liste est relue : le serveur est la vérité, la nouvelle
 *   archive apparaît même si le POST a échoué côté client après création ;
 * - une restauration redémarre le serveur : on sonde `GET /System/Info/Public` au
 *   rythme de la référence (`setInterval` 45 s) jusqu'à ce qu'il réponde, puis on
 *   passe en succès ; `destroy()` annule la sonde et les requêtes en cours ;
 * - une réponse obsolète ne remplace jamais l'état courant (générations).
 */
import type {
	BackupManifestDto,
	BackupOptionsDto,
	JellyfinApiClient,
	TaskInfo
} from '#lib/api/index.js';

import { activeTasks, sortBackups } from './model.js';

export type BackupsApi = Pick<
	JellyfinApiClient,
	'listBackups' | 'createBackup' | 'startRestoreBackup' | 'getScheduledTasks' | 'getPublicSystemInfo'
>;

export type BackupsStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'error';

export type RestorePhase = 'idle' | 'starting' | 'waiting' | 'success' | 'error';

export interface BackupsActionResult {
	readonly ok: boolean;
}

export interface BackupsTimer {
	set(callback: () => void, delayMs: number): unknown;
	clear(handle: unknown): void;
}

/** Rythme du contrôle « serveur revenu » de la référence (`useEffect`, 45 s). */
export const RESTORE_POLL_INTERVAL_MS = 45_000;

const defaultTimer: BackupsTimer = {
	set(callback, delayMs) {
		return globalThis.setTimeout(callback, delayMs);
	},
	clear(handle) {
		globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>);
	}
};

export interface CreateBackupsStoreOptions {
	readonly client?: BackupsApi | null;
	readonly timer?: BackupsTimer;
	readonly pollMs?: number;
}

function isAbortError(error: unknown): boolean {
	if (typeof error !== 'object' || error === null) return false;
	return (error as { kind?: unknown }).kind === 'aborted';
}

export class BackupsStore {
	readonly #client: BackupsApi | null;
	readonly #timer: BackupsTimer;
	readonly #pollMs: number;
	readonly #controller = new AbortController();

	#status = $state.raw<BackupsStatus>('idle');
	#backups = $state.raw<readonly BackupManifestDto[]>([]);
	#tasks = $state.raw<readonly TaskInfo[]>([]);
	#error = $state.raw<unknown>(null);
	#actionError = $state.raw<unknown>(null);
	#creating = $state(false);
	#restorePhase = $state.raw<RestorePhase>('idle');
	#pollHandle: unknown = null;
	#generation = 0;
	#destroyed = false;

	constructor(options: CreateBackupsStoreOptions = {}) {
		this.#client = options.client ?? null;
		this.#timer = options.timer ?? defaultTimer;
		this.#pollMs = options.pollMs ?? RESTORE_POLL_INTERVAL_MS;
	}

	get status(): BackupsStatus {
		return this.#status;
	}

	get backups(): readonly BackupManifestDto[] {
		return this.#backups;
	}

	get error(): unknown {
		return this.#error;
	}

	get actionError(): unknown {
		return this.#actionError;
	}

	get creating(): boolean {
		return this.#creating;
	}

	get restorePhase(): RestorePhase {
		return this.#restorePhase;
	}

	/** Tâches planifiées actives : la création demande alors une confirmation. */
	get runningTasks(): readonly TaskInfo[] {
		return activeTasks(this.#tasks);
	}

	async load(): Promise<void> {
		const client = this.#client;
		if (!client) {
			this.#error = new Error('Aucun client API disponible.');
			this.#status = 'error';
			return;
		}

		const generation = (this.#generation += 1);
		this.#status = 'loading';

		const [backupsResult, tasksResult] = await Promise.allSettled([
			client.listBackups({ signal: this.#controller.signal }),
			client.getScheduledTasks({ signal: this.#controller.signal })
		]);

		if (generation !== this.#generation || this.#destroyed) return;

		// L'avertissement de tâches est un confort : son échec ne casse pas la page.
		if (tasksResult.status === 'fulfilled') this.#tasks = tasksResult.value;

		if (backupsResult.status === 'rejected') {
			if (isAbortError(backupsResult.reason)) return;
			this.#error = backupsResult.reason;
			this.#status = 'error';
			return;
		}

		this.#apply(backupsResult.value);
	}

	/** Crée une sauvegarde puis relit la liste, quel que soit le sort du POST. */
	async create(backupOptions: BackupOptionsDto): Promise<BackupsActionResult> {
		const client = this.#client;
		if (!client) {
			this.#actionError = new Error('Aucun client API disponible.');
			return { ok: false };
		}

		const generation = (this.#generation += 1);
		this.#creating = true;
		this.#actionError = null;

		try {
			await client.createBackup(backupOptions, { signal: this.#controller.signal });
			if (generation !== this.#generation || this.#destroyed) return { ok: false };

			await this.#reload();
			return { ok: true };
		} catch (caught) {
			if (isAbortError(caught) || this.#destroyed) return { ok: false };
			if (generation !== this.#generation) return { ok: false };

			this.#actionError = caught;
			// Une archive a pu être créée avant l'échec réseau : on relit sans bloquer.
			await this.#reload().catch(() => undefined);
			return { ok: false };
		} finally {
			if (generation === this.#generation) this.#creating = false;
		}
	}

	/** Démarre une restauration, puis attend que le serveur réponde à nouveau. */
	async restore(archiveFileName: string): Promise<BackupsActionResult> {
		const client = this.#client;
		if (!client || !archiveFileName) {
			this.#actionError = new Error('Archive de sauvegarde introuvable.');
			return { ok: false };
		}

		this.#actionError = null;
		this.#restorePhase = 'starting';

		try {
			await client.startRestoreBackup(archiveFileName, { signal: this.#controller.signal });
			if (this.#destroyed) return { ok: false };

			this.#restorePhase = 'waiting';
			this.#schedulePoll();
			return { ok: true };
		} catch (caught) {
			if (isAbortError(caught) || this.#destroyed) return { ok: false };

			this.#actionError = caught;
			this.#restorePhase = 'error';
			return { ok: false };
		}
	}

	/** Ferme le message de succès (ou d'erreur) de restauration. */
	resetRestore(): void {
		this.#clearPoll();
		this.#restorePhase = 'idle';
	}

	destroy(): void {
		this.#destroyed = true;
		this.#controller.abort();
		this.#clearPoll();
		this.#restorePhase = 'idle';
	}

	async #reload(): Promise<void> {
		const client = this.#client;
		if (!client || this.#destroyed) return;

		const backups = await client.listBackups({ signal: this.#controller.signal });
		if (this.#destroyed) return;

		this.#apply(backups);
	}

	#schedulePoll(): void {
		if (this.#destroyed || this.#restorePhase !== 'waiting') return;
		if (this.#pollHandle !== null) return;

		this.#pollHandle = this.#timer.set(() => {
			this.#pollHandle = null;
			void this.#probeServer();
		}, this.#pollMs);
	}

	async #probeServer(): Promise<void> {
		const client = this.#client;
		if (!client || this.#destroyed) return;

		try {
			await client.getPublicSystemInfo({ signal: this.#controller.signal });
			if (this.#destroyed) return;

			this.#restorePhase = 'success';
		} catch (caught) {
			if (isAbortError(caught) || this.#destroyed) return;
			// Le serveur redémarre : on retente au prochain rythme.
			this.#schedulePoll();
		}
	}

	#clearPoll(): void {
		if (this.#pollHandle === null) return;
		this.#timer.clear(this.#pollHandle);
		this.#pollHandle = null;
	}

	#apply(backups: readonly BackupManifestDto[]): void {
		this.#backups = sortBackups(backups);
		this.#error = null;
		this.#status = this.#backups.length > 0 ? 'ready' : 'empty';
	}
}

export function createBackupsStore(options: CreateBackupsStoreOptions = {}): BackupsStore {
	return new BackupsStore(options);
}

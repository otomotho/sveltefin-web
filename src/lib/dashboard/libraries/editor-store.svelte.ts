/**
 * Store de l'éditeur d'une médiathèque.
 *
 * Deux sources de vérité, comme le serveur :
 * - les réglages et les chemins viennent de `/Library/VirtualFolders` ;
 * - la progression d'un scan vient des champs `RefreshStatus` / `RefreshProgress`
 *   que le serveur publie sur le même dossier (`LibraryManager`).
 *
 * L'annulation passe par la tâche planifiée `RefreshLibrary` : c'est la seule
 * commande d'arrêt exposée par l'API Jellyfin. Après l'arrêt, le polling
 * continue jusqu'à `Idle`, puis l'état revient à zéro (aucun timer résiduel).
 */
import type {
	CountryInfo,
	CultureDto,
	JellyfinApiClient,
	LibraryOptions,
	LibraryOptionsResultDto,
	LibraryScanMode,
	VirtualFolderInfo
} from '#lib/api/index.js';
import {
	isRefreshActive,
	libraryCapabilities,
	readLibrarySettings,
	validateLibrarySettings,
	validateMediaPath,
	applyLibrarySettings,
	type LibraryCapabilities,
	type LibrarySettings,
	type LibrarySettingsErrors,
	type MediaPathError
} from './editor.js';

export const LIBRARY_SCAN_POLL_INTERVAL_MS = 1_000;

export interface LibraryEditorTimer {
	set(callback: () => void, delayMs: number): unknown;
	clear(handle: unknown): void;
}

const defaultTimer: LibraryEditorTimer = {
	set(callback, delayMs) {
		return globalThis.setTimeout(callback, delayMs);
	},
	clear(handle) {
		globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>);
	}
};

export type LibraryEditorApi = Pick<
	JellyfinApiClient,
	| 'getVirtualFolders'
	| 'getLibraryOptionsInfo'
	| 'updateVirtualFolderOptions'
	| 'addMediaPath'
	| 'removeMediaPath'
	| 'scanLibrary'
	| 'getCultures'
	| 'getCountries'
	| 'getScheduledTasks'
	| 'stopScheduledTask'
>;

export type LibraryEditorStatus = 'idle' | 'loading' | 'ready' | 'error';
export type LibraryScanState = 'idle' | 'running' | 'cancelling';
export type LibraryScanOutcome = 'completed' | 'cancelled' | null;

export type AddPathResult =
	| { readonly ok: true }
	| { readonly ok: false; readonly reason: MediaPathError | 'invalidItem' | 'api' };

export type SaveSettingsResult =
	| { readonly ok: true }
	| { readonly ok: false; readonly fieldErrors: LibrarySettingsErrors };

export interface CreateLibraryEditorStoreOptions {
	readonly client?: LibraryEditorApi | null;
	readonly library: VirtualFolderInfo;
	readonly timer?: LibraryEditorTimer;
	readonly pollMs?: number;
}

function isAbortError(error: unknown): boolean {
	if (typeof error !== 'object' || error === null) return false;
	return (error as { kind?: unknown }).kind === 'aborted';
}

export class LibraryEditorStore {
	readonly #client: LibraryEditorApi | null;
	readonly #timer: LibraryEditorTimer;
	readonly #pollMs: number;
	readonly #controller = new AbortController();

	#status = $state.raw<LibraryEditorStatus>('idle');
	#library = $state.raw<VirtualFolderInfo | null>(null);
	#options = $state.raw<LibraryOptions>({});
	#settings = $state.raw<LibrarySettings | null>(null);
	#paths = $state.raw<readonly string[]>([]);
	#available = $state.raw<LibraryOptionsResultDto | null>(null);
	#languages = $state.raw<readonly CultureDto[]>([]);
	#countries = $state.raw<readonly CountryInfo[]>([]);
	#error = $state.raw<unknown>(null);
	#actionError = $state.raw<unknown>(null);
	#busy = $state(false);

	#scanState = $state.raw<LibraryScanState>('idle');
	#scanProgress = $state.raw<number | null>(null);
	#refreshStatus = $state.raw<string | null>(null);
	#lastScanOutcome = $state.raw<LibraryScanOutcome>(null);

	#pollHandle: unknown = null;
	#scanGeneration = 0;
	#destroyed = false;

	constructor(options: CreateLibraryEditorStoreOptions) {
		this.#client = options.client ?? null;
		this.#timer = options.timer ?? defaultTimer;
		this.#pollMs = options.pollMs ?? LIBRARY_SCAN_POLL_INTERVAL_MS;
		this.#library = options.library;
		this.#paths = [...(options.library.Locations ?? [])];
		this.#options = options.library.LibraryOptions ?? {};
		this.#settings = readLibrarySettings(this.#options);
	}

	get status(): LibraryEditorStatus {
		return this.#status;
	}

	get library(): VirtualFolderInfo | null {
		return this.#library;
	}

	get options(): LibraryOptions {
		return this.#options;
	}

	get settings(): LibrarySettings | null {
		return this.#settings;
	}

	get paths(): readonly string[] {
		return this.#paths;
	}

	get available(): LibraryOptionsResultDto | null {
		return this.#available;
	}

	get capabilities(): LibraryCapabilities {
		return libraryCapabilities(this.#available);
	}

	get languages(): readonly CultureDto[] {
		return this.#languages;
	}

	get countries(): readonly CountryInfo[] {
		return this.#countries;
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

	get scanState(): LibraryScanState {
		return this.#scanState;
	}

	get scanProgress(): number | null {
		return this.#scanProgress;
	}

	get refreshStatus(): string | null {
		return this.#refreshStatus;
	}

	get lastScanOutcome(): LibraryScanOutcome {
		return this.#lastScanOutcome;
	}

	async load(): Promise<void> {
		if (!this.#client) {
			this.#status = 'error';
			this.#error = new Error('Aucun client API disponible.');
			return;
		}

		this.#status = 'loading';
		this.#error = null;

		try {
			const folders = await this.#client.getVirtualFolders({
				signal: this.#controller.signal
			});
			const library = this.#findLibrary(folders) ?? this.#library;

			if (!library) throw new Error('Médiathèque introuvable.');

			const [available, languages, countries] = await Promise.all([
				this.#client.getLibraryOptionsInfo(
					library.CollectionType,
					false,
					{ signal: this.#controller.signal }
				),
				this.#client.getCultures({ signal: this.#controller.signal }),
				this.#client.getCountries({ signal: this.#controller.signal })
			]);

			this.#library = library;
			this.#paths = [...(library.Locations ?? [])];
			this.#options = library.LibraryOptions ?? {};
			this.#settings = readLibrarySettings(this.#options);
			this.#available = available;
			this.#languages = languages;
			this.#countries = countries;
			this.#refreshStatus = library.RefreshStatus ?? null;
			this.#scanProgress = library.RefreshProgress ?? null;
			this.#status = 'ready';
		} catch (error) {
			if (isAbortError(error)) return;
			this.#error = error;
			this.#status = 'error';
		}
	}

	async addPath(value: string): Promise<AddPathResult> {
		const library = this.#library;
		if (!this.#client || !library?.ItemId || !library.Name) {
			return { ok: false, reason: 'invalidItem' };
		}

		const error = validateMediaPath(value, this.#paths);
		if (error) return { ok: false, reason: error };

		const path = value.trim();
		this.#busy = true;
		this.#actionError = null;

		try {
			await this.#client.addMediaPath(
				{ name: library.Name, path, refreshLibrary: true },
				{ signal: this.#controller.signal }
			);
			await this.#reloadPaths();
			return { ok: true };
		} catch (caught) {
			this.#actionError = caught;
			return { ok: false, reason: 'api' };
		} finally {
			this.#busy = false;
		}
	}

	async removePath(path: string): Promise<boolean> {
		const library = this.#library;
		if (!this.#client || !library?.ItemId || !library.Name || path.trim().length === 0) {
			return false;
		}

		this.#busy = true;
		this.#actionError = null;

		try {
			await this.#client.removeMediaPath(
				{ name: library.Name, path, refreshLibrary: true },
				{ signal: this.#controller.signal }
			);
			await this.#reloadPaths();
			return true;
		} catch (caught) {
			this.#actionError = caught;
			return false;
		} finally {
			this.#busy = false;
		}
	}

	async save(settings: LibrarySettings): Promise<SaveSettingsResult> {
		const library = this.#library;
		if (!this.#client || !library?.ItemId) {
			this.#actionError = new Error('Identifiant de médiathèque manquant.');
			return { ok: false, fieldErrors: {} };
		}

		const fieldErrors = validateLibrarySettings(settings, library.CollectionType);
		if (fieldErrors.seasonZeroDisplayName || fieldErrors.automaticRefreshIntervalDays) {
			return { ok: false, fieldErrors };
		}

		this.#busy = true;
		this.#actionError = null;

		try {
			await this.#client.updateVirtualFolderOptions(
				{ itemId: library.ItemId, options: applyLibrarySettings(this.#options, settings) },
				{ signal: this.#controller.signal }
			);
			await this.load();
			return { ok: true };
		} catch (caught) {
			this.#actionError = caught;
			return { ok: false, fieldErrors: {} };
		} finally {
			this.#busy = false;
		}
	}

	/** Lance un scan et affiche la progression publiée par le serveur. */
	async scan(mode: LibraryScanMode = 'default', replaceAllImages = false): Promise<boolean> {
		const library = this.#library;
		if (!this.#client || !library?.ItemId) return false;

		this.#actionError = null;
		this.#lastScanOutcome = null;

		try {
			await this.#client.scanLibrary(
				library.ItemId,
				{ mode, replaceAllImages },
				{ signal: this.#controller.signal }
			);
			this.#scanState = 'running';
			this.#refreshStatus = 'Queued';
			await this.#refreshScanState();
			return true;
		} catch (caught) {
			this.#actionError = caught;
			this.#scanState = 'idle';
			this.#scanProgress = null;
			return false;
		}
	}

	/**
	 * Arrête la tâche `RefreshLibrary` en cours. Le serveur ne propose pas
	 * d'annulation par médiathèque : c'est la tâche de scan qui porte l'arrêt.
	 */
	async cancelScan(): Promise<boolean> {
		if (!this.#client) return false;

		try {
			const tasks = await this.#client.getScheduledTasks({
				signal: this.#controller.signal
			});
			const task = tasks.find(
				(entry) =>
					entry.Key === 'RefreshLibrary' &&
					(entry.State === 'Running' || entry.State === 'Cancelling')
			);

			if (!task?.Id) {
				if (this.#scanState === 'idle') return true;
				this.#actionError = new Error('Aucun scan en cours à annuler.');
				return false;
			}

			await this.#client.stopScheduledTask(task.Id, {
				signal: this.#controller.signal
			});
			this.#scanState = 'cancelling';
			this.#schedulePoll();
			return true;
		} catch (caught) {
			this.#actionError = caught;
			return false;
		}
	}

	destroy(): void {
		this.#destroyed = true;
		this.#controller.abort();
		this.#clearPoll();
	}

	#findLibrary(folders: readonly VirtualFolderInfo[]): VirtualFolderInfo | undefined {
		const library = this.#library;
		if (!library) return undefined;

		return (
			folders.find((entry) => entry.ItemId && entry.ItemId === library.ItemId) ??
			folders.find((entry) => entry.Name === library.Name)
		);
	}

	async #reloadPaths(): Promise<void> {
		if (!this.#client) return;

		const folders = await this.#client.getVirtualFolders({
			signal: this.#controller.signal
		});
		const library = this.#findLibrary(folders);
		if (!library) return;

		this.#library = library;
		this.#paths = [...(library.Locations ?? [])];
		this.#options = library.LibraryOptions ?? this.#options;
		this.#settings = readLibrarySettings(this.#options);
	}

	async #refreshScanState(): Promise<void> {
		if (!this.#client || this.#destroyed) return;

		const generation = (this.#scanGeneration += 1);

		try {
			const folders = await this.#client.getVirtualFolders({
				signal: this.#controller.signal
			});
			if (generation !== this.#scanGeneration || this.#destroyed) return;

			const library = this.#findLibrary(folders);
			if (library) {
				this.#library = library;
				this.#paths = [...(library.Locations ?? [])];
			}

			this.#refreshStatus = library?.RefreshStatus ?? null;
			this.#scanProgress = library?.RefreshProgress ?? null;

			if (isRefreshActive(this.#refreshStatus)) {
				if (this.#scanState !== 'cancelling') this.#scanState = 'running';
				this.#schedulePoll();
				return;
			}

			if (this.#scanState === 'running' || this.#scanState === 'cancelling') {
				this.#lastScanOutcome = this.#scanState === 'cancelling' ? 'cancelled' : 'completed';
			}
			this.#scanState = 'idle';
			this.#scanProgress = null;
			this.#clearPoll();
		} catch (caught) {
			if (isAbortError(caught) || this.#destroyed) return;
			this.#actionError = caught;
			this.#clearPoll();
		}
	}

	#schedulePoll(): void {
		if (this.#destroyed || this.#pollHandle !== null) return;

		this.#pollHandle = this.#timer.set(() => {
			this.#pollHandle = null;
			void this.#refreshScanState();
		}, this.#pollMs);
	}

	#clearPoll(): void {
		if (this.#pollHandle === null) return;
		this.#timer.clear(this.#pollHandle);
		this.#pollHandle = null;
	}
}

export function createLibraryEditorStore(
	options: CreateLibraryEditorStoreOptions
): LibraryEditorStore {
	return new LibraryEditorStore(options);
}

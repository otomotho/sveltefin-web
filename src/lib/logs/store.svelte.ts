/**
 * Modèle et état des journaux du serveur.
 *
 * La référence (`jellyfin-web@6d967b1`) affiche la liste renvoyée par
 * `GET /System/Logs` sans tri, puis charge un fichier entier avec
 * `getLogFile` avant de l'insérer dans un `<pre>`. L'issue demande un tri
 * explicite (nom, taille, date) et un affichage d'un gros fichier sans bloquer
 * le thread principal : l'écran découpe donc le contenu en tranches rendues à
 * la demande (voir `LogContent.svelte`), sans changer l'endpoint.
 */
import type { JellyfinApiClient, LogFile } from '../api/index.js';

export type LogSortKey = 'name' | 'size' | 'modified';
export type LogSortDirection = 'asc' | 'desc';

export interface LogSort {
	readonly key: LogSortKey;
	readonly direction: LogSortDirection;
}

/** Le plus récent d'abord, comme l'attend un opérateur qui ouvre les journaux. */
export const DEFAULT_LOG_SORT: LogSort = { key: 'modified', direction: 'desc' };

/** Nombre de lignes rendues par tranche : borne le DOM d'un fichier volumineux. */
export const LOG_PAGE_SIZE = 400;

function modifiedTime(log: LogFile): number | null {
	if (!log.DateModified) return null;
	const parsed = Date.parse(log.DateModified);
	return Number.isFinite(parsed) ? parsed : null;
}

function compareNullable<T>(
	left: T | null,
	right: T | null,
	compare: (a: T, b: T) => number
): number {
	if (left === null && right === null) return 0;
	// Une valeur absente ou invalide ne prend jamais la tête du tri.
	if (left === null) return 1;
	if (right === null) return -1;
	return compare(left, right);
}

function compareLogs(left: LogFile, right: LogFile, key: LogSortKey): number {
	switch (key) {
		case 'name':
			return left.Name.localeCompare(right.Name, undefined, {
				numeric: true,
				sensitivity: 'base'
			});
		case 'size':
			return compareNullable(left.Size ?? null, right.Size ?? null, (a, b) => a - b);
		case 'modified':
			return compareNullable(modifiedTime(left), modifiedTime(right), (a, b) => a - b);
	}
}

/** Copie triée : ne mute jamais la réponse du serveur. */
export function sortLogFiles(
	logs: readonly LogFile[],
	sort: LogSort = DEFAULT_LOG_SORT
): LogFile[] {
	const factor = sort.direction === 'asc' ? 1 : -1;
	return [...logs].sort((left, right) => {
		const result = compareLogs(left, right, sort.key);
		// Les valeurs absentes restent en queue quel que soit le sens.
		if (Math.abs(result) === 1 && (isMissing(left, sort.key) || isMissing(right, sort.key))) {
			return result;
		}
		return result * factor;
	});
}

function isMissing(log: LogFile, key: LogSortKey): boolean {
	if (key === 'size') return log.Size == null;
	if (key === 'modified') return modifiedTime(log) === null;
	return false;
}

/** Bascule le sens sur la colonne active ; une nouvelle colonne part du sens naturel. */
export function nextLogSort(current: LogSort, key: LogSortKey): LogSort {
	if (current.key === key) {
		return { key, direction: current.direction === 'asc' ? 'desc' : 'asc' };
	}
	return { key, direction: key === 'name' ? 'asc' : 'desc' };
}

/** Découpe le contenu en lignes, sans conserver le `\r` des fins de ligne Windows. */
export function splitLogLines(content: string): string[] {
	if (content.length === 0) return [];
	return content.split(/\r?\n/);
}

export interface LogLineParts {
	/** Préfixe avant le niveau (horodatage, vide si la ligne commence par le niveau). */
	readonly prefix: string;
	/** `INF`, `WRN`, `ERR`, `DBG` ou `FTL` ; `null` pour une ligne de continuation. */
	readonly level: string | null;
	/** Texte après le jeton de niveau, espaces compris. */
	readonly rest: string;
}

const LOG_LEVEL_PATTERN = /^((?:\[[^\]]*\]\s*)*)\[(INF|WRN|ERR|DBG|FTL)\]/;

/**
 * Isole le jeton `[INF]` (etc.) d'une ligne Jellyfin pour le rendre dans un
 * badge contrasté, sans changer le texte : `prefix + [level] + rest` redonne
 * exactement la ligne d'origine.
 */
export function splitLogLevel(line: string): LogLineParts {
	const match = LOG_LEVEL_PATTERN.exec(line);
	if (!match) return { prefix: '', level: null, rest: line };

	return {
		prefix: match[1],
		level: match[2],
		rest: line.slice(match[0].length)
	};
}

export type LogsStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'error';
export type LogFileStatus = 'idle' | 'loading' | 'ready' | 'error';

export type LogsApi = Pick<JellyfinApiClient, 'getServerLogs' | 'getLogFile' | 'downloadLogFile'>;

export interface CreateLogsStoreOptions {
	readonly client?: LogsApi | null;
}

export interface CreateLogFileStoreOptions extends CreateLogsStoreOptions {
	readonly name: string;
}

function isAbortError(error: unknown): boolean {
	if (typeof error !== 'object' || error === null) return false;
	return (error as { kind?: unknown }).kind === 'aborted';
}

export class LogsStore {
	readonly #client: LogsApi | null;
	readonly #controller = new AbortController();

	#status = $state.raw<LogsStatus>('idle');
	#items = $state.raw<LogFile[]>([]);
	#error = $state.raw<unknown>(null);
	#generation = 0;
	#destroyed = false;

	constructor(options: CreateLogsStoreOptions = {}) {
		this.#client = options.client ?? null;
	}

	get status(): LogsStatus {
		return this.#status;
	}

	get items(): readonly LogFile[] {
		return this.#items;
	}

	get error(): unknown {
		return this.#error;
	}

	async load(): Promise<void> {
		await this.#fetch(true);
	}

	async refresh(): Promise<void> {
		await this.#fetch(false);
	}

	destroy(): void {
		this.#destroyed = true;
		this.#controller.abort();
	}

	async #fetch(showLoading: boolean): Promise<void> {
		if (!this.#client || this.#destroyed) return;

		const generation = (this.#generation += 1);
		if (showLoading) this.#status = 'loading';

		try {
			const items = await this.#client.getServerLogs({ signal: this.#controller.signal });
			if (generation !== this.#generation || this.#destroyed) return;

			this.#items = items;
			this.#error = null;
			this.#status = items.length > 0 ? 'ready' : 'empty';
		} catch (caught) {
			if (isAbortError(caught) || this.#destroyed) return;
			if (generation !== this.#generation) return;

			this.#error = caught;
			if (this.#items.length === 0) this.#status = 'error';
		}
	}
}

export class LogFileStore {
	readonly #client: LogsApi | null;
	readonly #name: string;
	readonly #controller = new AbortController();

	#status = $state.raw<LogFileStatus>('idle');
	#content = $state.raw('');
	#error = $state.raw<unknown>(null);
	#generation = 0;
	#destroyed = false;

	constructor(options: CreateLogFileStoreOptions) {
		this.#client = options.client ?? null;
		this.#name = options.name;
	}

	get status(): LogFileStatus {
		return this.#status;
	}

	get content(): string {
		return this.#content;
	}

	get error(): unknown {
		return this.#error;
	}

	get name(): string {
		return this.#name;
	}

	async load(): Promise<void> {
		await this.#fetch(true);
	}

	async refresh(): Promise<void> {
		await this.#fetch(false);
	}

	async download(): Promise<ArrayBuffer> {
		if (!this.#client) throw new Error('Client API indisponible');
		return this.#client.downloadLogFile(this.#name, { signal: this.#controller.signal });
	}

	destroy(): void {
		this.#destroyed = true;
		this.#controller.abort();
	}

	async #fetch(showLoading: boolean): Promise<void> {
		if (!this.#client || this.#destroyed) return;

		const generation = (this.#generation += 1);
		if (showLoading) this.#status = 'loading';

		try {
			const content = await this.#client.getLogFile(this.#name, {
				signal: this.#controller.signal
			});
			if (generation !== this.#generation || this.#destroyed) return;

			this.#content = content;
			this.#error = null;
			this.#status = 'ready';
		} catch (caught) {
			if (isAbortError(caught) || this.#destroyed) return;
			if (generation !== this.#generation) return;

			this.#error = caught;
			if (this.#content.length === 0) this.#status = 'error';
		}
	}
}

export function createLogsStore(options: CreateLogsStoreOptions = {}): LogsStore {
	return new LogsStore(options);
}

export function createLogFileStore(options: CreateLogFileStoreOptions): LogFileStore {
	return new LogFileStore(options);
}

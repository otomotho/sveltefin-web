/**
 * Progression de lecture locale des livres.
 *
 * La référence ne stocke pas de position EPUB dans `localStorage` : elle passe
 * par `PlaybackPositionTicks` côté serveur (`bookPlayer/plugin.js` convertit le
 * pourcentage en ticks avant de reprendre). Notre couche API n'expose pas
 * encore l'écriture de cette progression, donc le tiroir local est la source de
 * vérité ; `UserData.PlaybackPositionTicks` sert seulement de repli à la
 * première ouverture.
 *
 * La clé imite `comicsPlayerSettings` de `userSettings.js` : un objet unique,
 * indexé par l'identifiant du média, sous `bookPlayerProgress`.
 */
import type { BaseItemDto } from '../api/index.js';
import type { StorageLike } from '../connection/index.js';

export const BOOK_PROGRESS_STORAGE_KEY = 'bookPlayerProgress';

export interface BookProgress {
	/** `href` du chapitre dans le spine EPUB (stable entre deux ouvertures). */
	readonly chapter: string;
	/** Index de page 0-based dans le chapitre. */
	readonly page: number;
	/** Position globale 0…1, utilisée pour la reprise approximative. */
	readonly percentage: number;
}

interface StoredProgress {
	chapter: string;
	page: number;
	percentage: number;
}

function clamp(value: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, value));
}

function normalize(value: unknown): StoredProgress | null {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;

	const record = value as Record<string, unknown>;
	const chapter = record.chapter;
	const page = record.page;
	const percentage = record.percentage;

	if (typeof chapter !== 'string' || chapter.length === 0) return null;
	if (typeof page !== 'number' || !Number.isFinite(page) || page < 0) return null;
	if (typeof percentage !== 'number' || !Number.isFinite(percentage)) return null;

	return {
		chapter,
		page: Math.floor(page),
		percentage: clamp(percentage, 0, 1)
	};
}

/** Store `bookPlayerProgress` : lecture tolérante, écriture d'un objet par livre. */
export class BookProgressStore {
	readonly #storage: StorageLike | null;

	constructor(storage: StorageLike | null = null) {
		this.#storage = storage;
	}

	get(itemId: string): BookProgress | null {
		if (!itemId) return null;
		return this.#readAll()[itemId] ?? null;
	}

	set(itemId: string, progress: BookProgress): void {
		if (!itemId) return;
		const normalized = normalize(progress);
		if (!normalized) return;

		const all = this.#readAll();
		all[itemId] = normalized;
		this.#writeAll(all);
	}

	remove(itemId: string): void {
		const all = this.#readAll();
		if (!(itemId in all)) return;
		delete all[itemId];
		this.#writeAll(all);
	}

	#readAll(): Record<string, StoredProgress> {
		const raw = this.#storage?.getItem(BOOK_PROGRESS_STORAGE_KEY);
		if (!raw) return {};

		let parsed: unknown;
		try {
			parsed = JSON.parse(raw);
		} catch {
			return {};
		}

		if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};

		const all: Record<string, StoredProgress> = {};
		for (const [itemId, value] of Object.entries(parsed)) {
			const normalized = normalize(value);
			if (normalized) all[itemId] = normalized;
		}
		return all;
	}

	#writeAll(all: Record<string, StoredProgress>): void {
		try {
			this.#storage?.setItem(BOOK_PROGRESS_STORAGE_KEY, JSON.stringify(all));
		} catch {
			// Quota plein ou stockage bloqué : la lecture continue sans persistance.
		}
	}
}

/**
 * Pourcentage global d'une position : poids (octets du chapitre) déjà lus plus
 * la fraction de page courante. `pageCount <= 1` compte la page comme le début
 * du chapitre.
 */
export function percentageForPosition(
	weights: readonly number[],
	chapterIndex: number,
	page: number,
	pageCount: number
): number {
	const total = weights.reduce((sum, weight) => sum + Math.max(0, weight), 0);
	if (total <= 0) return 0;

	const index = clamp(Math.trunc(chapterIndex), 0, Math.max(0, weights.length - 1));
	const before = weights
		.slice(0, index)
		.reduce((sum, weight) => sum + Math.max(0, weight), 0);
	const current = Math.max(0, weights[index] ?? 0);
	const ratio = pageCount > 0 ? clamp(page / pageCount, 0, 1) : 0;

	return clamp((before + current * ratio) / total, 0, 1);
}

/** Chapitre et fraction de chapitre correspondant à un pourcentage global. */
export function positionForPercentage(
	weights: readonly number[],
	percentage: number
): { chapterIndex: number; ratio: number } {
	const total = weights.reduce((sum, weight) => sum + Math.max(0, weight), 0);
	if (weights.length === 0) return { chapterIndex: 0, ratio: 0 };
	if (total <= 0) return { chapterIndex: 0, ratio: 0 };

	const target = clamp(percentage, 0, 1) * total;
	let before = 0;

	for (let index = 0; index < weights.length; index += 1) {
		const weight = Math.max(0, weights[index] ?? 0);
		if (target < before + weight || index === weights.length - 1) {
			return {
				chapterIndex: index,
				ratio: weight > 0 ? clamp((target - before) / weight, 0, 1) : 0
			};
		}
		before += weight;
	}

	return { chapterIndex: weights.length - 1, ratio: 1 };
}

/** Pourcentage serveur de la référence : ticks de 0 à 10 000 000 000. */
export function resumePercentageFromItem(item: BaseItemDto | null | undefined): number | null {
	const ticks = item?.UserData?.PlaybackPositionTicks;
	if (typeof ticks !== 'number' || !Number.isFinite(ticks) || ticks <= 0) return null;

	return clamp(ticks / 10_000_000_000, 0, 1);
}

/**
 * Préférences du lecteur paginé, par livre (issue 118).
 *
 * La référence range le sens de lecture des comics dans
 * `comicsPlayerSettings` (`langDir`, défaut `ltr`, par identifiant de média).
 * On garde la même granularité (par livre) et la même clé par défaut, dans un
 * objet dédié `bookReaderSettings` plutôt que dans `bookPlayerProgress`, qui
 * décrit une position et non un réglage.
 */
export const BOOK_READER_SETTINGS_STORAGE_KEY = 'bookReaderSettings';

export type ReadingDirection = 'ltr' | 'rtl';

export interface BookReaderSettings {
	readonly direction: ReadingDirection;
}

const DEFAULT_SETTINGS: BookReaderSettings = { direction: 'ltr' };

export class BookReaderSettingsStore {
	readonly #storage: StorageLike | null;

	constructor(storage: StorageLike | null = null) {
		this.#storage = storage;
	}

	get(itemId: string): BookReaderSettings {
		if (!itemId) return DEFAULT_SETTINGS;
		return this.#readAll()[itemId] ?? DEFAULT_SETTINGS;
	}

	set(itemId: string, settings: BookReaderSettings): void {
		if (!itemId) return;
		if (settings.direction !== 'ltr' && settings.direction !== 'rtl') return;

		const all = this.#readAll();
		all[itemId] = { direction: settings.direction };
		this.#writeAll(all);
	}

	#readAll(): Record<string, BookReaderSettings> {
		const raw = this.#storage?.getItem(BOOK_READER_SETTINGS_STORAGE_KEY);
		if (!raw) return {};

		let parsed: unknown;
		try {
			parsed = JSON.parse(raw);
		} catch {
			return {};
		}

		if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};

		const all: Record<string, BookReaderSettings> = {};
		for (const [itemId, value] of Object.entries(parsed)) {
			const record = value as Record<string, unknown> | null;
			if (record && (record.direction === 'ltr' || record.direction === 'rtl')) {
				all[itemId] = { direction: record.direction };
			}
		}
		return all;
	}

	#writeAll(all: Record<string, BookReaderSettings>): void {
		try {
			this.#storage?.setItem(BOOK_READER_SETTINGS_STORAGE_KEY, JSON.stringify(all));
		} catch {
			// Quota plein ou stockage bloqué : le réglage reste valable pour la session.
		}
	}
}

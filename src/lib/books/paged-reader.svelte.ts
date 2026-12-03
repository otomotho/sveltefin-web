/**
 * État du lecteur paginé (PDF et comics CBZ, issue 118).
 *
 * Le store ne connaît ni pdf.js ni le ZIP : le composant lui fournit le nombre
 * de pages une fois le fichier ouvert. Il gère la page courante, le zoom, le
 * sens de lecture et la reprise. La position est stockée sous la même clé que
 * l'EPUB (`bookPlayerProgress`, par identifiant de livre) avec un chapitre
 * sentinelle `#page` : un livre n'a qu'un format, il n'y a donc pas de
 * collision, et `PlaybackPositionTicks` reste le repli serveur.
 */
import type { StorageLike } from '../connection/index.js';
import {
	BookProgressStore,
	BookReaderSettingsStore,
	type ReadingDirection
} from './progress.js';

export const PAGE_PROGRESS_KEY = '#page';

/** Niveaux de zoom, indexés par paliers pour que les boutons soient bornés. */
export const ZOOM_LEVELS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3] as const;
const DEFAULT_ZOOM_INDEX = 2;

export type PagedReaderStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface CreatePagedReaderOptions {
	readonly itemId: string;
	/** Ouvre le fichier et rend le nombre de pages (PDF) ou d'images (CBZ). */
	readonly load: () => Promise<number>;
	readonly storage?: StorageLike | null;
	/** Position serveur, en pourcentage 0…1. */
	readonly initialPercentage?: number | null;
}

export class PagedReaderStore {
	readonly #itemId: string;
	readonly #load: () => Promise<number>;
	readonly #progress: BookProgressStore;
	readonly #settings: BookReaderSettingsStore;
	readonly #initialPercentage: number | null;

	#status = $state.raw<PagedReaderStatus>('idle');
	#error = $state.raw<unknown>(null);
	#page = $state.raw(0);
	#pageCount = $state.raw(0);
	#zoomIndex = $state.raw(DEFAULT_ZOOM_INDEX);
	#direction = $state.raw<ReadingDirection>('ltr');

	constructor(options: CreatePagedReaderOptions) {
		this.#itemId = options.itemId;
		this.#load = options.load;
		this.#progress = new BookProgressStore(options.storage ?? null);
		this.#settings = new BookReaderSettingsStore(options.storage ?? null);
		this.#initialPercentage = options.initialPercentage ?? null;
		this.#direction = this.#settings.get(options.itemId).direction;
	}

	get status(): PagedReaderStatus {
		return this.#status;
	}

	get error(): unknown {
		return this.#error;
	}

	get page(): number {
		return this.#page;
	}

	get pageCount(): number {
		return this.#pageCount;
	}

	get zoom(): number {
		return ZOOM_LEVELS[this.#zoomIndex] ?? 1;
	}

	get canZoomIn(): boolean {
		return this.#zoomIndex < ZOOM_LEVELS.length - 1;
	}

	get canZoomOut(): boolean {
		return this.#zoomIndex > 0;
	}

	get direction(): ReadingDirection {
		return this.#direction;
	}

	async load(): Promise<void> {
		if (this.#status === 'loading') return;

		this.#status = 'loading';
		this.#error = null;
		this.#page = 0;
		this.#pageCount = 0;

		try {
			const count = await this.#load();
			if (!Number.isFinite(count) || count < 1) {
				throw new Error('Le fichier ne contient aucune page lisible.');
			}

			this.#pageCount = Math.floor(count);
			this.#page = this.#restorePosition(this.#pageCount);
			this.#status = 'ready';
		} catch (error) {
			this.#status = 'error';
			this.#error = error;
		}
	}

	/** Le nombre de pages peut arriver après le premier rendu (PDF). */
	setPageCount(count: number): void {
		if (!Number.isFinite(count) || count < 1) return;
		this.#pageCount = Math.floor(count);
		this.#page = Math.min(this.#page, this.#pageCount - 1);
	}

	goToPage(page: number): void {
		if (this.#status !== 'ready' || this.#pageCount < 1) return;

		const clamped = Math.min(this.#pageCount - 1, Math.max(0, Math.trunc(page)));
		if (clamped === this.#page) return;

		this.#page = clamped;
		this.save();
	}

	nextPage(): void {
		this.goToPage(this.#page + 1);
	}

	previousPage(): void {
		this.goToPage(this.#page - 1);
	}

	zoomIn(): void {
		if (this.canZoomIn) this.#zoomIndex += 1;
	}

	zoomOut(): void {
		if (this.canZoomOut) this.#zoomIndex -= 1;
	}

	resetZoom(): void {
		this.#zoomIndex = DEFAULT_ZOOM_INDEX;
	}

	toggleDirection(): void {
		this.#direction = this.#direction === 'ltr' ? 'rtl' : 'ltr';
		this.#settings.set(this.#itemId, { direction: this.#direction });
	}

	save(): void {
		if (this.#pageCount < 1) return;

		this.#progress.set(this.#itemId, {
			chapter: PAGE_PROGRESS_KEY,
			page: this.#page,
			percentage: this.#pageCount > 1 ? this.#page / (this.#pageCount - 1) : 0
		});
	}

	#restorePosition(pageCount: number): number {
		const saved = this.#progress.get(this.#itemId);
		if (saved) {
			if (saved.chapter === PAGE_PROGRESS_KEY && saved.page < pageCount) {
				return saved.page;
			}
			return Math.round(Math.min(1, Math.max(0, saved.percentage)) * (pageCount - 1));
		}

		if (typeof this.#initialPercentage === 'number') {
			return Math.round(Math.min(1, Math.max(0, this.#initialPercentage)) * (pageCount - 1));
		}

		return 0;
	}
}

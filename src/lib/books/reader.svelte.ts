/**
 * État du lecteur EPUB : livre ouvert, chapitre courant, pagination et reprise.
 *
 * Le store ne touche pas au DOM : le composant mesure le chapitre rendu dans
 * l'iframe et lui transmet `setPageCount`. La progression est écrite à chaque
 * changement de page ou de chapitre, et relue à l'ouverture suivante.
 */
import { SvelteMap } from 'svelte/reactivity';

import type { StorageLike } from '../connection/index.js';
import {
	BookProgressStore,
	percentageForPosition,
	positionForPercentage
} from './progress.js';

export interface ReaderChapter {
	readonly href: string;
	readonly label: string;
}

export interface ReaderTocItem {
	readonly label: string;
	readonly href: string;
	readonly chapterIndex: number;
	readonly children: readonly ReaderTocItem[];
}

export interface ReaderChapterContent {
	readonly html: string;
	readonly css: string;
}

/** Sous-ensemble d'`EpubBook` dont dépend le store (injectable en test). */
export interface ReaderBook {
	readonly metadata?: {
		readonly language: string | null;
		readonly direction: 'ltr' | 'rtl';
	};
	readonly chapters: readonly ReaderChapter[];
	readonly toc: readonly ReaderTocItem[];
	readonly chapterWeights: readonly number[];
	readChapter(index: number): Promise<ReaderChapterContent>;
	revoke?(): void;
}

export type ReaderStatus = 'idle' | 'loading' | 'ready' | 'error';
export type ReaderChapterStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface CreateBookReaderOptions {
	readonly itemId: string;
	readonly loadBook: () => Promise<ReaderBook>;
	readonly storage?: StorageLike | null;
	/** Position serveur de la référence, en pourcentage 0…1. */
	readonly initialPercentage?: number | null;
}

type PendingPage = number | 'last' | null;

export class BookReaderStore {
	readonly #itemId: string;
	readonly #loadBook: () => Promise<ReaderBook>;
	readonly #progress: BookProgressStore;
	readonly #initialPercentage: number | null;
	/** Nombre de pages mesuré par chapitre, pour revenir sur la dernière page. */
	readonly #pageCounts = new SvelteMap<string, number>();

	#chapterGeneration = 0;
	#pendingPage: PendingPage = null;
	#pendingRatio: number | null = null;

	#status = $state.raw<ReaderStatus>('idle');
	#error = $state.raw<unknown>(null);
	#book = $state.raw<ReaderBook | null>(null);
	#chapterIndex = $state.raw(0);
	#page = $state.raw(0);
	#pageCount = $state.raw(1);
	#chapterStatus = $state.raw<ReaderChapterStatus>('idle');
	#chapterError = $state.raw<unknown>(null);
	#chapterHtml = $state.raw<string | null>(null);
	#chapterCss = $state.raw('');

	constructor(options: CreateBookReaderOptions) {
		this.#itemId = options.itemId;
		this.#loadBook = options.loadBook;
		this.#progress = new BookProgressStore(options.storage ?? null);
		this.#initialPercentage = options.initialPercentage ?? null;
	}

	get status(): ReaderStatus {
		return this.#status;
	}

	get error(): unknown {
		return this.#error;
	}

	get book(): ReaderBook | null {
		return this.#book;
	}

	get chapters(): readonly ReaderChapter[] {
		return this.#book?.chapters ?? [];
	}

	get toc(): readonly ReaderTocItem[] {
		return this.#book?.toc ?? [];
	}

	get chapterIndex(): number {
		return this.#chapterIndex;
	}

	get page(): number {
		return this.#page;
	}

	get pageCount(): number {
		return this.#pageCount;
	}

	get chapterStatus(): ReaderChapterStatus {
		return this.#chapterStatus;
	}

	get chapterError(): unknown {
		return this.#chapterError;
	}

	get chapterHtml(): string | null {
		return this.#chapterHtml;
	}

	get chapterCss(): string {
		return this.#chapterCss;
	}

	get currentChapter(): ReaderChapter | null {
		return this.#book?.chapters[this.#chapterIndex] ?? null;
	}

	async load(): Promise<void> {
		if (this.#status === 'loading') return;

		this.#status = 'loading';
		this.#error = null;
		this.#book = null;
		this.#chapterHtml = null;
		this.#chapterCss = '';
		this.#page = 0;
		this.#pageCount = 1;
		this.#pendingPage = null;
		this.#pendingRatio = null;
		this.#pageCounts.clear();

		try {
			const book = await this.#loadBook();
			this.#book = book;
			this.#restorePosition(book);
			await this.#loadChapter(this.#chapterIndex);
			this.#status = 'ready';
		} catch (error) {
			this.#status = 'error';
			this.#error = error;
		}
	}

	/** Mesure du chapitre par le composant ; consomme la position en attente. */
	setPageCount(count: number): void {
		if (!Number.isFinite(count) || count < 1) return;

		this.#pageCount = Math.floor(count);
		const href = this.currentChapter?.href;
		if (href) this.#pageCounts.set(href, this.#pageCount);

		if (this.#pendingPage === 'last') {
			this.#page = this.#pageCount - 1;
			this.#pendingPage = null;
		} else if (typeof this.#pendingPage === 'number') {
			this.#page = Math.min(Math.max(0, this.#pendingPage), this.#pageCount - 1);
			this.#pendingPage = null;
		} else if (this.#pendingRatio !== null) {
			this.#page = Math.min(
				this.#pageCount - 1,
				Math.max(0, Math.round(this.#pendingRatio * this.#pageCount))
			);
			this.#pendingRatio = null;
		} else {
			this.#page = Math.min(this.#page, this.#pageCount - 1);
		}
	}

	async nextPage(): Promise<void> {
		if (this.#status !== 'ready' || this.#chapterStatus !== 'ready') return;

		if (this.#page + 1 < this.#pageCount) {
			this.#page += 1;
			this.save();
			return;
		}

		if (this.#chapterIndex + 1 < this.chapters.length) {
			await this.goToChapter(this.#chapterIndex + 1, 0);
		}
	}

	async previousPage(): Promise<void> {
		if (this.#status !== 'ready' || this.#chapterStatus !== 'ready') return;

		if (this.#page > 0) {
			this.#page -= 1;
			this.save();
			return;
		}

		if (this.#chapterIndex > 0) {
			await this.goToChapter(this.#chapterIndex - 1, 'last');
		}
	}

	async goToChapter(index: number, page: number | 'last' = 0): Promise<void> {
		if (!this.#book || this.#status !== 'ready') return;

		const target = Math.min(Math.max(0, Math.trunc(index)), this.chapters.length - 1);
		if (target === this.#chapterIndex) return;

		this.#chapterIndex = target;
		this.#chapterHtml = null;
		this.#chapterCss = '';
		this.#chapterError = null;

		const href = this.chapters[target]?.href;
		const cached = href ? this.#pageCounts.get(href) : undefined;

		this.#pageCount = cached ?? 1;
		if (page === 'last') {
			this.#page = cached ? cached - 1 : 0;
			this.#pendingPage = cached ? null : 'last';
		} else {
			this.#page = cached ? Math.min(page, cached - 1) : 0;
			this.#pendingPage = page;
		}
		this.#pendingRatio = null;

		await this.#loadChapter(target);
		this.save();
	}

	async goToHref(href: string): Promise<void> {
		const index = this.chapters.findIndex((chapter) => chapter.href === href);
		if (index >= 0) await this.goToChapter(index);
	}

	async retryChapter(): Promise<void> {
		if (!this.#book) return;
		await this.#loadChapter(this.#chapterIndex);
	}

	/** Écrit la position courante (appelé à chaque navigation et à la fermeture). */
	save(): void {
		const chapter = this.currentChapter;
		if (!chapter || !this.#book) return;

		this.#progress.set(this.#itemId, {
			chapter: chapter.href,
			page: this.#page,
			percentage: percentageForPosition(
				this.#book.chapterWeights,
				this.#chapterIndex,
				this.#page,
				this.#pageCount
			)
		});
	}

	destroy(): void {
		this.#book?.revoke?.();
	}

	#restorePosition(book: ReaderBook): void {
		this.#chapterIndex = 0;
		this.#page = 0;
		this.#pendingPage = null;
		this.#pendingRatio = null;

		const saved = this.#progress.get(this.#itemId);
		if (saved) {
			const index = book.chapters.findIndex((chapter) => chapter.href === saved.chapter);
			if (index >= 0) {
				this.#chapterIndex = index;
				this.#pendingPage = saved.page;
				return;
			}

			const position = positionForPercentage(book.chapterWeights, saved.percentage);
			this.#chapterIndex = position.chapterIndex;
			this.#pendingRatio = position.ratio;
			return;
		}

		if (typeof this.#initialPercentage === 'number') {
			const position = positionForPercentage(book.chapterWeights, this.#initialPercentage);
			this.#chapterIndex = position.chapterIndex;
			this.#pendingRatio = position.ratio;
		}
	}

	async #loadChapter(index: number): Promise<void> {
		const generation = ++this.#chapterGeneration;
		this.#chapterStatus = 'loading';
		this.#chapterError = null;

		try {
			const content = await this.#book!.readChapter(index);
			if (generation !== this.#chapterGeneration) return;

			this.#chapterHtml = content.html;
			this.#chapterCss = content.css;
			this.#chapterStatus = 'ready';
		} catch (error) {
			if (generation !== this.#chapterGeneration) return;

			this.#chapterStatus = 'error';
			this.#chapterError = error;
		}
	}
}

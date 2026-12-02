import { describe, expect, it } from 'bun:test';

import { EpubError } from '../../src/lib/books/epub.js';
import {
	BookReaderStore,
	type ReaderBook,
	type ReaderChapterContent
} from '../../src/lib/books/reader.svelte.js';
import { BookProgressStore } from '../../src/lib/books/progress.js';
import { memoryStorage } from '../helpers/memory-storage';

function fakeBook(options: { failChapter?: number } = {}): ReaderBook {
	const chapters = [
		{ href: 'chapter1.xhtml', label: 'Chapitre 1' },
		{ href: 'chapter2.xhtml', label: 'Chapitre 2' },
		{ href: 'chapter3.xhtml', label: 'Chapitre 3' }
	];

	return {
		chapters,
		toc: chapters.map((chapter, index) => ({
			label: chapter.label,
			href: chapter.href,
			chapterIndex: index,
			children: []
		})),
		chapterWeights: [100, 300, 100],
		async readChapter(index: number): Promise<ReaderChapterContent> {
			if (options.failChapter === index) throw new Error('chapitre illisible');
			return { html: `<p>Contenu ${index + 1}</p>`, css: 'p { margin: 0; }' };
		}
	};
}

function createStore(options: {
	storage?: ReturnType<typeof memoryStorage>;
	book?: ReaderBook;
	fail?: unknown;
	initialPercentage?: number | null;
} = {}) {
	const storage = options.storage ?? memoryStorage();
	const store = new BookReaderStore({
		itemId: 'book-1',
		storage,
		loadBook: options.fail
			? async () => {
					throw options.fail;
				}
			: async () => options.book ?? fakeBook(),
		initialPercentage: options.initialPercentage ?? null
	});

	return { store, storage };
}

describe('état du lecteur EPUB', () => {
	it('ouvre le livre et charge le premier chapitre', async () => {
		const { store } = createStore();
		await store.load();

		expect(store.status).toBe('ready');
		expect(store.chapterIndex).toBe(0);
		expect(store.page).toBe(0);
		expect(store.pageCount).toBe(1);
		expect(store.chapterStatus).toBe('ready');
		expect(store.chapterHtml).toContain('Contenu 1');
		expect(store.chapterCss).toContain('margin');
		expect(store.toc).toHaveLength(3);
	});

	it('tourne les pages et passe au chapitre suivant à la fin', async () => {
		const { store, storage } = createStore();
		await store.load();
		store.setPageCount(2);

		await store.nextPage();
		expect(store.page).toBe(1);

		await store.nextPage();
		expect(store.chapterIndex).toBe(1);
		expect(store.page).toBe(0);
		expect(store.chapterHtml).toContain('Contenu 2');

		expect(new BookProgressStore(storage).get('book-1')).toMatchObject({
			chapter: 'chapter2.xhtml',
			page: 0
		});
	});

	it('revient au chapitre précédent sur sa dernière page', async () => {
		const { store } = createStore();
		await store.load();
		store.setPageCount(2);
		await store.goToChapter(1);
		store.setPageCount(5);

		await store.previousPage();

		expect(store.chapterIndex).toBe(0);
		expect(store.page).toBe(2);
		expect(store.chapterHtml).toContain('Contenu 1');
	});

	it('navigue par la table des matières et relit la bonne position', async () => {
		const { store, storage } = createStore();
		await store.load();

		await store.goToChapter(2);
		store.setPageCount(3);
		await store.nextPage();
		store.save();

		expect(store.chapterIndex).toBe(2);
		expect(store.page).toBe(1);

		const { store: restored } = createStore({}, { storage });
		await restored.load();
		restored.setPageCount(3);

		expect(restored.chapterIndex).toBe(2);
		expect(restored.page).toBe(1);
		expect(restored.chapterHtml).toContain('Contenu 3');
	});

	it('reprend depuis le pourcentage du serveur quand le stockage local est vide', async () => {
		const { store } = createStore({ initialPercentage: 0.75 });
		await store.load();
		store.setPageCount(4);

		expect(store.chapterIndex).toBe(2);
		expect(store.page).toBe(2);
	});

	it('un EPUB corrompu met le lecteur en erreur, jamais un écran blanc', async () => {
		const { store } = createStore({}, { fail: new EpubError('corrupt', 'archive illisible') });
		await store.load();

		expect(store.status).toBe('error');
		expect(store.error).toBeInstanceOf(EpubError);
		expect(store.chapterHtml).toBeNull();
	});

	it('un chapitre illisible est signalé et peut être réessayé', async () => {
		const retryStore = new BookReaderStore({
			itemId: 'book-1',
			storage: memoryStorage(),
			loadBook: async () => fakeBook({ failChapter: 1 }),
			initialPercentage: null
		});

		await retryStore.load();
		await retryStore.goToChapter(1);

		expect(retryStore.status).toBe('ready');
		expect(retryStore.chapterStatus).toBe('error');
		expect(retryStore.chapterError).toBeInstanceOf(Error);
	});
});

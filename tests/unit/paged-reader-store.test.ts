import { describe, expect, it } from 'bun:test';

import { PagedReaderStore, PAGE_PROGRESS_KEY } from '../../src/lib/books/paged-reader.svelte.js';
import { BookProgressStore, BookReaderSettingsStore } from '../../src/lib/books/progress.js';
import { memoryStorage } from '../helpers/memory-storage';

function createStore(options: {
	storage?: ReturnType<typeof memoryStorage>;
	initialPercentage?: number | null;
	pageCount?: number;
	fail?: unknown;
	itemId?: string;
} = {}) {
	const storage = options.storage ?? memoryStorage();
	const store = new PagedReaderStore({
		itemId: options.itemId ?? 'comic-1',
		storage,
		initialPercentage: options.initialPercentage ?? null,
		load: options.fail
			? async () => {
					throw options.fail;
				}
			: async () => options.pageCount ?? 3
	});

	return { store, storage };
}

describe('état du lecteur paginé (PDF et CBZ)', () => {
	it('charge le nombre de pages et démarre sur la première', async () => {
		const { store } = createStore({ pageCount: 5 });
		await store.load();

		expect(store.status).toBe('ready');
		expect(store.pageCount).toBe(5);
		expect(store.page).toBe(0);
		expect(store.zoom).toBe(1);
		expect(store.direction).toBe('ltr');
	});

	it('avance et recule sans sortir des bornes', async () => {
		const { store } = createStore({ pageCount: 2 });
		await store.load();

		await store.previousPage();
		expect(store.page).toBe(0);

		await store.nextPage();
		expect(store.page).toBe(1);
		await store.nextPage();
		expect(store.page).toBe(1);

		await store.goToPage(99);
		expect(store.page).toBe(1);
		await store.goToPage(-4);
		expect(store.page).toBe(0);
	});

	it('borne le zoom et le remet à 1', async () => {
		const { store } = createStore();
		await store.load();

		store.zoomIn();
		expect(store.zoom).toBeGreaterThan(1);
		while (store.canZoomIn) store.zoomIn();
		expect(store.zoom).toBe(3);
		expect(store.canZoomIn).toBe(false);

		while (store.canZoomOut) store.zoomOut();
		expect(store.zoom).toBe(0.5);

		store.resetZoom();
		expect(store.zoom).toBe(1);
	});

	it('enregistre la page courante sous la clé #page du stockage EPUB', async () => {
		const { store, storage } = createStore({ pageCount: 3 });
		await store.load();
		await store.nextPage();
		store.save();

		expect(new BookProgressStore(storage).get('comic-1')).toMatchObject({
			chapter: PAGE_PROGRESS_KEY,
			page: 1,
			percentage: 0.5
		});
	});

	it('reprend la page enregistrée, sinon le pourcentage serveur', async () => {
		const storage = memoryStorage();
		new BookProgressStore(storage).set('comic-1', {
			chapter: PAGE_PROGRESS_KEY,
			page: 2,
			percentage: 1
		});

		const saved = createStore({ storage, pageCount: 3 });
		await saved.store.load();
		expect(saved.store.page).toBe(2);

		const fromServer = createStore({ initialPercentage: 0.5, pageCount: 3 });
		await fromServer.store.load();
		expect(fromServer.store.page).toBe(1);
	});

	it('ignore une page enregistrée hors des bornes', async () => {
		const storage = memoryStorage();
		new BookProgressStore(storage).set('comic-1', {
			chapter: PAGE_PROGRESS_KEY,
			page: 40,
			percentage: 1
		});

		const { store } = createStore({ storage, pageCount: 3 });
		await store.load();
		expect(store.page).toBe(2);
	});

	it('persiste le sens de lecture par livre', async () => {
		const storage = memoryStorage();
		const first = createStore({ storage });
		await first.store.load();

		first.store.toggleDirection();
		expect(first.store.direction).toBe('rtl');
		expect(new BookReaderSettingsStore(storage).get('comic-1')).toEqual({ direction: 'rtl' });

		const second = createStore({ storage });
		await second.store.load();
		expect(second.store.direction).toBe('rtl');
	});

	it('passe en erreur quand le fichier ne peut pas être ouvert', async () => {
		const { store } = createStore({ fail: new Error('fichier illisible') });
		await store.load();

		expect(store.status).toBe('error');
		expect(store.error).toBeInstanceOf(Error);
		expect(store.pageCount).toBe(0);
	});
});

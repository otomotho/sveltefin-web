import { describe, expect, it } from 'bun:test';

import type { BaseItemDto } from '../../src/lib/api/index.js';
import {
	BOOK_PROGRESS_STORAGE_KEY,
	BookProgressStore,
	percentageForPosition,
	positionForPercentage,
	resumePercentageFromItem
} from '../../src/lib/books/progress.js';
import { memoryStorage } from '../helpers/memory-storage';

describe('progression de lecture des livres', () => {
	it('stocke et relit la position par identifiant de livre', () => {
		const storage = memoryStorage();
		const store = new BookProgressStore(storage);

		store.set('book-1', { chapter: 'chapter2.xhtml', page: 3, percentage: 0.42 });
		store.set('book-2', { chapter: 'chapter1.xhtml', page: 0, percentage: 0.01 });

		expect(store.get('book-1')).toMatchObject({
			chapter: 'chapter2.xhtml',
			page: 3,
			percentage: 0.42
		});
		expect(store.get('book-2')?.chapter).toBe('chapter1.xhtml');
		expect(store.get('book-3')).toBeNull();

		// Une nouvelle instance relit le même tiroir : la clé est stable.
		expect(new BookProgressStore(storage).get('book-1')?.page).toBe(3);

		const raw = JSON.parse(storage.getItem(BOOK_PROGRESS_STORAGE_KEY) ?? '{}');
		expect(Object.keys(raw)).toEqual(['book-1', 'book-2']);
	});

	it('ignore un JSON corrompu ou une entrée invalide, sans jeter', () => {
		expect(new BookProgressStore(memoryStorage({ [BOOK_PROGRESS_STORAGE_KEY]: '{' })).get('book-1'))
			.toBeNull();

		const storage = memoryStorage({
			[BOOK_PROGRESS_STORAGE_KEY]: JSON.stringify({
				'book-1': { chapter: 42, page: -2, percentage: 'x' },
				'book-2': { chapter: '', page: 0, percentage: 1.8 }
			})
		});
		const store = new BookProgressStore(storage);

		expect(store.get('book-1')).toBeNull();
		expect(store.get('book-2')).toBeNull();
	});

	it('borne la position entre 0 et 1 et page à un entier positif', () => {
		const storage = memoryStorage();
		const store = new BookProgressStore(storage);

		store.set('book-1', { chapter: 'chapter1.xhtml', page: 2.7, percentage: 1.4 });

		expect(store.get('book-1')).toMatchObject({ page: 2, percentage: 1 });
	});

	it('calcule le pourcentage global à partir des poids des chapitres', () => {
		const weights = [100, 300, 100];

		expect(percentageForPosition(weights, 0, 0, 4)).toBe(0);
		expect(percentageForPosition(weights, 1, 0, 4)).toBe(0.2);
		expect(percentageForPosition(weights, 1, 2, 4)).toBe(0.5);
		expect(percentageForPosition(weights, 2, 2, 2)).toBe(1);
	});

	it('retrouve le chapitre et la fraction de page depuis un pourcentage', () => {
		const weights = [100, 300, 100];

		expect(positionForPercentage(weights, 0)).toEqual({ chapterIndex: 0, ratio: 0 });
		expect(positionForPercentage(weights, 0.3)).toEqual({ chapterIndex: 1, ratio: 1 / 6 });
		expect(positionForPercentage(weights, 0.95)).toEqual({ chapterIndex: 2, ratio: 0.75 });
	});

	it('utilise la progression serveur comme repli quand aucun local n’existe', () => {
		const item: BaseItemDto = {
			Id: 'book-1',
			UserData: { Key: 'book-1', PlaybackPositionTicks: 5_000_000_000 }
		};

		expect(resumePercentageFromItem(item)).toBe(0.5);
		expect(resumePercentageFromItem({ Id: 'book-2' })).toBeNull();
	});
});

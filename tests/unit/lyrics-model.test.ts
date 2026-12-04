import { describe, expect, it } from 'bun:test';

import {
	isSynchronized,
	lineIndexAt,
	normalizeLyrics,
	type LyricLineView
} from '#lib/lyrics/model.js';

function line(text: string, startTicks?: number | null): LyricLineView {
	return { text, startTicks: startTicks === undefined ? null : startTicks };
}

describe('paroles — modèle', () => {
	it('reconnaît des paroles synchronisées quand la première ligne porte un Start', () => {
		expect(isSynchronized([line('a', 0), line('b', 20_000_000)])).toBe(true);
		expect(isSynchronized([line('a', 1)])).toBe(true);
	});

	it('traite comme non synchronisées les paroles sans Start ou vides', () => {
		expect(isSynchronized([])).toBe(false);
		expect(isSynchronized([line('a'), line('b')])).toBe(false);
		expect(isSynchronized([line('a', null), line('b', 1)])).toBe(false);
	});

	it('trouve la ligne active à la position de lecture (bornes incluses)', () => {
		const lines = [line('a', 0), line('b', 20_000_000), line('c', 40_000_000)];

		// Avant la première ligne : aucune ligne active, comme `findLastIndex` (-1).
		expect(lineIndexAt(-1, lines)).toBe(-1);
		expect(lineIndexAt(0, lines)).toBe(0);
		expect(lineIndexAt(19_999_999, lines)).toBe(0);
		expect(lineIndexAt(20_000_000, lines)).toBe(1);
		expect(lineIndexAt(39_999_999, lines)).toBe(1);
		expect(lineIndexAt(40_000_000, lines)).toBe(2);
		expect(lineIndexAt(99_000_000, lines)).toBe(2);
	});

	it('ignore les Start non numériques sans casser l’index', () => {
		const lines = [line('a', 0), line('b', null), line('c', 40_000_000)];

		expect(lineIndexAt(30_000_000, lines)).toBe(0);
		expect(lineIndexAt(40_000_000, lines)).toBe(2);
	});

	it('normalise le DTO du serveur en lignes affichables', () => {
		expect(
			normalizeLyrics({
				Lyrics: [
					{ Text: 'Première ligne', Start: 0 },
					{ Text: 'Deuxième ligne' },
					{ Start: 3_000_000 }
				]
			})
		).toEqual([
			{ text: 'Première ligne', startTicks: 0 },
			{ text: 'Deuxième ligne', startTicks: null },
			{ text: '', startTicks: 3_000_000 }
		]);
		expect(normalizeLyrics(null)).toEqual([]);
		expect(normalizeLyrics({ Lyrics: undefined })).toEqual([]);
	});
});

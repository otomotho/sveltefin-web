import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

import { EpubBook, EpubError } from '../../src/lib/books/epub.js';

const FIXTURE = new URL('../fixtures/epub/sample.epub', import.meta.url);

function fixtureBytes(): Uint8Array {
	return new Uint8Array(readFileSync(FIXTURE));
}

describe('lecteur EPUB — ouverture de la fixture', () => {
	it('lit les métadonnées, la table des matières et les chapitres', async () => {
		const book = await EpubBook.open(fixtureBytes());

		expect(book.metadata).toMatchObject({
			title: 'Le Petit Serveur',
			author: 'Sveltefin',
			language: 'fr',
			direction: 'ltr'
		});
		expect(book.chapters.map((chapter) => chapter.href)).toEqual([
			'OEBPS/chapter1.xhtml',
			'OEBPS/chapter2.xhtml',
			'OEBPS/chapter3.xhtml'
		]);
		expect(book.chapters.map((chapter) => chapter.label)).toEqual([
			'Chapitre 1 — Le cluster',
			'Chapitre 2 — La bibliothèque',
			'Chapitre 3 — La reprise'
		]);
		expect(book.toc.map((entry) => entry.label)).toEqual([
			'Chapitre 1 — Le cluster',
			'Chapitre 2 — La bibliothèque',
			'Chapitre 3 — La reprise'
		]);
		expect(book.chapterWeights).toHaveLength(3);
		expect(book.chapterWeights.every((weight) => weight > 0)).toBe(true);
	});

	it('rend le chapitre demandé avec son texte et sa feuille de style', async () => {
		const book = await EpubBook.open(fixtureBytes());
		const chapter = await book.readChapter(1);

		expect(chapter.html).toContain('La bibliothèque du petit serveur');
		expect(chapter.css).toContain('font-family');
	});

	it('retire les scripts, gestionnaires inline et liens javascript du contenu', async () => {
		const book = await EpubBook.open(fixtureBytes());
		const chapter = await book.readChapter(1);

		expect(chapter.html).not.toMatch(/<script/i);
		expect(chapter.html).not.toMatch(/\bonerror\s*=/i);
		expect(chapter.html).not.toMatch(/javascript:/i);
		expect(chapter.html).not.toContain('window.parent');
		expect(chapter.html).toContain('Un lien qui ne doit rien faire');
	});

	it('résout un href de table des matières avec fragment ou chemin relatif', async () => {
		const book = await EpubBook.open(fixtureBytes());

		expect(book.chapterIndexForHref('chapter2.xhtml')).toBe(1);
		expect(book.chapterIndexForHref('./chapter2.xhtml#section')).toBe(1);
		expect(book.chapterIndexForHref('chapter9.xhtml')).toBe(-1);
	});

	it('rejette un fichier qui n’est pas un ZIP EPUB', async () => {
		try {
			await EpubBook.open(new TextEncoder().encode('pas un epub'));
			throw new Error('L’ouverture devait échouer.');
		} catch (error) {
			expect(error).toBeInstanceOf(EpubError);
			expect((error as EpubError).kind).toBe('corrupt');
		}
	});

	it('rejette un ZIP sans conteneur OPF', async () => {
		// Archive ZIP minimale valide mais sans META-INF/container.xml.
		const bytes = new Uint8Array([
			0x50, 0x4b, 0x05, 0x06, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
			0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00
		]);

		try {
			await EpubBook.open(bytes);
			throw new Error('L’ouverture devait échouer.');
		} catch (error) {
			expect(error).toBeInstanceOf(EpubError);
			expect((error as EpubError).kind).toBe('corrupt');
		}
	});
});

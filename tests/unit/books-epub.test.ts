import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

import { buildChapterDocument } from '../../src/lib/books/document.js';
import { EpubBook, EpubError } from '../../src/lib/books/epub.js';

const FIXTURE = new URL('../fixtures/epub/sample.epub', import.meta.url);
const CSS_BREAKOUT = '<</st</styleyle/style><scr<scriptipt>alert(1)</script>';

function fixtureBytes(): Uint8Array {
	return new Uint8Array(readFileSync(FIXTURE));
}

function chapterDocument(css: string): string {
	return buildChapterDocument({
		title: 'Test',
		language: 'fr',
		direction: 'ltr',
		html: '<p>ok</p>',
		css,
		background: '#ffffff',
		color: '#111111',
		colorScheme: 'light',
		fontSize: 18
	});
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

	it('supprime les séquences de sortie CSS jusqu’à point fixe', async () => {
		const book = await EpubBook.open(fixtureBytes());

		for (const index of [0, 1]) {
			const chapter = await book.readChapter(index);
			expect(chapter.css.toLowerCase()).not.toContain('</style');
			expect(chapter.css.toLowerCase()).not.toContain('<script');
		}
	});

	it('neutralise la sortie CSS dans le document du lecteur', async () => {
		const book = await EpubBook.open(fixtureBytes());
		const chapter = await book.readChapter(0);

		for (const html of [chapterDocument(chapter.css), chapterDocument(CSS_BREAKOUT)]) {
			expect(html).not.toMatch(/<script/i);
			expect(html.match(/<\/style>/gi) ?? []).toHaveLength(1);
		}
	});

	it('retire template, son contenu, les éléments SMIL et les points d’intégration SVG/MathML', async () => {
		const book = await EpubBook.open(fixtureBytes());
		const chapter = await book.readChapter(1);

		expect(chapter.html).not.toMatch(/<template\b/i);
		expect(chapter.html).not.toContain('template-marker');
		expect(chapter.html).not.toContain('__epubTemplateExecuted');
		for (const tag of ['animate', 'animateTransform', 'animateMotion', 'set', 'mpath']) {
			expect(chapter.html).not.toMatch(new RegExp(`<\\/?${tag}\\b`, 'i'));
		}
		expect(chapter.html).not.toMatch(/<foreignObject\b/i);
		expect(chapter.html).not.toContain('foreign-object-marker');
		expect(chapter.html).not.toMatch(/<annotation-xml\b/i);
		expect(chapter.html).not.toContain('annotation-marker');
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

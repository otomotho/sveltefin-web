import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

import { CbzBook } from '../../src/lib/books/cbz.js';
import { ZipError } from '../../src/lib/books/zip.js';

const SAMPLE = new URL('../fixtures/cbz/sample.cbz', import.meta.url);
const CORRUPT = new URL('../fixtures/cbz/corrupt.cbz', import.meta.url);

function bytesOf(url: URL): Uint8Array {
	return new Uint8Array(readFileSync(url));
}

describe('lecteur comics CBZ — archive de pages image', () => {
	it('ouvre la fixture et ordonne les pages image', async () => {
		const book = await CbzBook.open(bytesOf(SAMPLE));

		expect(book.pageNames).toEqual(['page-01.png', 'page-02.png', 'page-03.png']);
		expect(book.pageCount).toBe(3);
	});

	it('ignore les fichiers non image, les résidus macOS et les pages piégées', async () => {
		const book = await CbzBook.open(bytesOf(SAMPLE));
		const names = book.pageNames.join('|');

		expect(names).not.toContain('ComicInfo.xml');
		expect(names).not.toContain('evil.xhtml');
		expect(names).not.toContain('__MACOSX');
		expect(names).not.toContain('._page');
	});

	it('décompresse une page en PNG et crée une URL blob locale', async () => {
		const book = await CbzBook.open(bytesOf(SAMPLE));
		const page = await book.readPage(0);

		expect(page.mediaType).toBe('image/png');
		expect(page.bytes.byteLength).toBeGreaterThan(1000);
		expect(page.url.startsWith('blob:')).toBe(true);
		expect(page.width).toBe(600);
		expect(page.height).toBe(900);

		book.revoke();
	});

	it('lit chaque page demandée et pas seulement la première', async () => {
		const book = await CbzBook.open(bytesOf(SAMPLE));
		const first = await book.readPage(0);
		const third = await book.readPage(2);

		expect(third.bytes.byteLength).toBeGreaterThan(1000);
		expect(third.url).not.toBe(first.url);
		book.revoke();
	});

	it('rejette un fichier qui n’est pas un ZIP avec une erreur typée', async () => {
		try {
			await CbzBook.open(bytesOf(CORRUPT));
			throw new Error('L’ouverture devait échouer.');
		} catch (error) {
			expect(error).toBeInstanceOf(ZipError);
			expect((error as ZipError).kind).toBe('corrupt');
		}
	});

	it('rejette une archive sans aucune page image', async () => {
		const empty = new Uint8Array([
			// ZIP vide valide : EOCD seul, zéro entrée.
			0x50, 0x4b, 0x05, 0x06, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0
		]);

		try {
			await CbzBook.open(empty);
			throw new Error('L’ouverture devait échouer.');
		} catch (error) {
			expect(error).toBeInstanceOf(ZipError);
			expect((error as ZipError).kind).toBe('corrupt');
			expect((error as ZipError).message).toContain('image');
		}
	});

});

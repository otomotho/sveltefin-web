import { describe, expect, it } from 'bun:test';

import {
	UnsupportedBookFormatError,
	detectBookFormat,
	formatFromFileName
} from '../../src/lib/books/format.js';

describe('format de livre — détection depuis la fiche Jellyfin', () => {
	it('lit le Container du serveur en priorité, sans tenir compte de la casse', () => {
		expect(detectBookFormat({ Container: 'epub', Name: 'livre.pdf' })).toBe('epub');
		expect(detectBookFormat({ Container: 'PDF', Name: 'livre.epub' })).toBe('pdf');
		expect(detectBookFormat({ Container: '.CBZ', Name: 'livre.epub' })).toBe('cbz');
	});

	it('accepte les types MIME que le serveur renvoie parfois', () => {
		expect(detectBookFormat({ Container: 'application/epub+zip' })).toBe('epub');
		expect(detectBookFormat({ Container: 'application/pdf' })).toBe('pdf');
		expect(detectBookFormat({ Container: 'application/vnd.comicbook+zip' })).toBe('cbz');
	});

	it('retombe sur l’extension du nom puis du chemin', () => {
		expect(detectBookFormat({ Name: 'Le Petit Serveur.pdf' })).toBe('pdf');
		expect(detectBookFormat({ Name: 'comics.CBZ' })).toBe('cbz');
		expect(detectBookFormat({ Path: '/books/comics/sample.cbz' })).toBe('cbz');
	});

	it('renvoie null pour un format inconnu ou absent', () => {
		expect(detectBookFormat(null)).toBeNull();
		expect(detectBookFormat({})).toBeNull();
		expect(detectBookFormat({ Container: 'mobi', Name: 'livre.mobi' })).toBeNull();
	});

	it('extrait le format d’un nom de fichier', () => {
		expect(formatFromFileName('a/b/c.PDF')).toBe('pdf');
		expect(formatFromFileName('sans-extension')).toBeNull();
		expect(formatFromFileName('archive.cbr')).toBeNull();
	});

	it('signale un format non pris en charge avec une erreur typée', () => {
		const error = new UnsupportedBookFormatError('mobi');

		expect(error).toBeInstanceOf(Error);
		expect(error.kind).toBe('unsupported');
		expect(error.format).toBe('mobi');
		expect(error.message).toContain('mobi');
	});
});

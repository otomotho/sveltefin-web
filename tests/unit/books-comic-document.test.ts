import { describe, expect, it } from 'bun:test';

import { buildComicPageDocument } from '../../src/lib/books/document.js';

const OPTIONS = {
	title: 'Comics',
	direction: 'ltr' as const,
	background: 'var(--reader-bg)',
	color: 'var(--reader-color)',
	colorScheme: 'dark' as const,
	imageUrl: 'blob:http://127.0.0.1/1234',
	imageAlt: 'Page 1 / 3'
};

describe('document d’une page de comics', () => {
	it('coupe scripts, réseau et formulaires par CSP', () => {
		const html = buildComicPageDocument(OPTIONS);

		expect(html).toContain("default-src 'none'");
		expect(html).toContain('img-src blob: data:');
		expect(html).not.toMatch(/<script/i);
		expect(html).not.toMatch(/\son[a-z]+\s*=/i);
	});

	it('ne rend que l’image de la page, sans HTML de l’archive', () => {
		const html = buildComicPageDocument(OPTIONS);

		expect(html).toContain('<img id="comic-page"');
		expect(html).toContain('src="blob:http://127.0.0.1/1234"');
		expect(html).not.toContain('<p>');
	});

	it('échappe le texte alternatif et l’URL', () => {
		const html = buildComicPageDocument({
			...OPTIONS,
			imageAlt: '<script>alert(1)</script>',
			imageUrl: 'blob:http://127.0.0.1/"><script>alert(1)</script>'
		});

		expect(html).not.toMatch(/<script/i);
		expect(html).toContain('&lt;script&gt;');
	});

	it('porte le sens de lecture sur le document', () => {
		expect(buildComicPageDocument(OPTIONS)).not.toContain('dir="rtl"');
		expect(buildComicPageDocument({ ...OPTIONS, direction: 'rtl' })).toContain('dir="rtl"');
	});
});

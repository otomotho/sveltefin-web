import { describe, expect, it } from 'bun:test';
import {
	assertRelativeOnly,
	findAbsoluteReferences,
	relativizeFallback,
	relativizePath
} from '../../scripts/relativize-fallback.mjs';

describe('relativizePath', () => {
	it('retire la base puis la barre initiale', () => {
		expect(relativizePath('/web/_app/x.js', '/web')).toBe('_app/x.js');
		expect(relativizePath('/_app/x.js', '')).toBe('_app/x.js');
	});

	it('laisse un chemin déjà relatif intact', () => {
		expect(relativizePath('_app/x.js', '/web')).toBe('_app/x.js');
	});
});

describe('relativizeFallback', () => {
	it('réécrit les attributs href/src absolus', () => {
		const html = '<link href="/web/_app/a.css"><script src="/web/_app/b.js"></script>';

		expect(relativizeFallback(html, { base: '/web' })).toBe(
			'<link href="_app/a.css"><script src="_app/b.js"></script>'
		);
	});

	it('réécrit les imports dynamiques en ./', () => {
		const html = '<script>import("/web/_app/entry.js");</script>';

		expect(relativizeFallback(html, { base: '/web' })).toBe(
			'<script>import("./_app/entry.js");</script>'
		);
	});

	it('ne touche pas un fallback déjà relatif', () => {
		const html = '<link href="_app/a.css"><script>import("./_app/b.js");</script>';

		expect(relativizeFallback(html, { base: '/web' })).toBe(html);
	});
});

describe('assertRelativeOnly', () => {
	it('accepte un HTML relatif', () => {
		expect(() => assertRelativeOnly('<link href="_app/a.css">')).not.toThrow();
	});

	it('échoue si un absolu subsiste', () => {
		expect(() => assertRelativeOnly("<a href='/_app/x'>")).toThrow(/Chemins absolus restants/);
		expect(findAbsoluteReferences("<a href='/_app/x'>")).toHaveLength(1);
	});
});

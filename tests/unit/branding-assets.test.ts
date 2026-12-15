import { describe, expect, it } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('../..', import.meta.url).pathname;

function pngSize(path: string): { width: number; height: number } {
	const bytes = readFileSync(path);
	expect(bytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
	return {
		width: bytes.readUInt32BE(16),
		height: bytes.readUInt32BE(20)
	};
}

describe('assets de marque Sveltefin', () => {
	it('fournit le logo vectoriel et le favicon compact', () => {
		const logo = readFileSync(join(ROOT, 'static/logo.svg'), 'utf8');
		const favicon = readFileSync(join(ROOT, 'static/favicon.svg'), 'utf8');

		expect(logo).toContain('<svg');
		expect(logo).toContain('viewBox="0 0 512 512"');
		expect(favicon).toContain('<svg');
		expect(favicon).toContain('viewBox="0 0 64 64"');
	});

	it('fournit les PNG aux dimensions attendues et un ICO multi-tailles', () => {
		const expected: Array<[string, number, number]> = [
			['static/favicon-16x16.png', 16, 16],
			['static/favicon-32x32.png', 32, 32],
			['static/apple-touch-icon.png', 180, 180],
			['static/icons/icon-192.png', 192, 192],
			['static/icons/icon-512.png', 512, 512],
			['static/icons/icon-maskable-192.png', 192, 192],
			['static/icons/icon-maskable-512.png', 512, 512]
		];

		for (const [file, width, height] of expected) {
			const path = join(ROOT, file);
			expect(existsSync(path)).toBe(true);
			expect(pngSize(path)).toEqual({ width, height });
		}

		const ico = readFileSync(join(ROOT, 'static/favicon.ico'));
		expect(ico.readUInt16LE(0)).toBe(0);
		expect(ico.readUInt16LE(2)).toBe(1);
		expect(ico.readUInt16LE(4)).toBeGreaterThanOrEqual(3);
	});

	it('déclare des icônes existantes et valides dans le manifeste', () => {
		const manifest = JSON.parse(readFileSync(join(ROOT, 'static/manifest.json'), 'utf8')) as {
			icons: Array<{ src: string; sizes: string; type: string; purpose?: string }>;
		};
		const svg = manifest.icons.find((icon) => icon.type === 'image/svg+xml');
		const png = manifest.icons.filter((icon) => icon.type === 'image/png');

		expect(svg).toMatchObject({ src: 'favicon.svg', sizes: 'any' });
		expect(png.map((icon) => `${icon.src}:${icon.sizes}:${icon.purpose ?? 'any'}`)).toEqual([
			'icons/icon-192.png:192x192:any',
			'icons/icon-512.png:512x512:any',
			'icons/icon-maskable-192.png:192x192:maskable',
			'icons/icon-maskable-512.png:512x512:maskable'
		]);

		for (const icon of manifest.icons) {
			expect(existsSync(join(ROOT, 'static', icon.src))).toBe(true);
			if (icon.type === 'image/png') {
				const [w, h] = icon.sizes.split('x').map(Number);
				expect(pngSize(join(ROOT, 'static', icon.src))).toEqual({ width: w, height: h });
			}
		}
	});

	it('référence les favicons et l’icône Apple dans le layout, et le logo dans le header', () => {
		const layout = readFileSync(join(ROOT, 'src/routes/+layout.svelte'), 'utf8');
		const header = readFileSync(join(ROOT, 'src/lib/layout/AppHeader.svelte'), 'utf8');

		expect(layout).toContain('rel="icon"');
		expect(layout).toContain('favicon.svg');
		expect(layout).toContain('favicon-32x32.png');
		expect(layout).toContain('favicon-16x16.png');
		expect(layout).toContain('rel="apple-touch-icon"');
		expect(layout).toContain('apple-touch-icon.png');
		expect(header).toContain('logo.svg');
		expect(header).not.toContain('BRAND_MARK');
	});
});

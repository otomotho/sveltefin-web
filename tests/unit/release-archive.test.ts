import { describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';

import { createTarGz, packageRelease, sha256 } from '../../scripts/release.mjs';

/** Lit les noms de fichiers d'un tar (en-têtes ustar, corps ignorés). */
function tarNames(tarball: Buffer): string[] {
	const tar = gunzipSync(tarball);
	const names: string[] = [];
	for (let offset = 0; offset + 512 <= tar.length;) {
		const header = tar.subarray(offset, offset + 512);
		if (header.every((byte) => byte === 0)) break;
		const name = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
		const prefix = header.subarray(345, 500).toString('utf8').replace(/\0.*$/, '');
		const size = parseInt(header.subarray(124, 136).toString('ascii').replace(/\0.*$/, ''), 8);
		if (name) names.push(prefix ? `${prefix}/${name}` : name);
		offset += 512 + Math.ceil(size / 512) * 512;
	}
	return names;
}

describe('archive de release', () => {
	it('produit un tar.gz déterministe, trié, avec des métadonnées figées', () => {
		const dir = mkdtempSync(join(tmpdir(), 'sveltefin-tar-'));
		try {
			writeFileSync(join(dir, 'b.txt'), 'b');
			writeFileSync(join(dir, 'a.txt'), 'a');
			const entries = [
				{ path: join(dir, 'b.txt'), name: 'z/b.txt' },
				{ path: join(dir, 'a.txt'), name: 'a.txt' }
			];
			const first = createTarGz(entries, 1_760_000_000);
			const second = createTarGz([...entries].reverse(), 1_760_000_000);
			expect(sha256(first)).toBe(sha256(second));
			expect(tarNames(first)).toEqual(['a.txt', 'z/b.txt']);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	it('assemble build/ + documents + SBOM + empreintes', () => {
		const root = mkdtempSync(join(tmpdir(), 'sveltefin-release-'));
		try {
			const buildDir = join(root, 'build');
			const distDir = join(root, 'dist');
			mkdirSync(join(buildDir, 'assets'), { recursive: true });
			mkdirSync(distDir, { recursive: true });
			writeFileSync(
				join(buildDir, 'index.html'),
				'<!doctype html>\n<html lang="fr" data-app-version="13.0.0"><body></body></html>\n'
			);
			writeFileSync(join(buildDir, 'version.json'), '{"version":"13.0.0"}\n');
			writeFileSync(join(buildDir, 'assets', 'app.js'), 'console.log(1);');
			const docs: Record<string, string> = {};
			for (const name of ['LICENSE', 'NOTICE', 'README.md', 'PARITY.md', 'CHANGELOG.md']) {
				docs[name] = join(root, name);
				writeFileSync(docs[name], `${name}\n`);
			}
			const sbom = join(root, 'sbom.cyclonedx.json');
			writeFileSync(sbom, '{"bomFormat":"CycloneDX"}');

			const result = packageRelease({
				version: '13.0.0',
				buildDir,
				distDir,
				docs,
				sbom,
				notice: null,
				mtime: 1_760_000_000
			});

			expect(result.archive.endsWith('sveltefin-web-13.0.0.tar.gz')).toBe(true);
			const names = tarNames(readFileSync(result.archive));
			for (const expected of [
				'index.html',
				'version.json',
				'assets/app.js',
				'LICENSE',
				'NOTICE',
				'README.md',
				'PARITY.md',
				'CHANGELOG.md',
				'sbom.cyclonedx.json'
			]) {
				expect(names).toContain(expected);
			}
			expect(result.sums).toContain('sveltefin-web-13.0.0.tar.gz');
			expect(result.sums).toContain('sbom.cyclonedx.json');
			expect(result.sums).toMatch(/^[0-9a-f]{64} {2}sveltefin-web-13\.0\.0\.tar\.gz$/m);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it('refuse un build qui ne porte pas la version attendue', () => {
		const root = mkdtempSync(join(tmpdir(), 'sveltefin-release-'));
		try {
			const buildDir = join(root, 'build');
			mkdirSync(buildDir, { recursive: true });
			writeFileSync(join(buildDir, 'index.html'), '<html></html>');
			writeFileSync(join(buildDir, 'version.json'), '{"version":"13.0.0"}\n');
			expect(() =>
				packageRelease({
					version: '13.0.0',
					buildDir,
					distDir: join(root, 'dist'),
					docs: {},
					mtime: 0
				})
			).toThrow(/data-app-version/);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});

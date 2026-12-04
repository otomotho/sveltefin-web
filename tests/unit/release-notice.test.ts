import { describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { collectPackages, renderNotice } from '../../scripts/generate-notice.mjs';

describe('NOTICE des dépendances', () => {
	it('liste chaque paquet une fois, trié, avec sa licence déclarée', () => {
		const text = renderNotice([
			{ name: 'hls.js', version: '1.7.4', license: 'Apache-2.0' },
			{ name: '@jellyfin/sdk', version: '1.0.2', license: 'MPL-2.0' }
		]);
		expect(text).toContain('2 paquet(s)');
		expect(text).toContain('| @jellyfin/sdk | 1.0.2 | MPL-2.0 |');
		expect(text).toContain('| hls.js | 1.7.4 | Apache-2.0 |');
		expect(text.indexOf('@jellyfin/sdk')).toBeLessThan(text.indexOf('| hls.js'));
	});

	it('lit les paquets installés, y compris les scopes et les imbriqués', () => {
		const root = mkdtempSync(join(tmpdir(), 'sveltefin-notice-'));
		try {
			const writePackage = (path: string, manifest: object) => {
				mkdirSync(path, { recursive: true });
				writeFileSync(join(path, 'package.json'), JSON.stringify(manifest));
			};
			const modules = join(root, 'node_modules');
			writePackage(join(modules, 'hls.js'), {
				name: 'hls.js',
				version: '1.7.4',
				license: 'Apache-2.0'
			});
			writePackage(join(modules, '@scope', 'pkg'), {
				name: '@scope/pkg',
				version: '2.0.0',
				licenses: [{ type: 'MIT' }]
			});
			writePackage(join(modules, 'hls.js', 'node_modules', 'dep'), {
				name: 'dep',
				version: '0.1.0',
				license: { type: 'ISC' }
			});

			const packages = [...collectPackages(modules).values()].sort((a, b) =>
				a.name.localeCompare(b.name, 'en')
			);
			expect(packages).toEqual([
				{ name: '@scope/pkg', version: '2.0.0', license: 'MIT' },
				{ name: 'dep', version: '0.1.0', license: 'ISC' },
				{ name: 'hls.js', version: '1.7.4', license: 'Apache-2.0' }
			]);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});

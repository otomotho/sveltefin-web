import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import { createTarGz, packageOciContext } from './release.mjs';

/** Archive minimale : les fichiers que l'image doit contenir. */
function makeArchive(root, names = ['index.html', 'version.json', 'LICENSE', 'NOTICE']) {
	const stage = join(root, 'stage');
	mkdirSync(stage, { recursive: true });

	const entries = names.map((name) => {
		const path = join(stage, name);
		writeFileSync(path, `contenu ${name}`);
		return { path, name };
	});

	const archive = join(root, 'sveltefin-web-1.0.0.tar.gz');
	writeFileSync(archive, createTarGz(entries, 0));
	return archive;
}

describe('contexte de l’image OCI', () => {
	it('extrait l’archive et expose le client sous web/', () => {
		const root = mkdtempSync(join(tmpdir(), 'sf-oci-'));
		try {
			const archive = makeArchive(root);
			const { contextDir, webDir } = packageOciContext({
				archive,
				distDir: join(root, 'dist')
			});

			assert.equal(contextDir, join(root, 'dist', 'oci'));
			for (const name of ['index.html', 'version.json', 'LICENSE', 'NOTICE']) {
				assert.equal(existsSync(join(webDir, name)), true, name);
			}
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it('refuse un contexte sans licence', () => {
		const root = mkdtempSync(join(tmpdir(), 'sf-oci-'));
		try {
			const archive = makeArchive(root, ['index.html', 'version.json']);
			assert.throws(
				() => packageOciContext({ archive, distDir: join(root, 'dist') }),
				/LICENSE absent/
			);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});

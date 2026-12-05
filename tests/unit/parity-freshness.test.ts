import { afterAll, describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { buildManifest } from '../../scripts/generate-i18n.mjs';

const ROOT = resolve(import.meta.dir, '../..');
const SCRIPT = join(ROOT, 'scripts/parity-freshness.mjs');
const tempDirs: string[] = [];

afterAll(() => {
	for (const directory of tempDirs) rmSync(directory, { recursive: true, force: true });
});

function run(root: string) {
	const result = spawnSync(process.execPath, [SCRIPT, '--root', root], {
		cwd: ROOT,
		encoding: 'utf8'
	});
	return {
		status: result.status,
		stdout: String(result.stdout),
		stderr: String(result.stderr)
	};
}

/**
 * Dépôt minimal, cohérent, sans référence sur disque : les artefacts qui en
 * dépendent sont ignorés, les autres (api-catalog, manifeste de routes,
 * locales.generated.ts, pin version.json) sont vérifiables hors ligne.
 */
function makeRepo(): string {
	const dir = mkdtempSync(join(tmpdir(), 'parity-freshness-'));
	tempDirs.push(dir);
	for (const folder of ['src/strings', 'src/lib/i18n', 'src/lib/router', 'parity']) {
		mkdirSync(join(dir, folder), { recursive: true });
	}

	writeFileSync(join(dir, 'src/strings/en-us.json'), '{}\n');
	writeFileSync(join(dir, 'src/strings/fr.json'), '{}\n');
	writeFileSync(join(dir, 'src/lib/i18n/locales.generated.ts'), buildManifest(['en-us', 'fr']));

	const api = [
		{ name: 'alpha', kind: 'method', files: ['src/a.ts'] },
		{ name: 'beta', kind: 'property', files: ['src/b.ts'] }
	];
	writeFileSync(join(dir, 'parity/api.json'), `${JSON.stringify(api, null, 2)}\n`);
	writeFileSync(
		join(dir, 'parity/api-catalog.json'),
		`${JSON.stringify(
			api.map((entry) => ({
				member: entry.name,
				title: entry.name,
				status: 'local',
				reason: 'fixture'
			})),
			null,
			2
		)}\n`
	);
	writeFileSync(
		join(dir, 'parity/routes.json'),
		`${JSON.stringify([{ path: '/home', category: 'user', variants: [] }], null, 2)}\n`
	);

	// Le pin et la version viennent du dépôt réel : le test ne doit pas casser au
	// prochain bump de la référence.
	const pin = JSON.parse(readFileSync(join(ROOT, 'src/lib/router/routes.manifest.json'), 'utf8'))
		.reference as string;
	writeFileSync(
		join(dir, 'src/lib/router/routes.manifest.json'),
		`${JSON.stringify(
			{
				reference: pin,
				screens: [
					{
						id: 'home',
						path: 'home',
						group: 'public',
						access: 'public',
						kind: 'async',
						title: 'Home'
					}
				],
				auxiliary: []
			},
			null,
			'\t'
		)}\n`
	);
	writeFileSync(join(dir, 'version.json'), readFileSync(join(ROOT, 'version.json')));
	return dir;
}

describe('parity-freshness (#200)', () => {
	test('artefacts cohérents → sortie 0', () => {
		const result = run(makeRepo());
		expect(result.stderr).toBe('');
		expect(result.status).toBe(0);
		expect(result.stdout).toContain('parity-freshness : 4 artefact(s) à jour');
	});

	test('locales.generated.ts modifié d’une ligne → échec avec commande et diff', () => {
		const dir = makeRepo();
		const target = join(dir, 'src/lib/i18n/locales.generated.ts');
		const source = readFileSync(target, 'utf8').replace("code: 'fr'", "code: 'fr-FR'");
		writeFileSync(target, source);

		const result = run(dir);
		expect(result.status).toBe(1);
		expect(result.stderr).toContain('✗ src/lib/i18n/locales.generated.ts');
		expect(result.stderr).toContain('Commande : node scripts/generate-i18n.mjs');
		expect(result.stderr).toContain("− 13: \t{ file: 'fr', code: 'fr' }");
		expect(result.stderr).toContain("+ 13: \t{ file: 'fr', code: 'fr-FR' }");
	});

	test('version.json avancé sans aligner le pin du manifeste → échec explicite', () => {
		const dir = makeRepo();
		const target = join(dir, 'version.json');
		const version = JSON.parse(readFileSync(target, 'utf8'));
		version.reference.commit = '1111111111111111111111111111111111111111';
		writeFileSync(target, `${JSON.stringify(version, null, '\t')}\n`);

		const result = run(dir);
		expect(result.status).toBe(1);
		expect(result.stderr).toContain('✗ src/lib/router/routes.manifest.json');
		expect(result.stderr).toContain('aligner le champ « reference » sur le pin');
	});

	test('version.json invalide → échec explicite', () => {
		const dir = makeRepo();
		const target = join(dir, 'version.json');
		const version = JSON.parse(readFileSync(target, 'utf8'));
		version.reference.commit = 'pas-un-sha';
		writeFileSync(target, `${JSON.stringify(version, null, '\t')}\n`);

		const result = run(dir);
		expect(result.status).toBe(1);
		expect(result.stderr).toContain('✗ version.json');
		expect(result.stderr).toContain('version.json invalide');
		expect(result.stderr).toContain('Commande : node scripts/parity-inventory.mjs');
	});
});

describe('parity-freshness sur le dépôt réel', () => {
	test('le dépôt committé est à jour', () => {
		const result = run(ROOT);
		if (result.status !== 0) throw new Error(`${result.stdout}${result.stderr}`);
		expect(result.stdout).toContain('parity-freshness :');
	});
});

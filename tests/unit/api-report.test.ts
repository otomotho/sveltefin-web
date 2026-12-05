import { describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '../..');

describe('gate contrat API (#76)', () => {
	test('chaque entrée de parity/api.json a exactement une ligne de catalogue', () => {
		const api = JSON.parse(readFileSync(join(ROOT, 'parity/api.json'), 'utf8')) as Array<{
			name: string;
		}>;
		const catalog = JSON.parse(readFileSync(join(ROOT, 'parity/api-catalog.json'), 'utf8')) as Array<{
			member: string;
			status: string;
		}>;

		expect(catalog).toHaveLength(api.length);
		expect(new Set(catalog.map((entry) => entry.member)).size).toBe(api.length);
		for (const entry of api) {
			expect(catalog.some((line) => line.member === entry.name)).toBe(true);
		}
		for (const line of catalog) {
			expect(['exercised', 'local', 'not-exercisable']).toContain(line.status);
		}
	});

	test('le rapport est à jour et le gate --check passe', () => {
		const result = spawnSync('node', ['scripts/api-report.mjs', '--check'], {
			cwd: ROOT,
			encoding: 'utf8'
		});
		if (result.status !== 0) {
			throw new Error(`${result.stdout}${result.stderr}`);
		}
		expect(result.stdout).toContain('api-report: OK (107 entrées');
	});
});

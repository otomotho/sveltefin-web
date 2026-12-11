import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
	REPO_ROOT,
	assertTag,
	formatVersionJson,
	parseTag,
	readVersion,
	stampHtml
} from '../../scripts/version.mjs';

describe('version.json — source unique', () => {
	const info = readVersion();

	it('est un semver et déclare la référence exacte', () => {
		// La base suit la release amont ; un suffixe `+N` est une révision de
		// notre client (build metadata), jamais un numéro que l'amont publierait.
		expect(info.version).toMatch(/^\d+\.\d+\.\d+(?:\+[0-9A-Za-z.-]+)?$/);
		expect(info.version.split('+')[0]).toBe(info.reference.version);
		expect(info.reference.commit).toMatch(/^[0-9a-f]{40}$/);
		expect(info.license).toBe('GPL-2.0-or-later');
		expect(info.compatibility.jellyfinServer).toBe('12.4.x');
	});

	it('correspond au commit de référence de PARITY.md', () => {
		const parity = readFileSync(join(REPO_ROOT, 'PARITY.md'), 'utf8');
		expect(parity).toContain(info.reference.commit);
		expect(parity).toContain(info.reference.date);
	});

	it('se sérialise de façon stable', () => {
		expect(formatVersionJson(info)).toBe(readFileSync(join(REPO_ROOT, 'version.json'), 'utf8'));
	});
});

describe('tags de release', () => {
	it('accepte le tag de la version courante', () => {
		const info = readVersion();
		expect(parseTag(`v${info.version}`)).toBe(info.version);
		expect(assertTag(`v${info.version}`)).toBe(info.version);
	});

	it('refuse un tag mal formé ou une autre version', () => {
		expect(() => parseTag('13.0.0')).toThrow(/tag invalide/);
		expect(() => parseTag('v13.0')).toThrow(/tag invalide/);
		expect(() => assertTag('v99.0.0')).toThrow(/ne correspond pas/);
	});
});

describe('estampille HTML', () => {
	it('ajoute data-app-version sur <html> et reste idempotente', () => {
		const stamped = stampHtml('<!doctype html>\n<html lang="fr">\n', '13.0.0');
		expect(stamped).toContain('<html lang="fr" data-app-version="13.0.0">');
		expect(stampHtml(stamped, '13.0.0')).toBe(stamped);
		expect(stampHtml(stamped, '13.0.1')).toContain('data-app-version="13.0.1"');
		expect(stampHtml(stamped, '13.0.1')).not.toContain('data-app-version="13.0.0"');
	});
});

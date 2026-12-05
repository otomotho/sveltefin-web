#!/usr/bin/env node
/**
 * Génère `src/lib/i18n/locales.generated.ts` depuis `src/strings/*.json`.
 *
 * Chaque catalogue est exposé par un `import()` littéral : Vite en fait un chunk séparé,
 * donc le démarrage ne télécharge que la locale active (et en-us), pas les 109 fichiers.
 *
 * Usage : node scripts/generate-i18n.mjs [--check]
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pinnedReference } from './reference.mjs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const STRINGS = join(ROOT, 'src/strings');
const TARGET = join(ROOT, 'src/lib/i18n/locales.generated.ts');

/**
 * @param {string} name
 * @returns {string}
 */
const normalize = (name) => name.replaceAll('_', '-').toLowerCase();

/**
 * Rend `locales.generated.ts` depuis la liste des catalogues (sans extension).
 * Pur : n'écrit rien, ce qui permet la comparaison en mémoire de
 * `scripts/parity-freshness.mjs`.
 *
 * @param {string[]} files
 * @returns {string}
 */
export function buildManifest(files) {
	const entries = files.map((file) => ({ file, code: normalize(file) }));
	const codeToFile = new Map();
	for (const entry of entries) {
		if (!codeToFile.has(entry.code)) codeToFile.set(entry.code, entry.file);
	}

	const lines = [
		'// AUTO-GENERATED — ne pas éditer à la main.',
		`// Source : src/strings/*.json (jellyfin/jellyfin-web@${pinnedReference().shortCommit}, GPL-2.0 — voir NOTICE).`,
		'// Régénérer : node scripts/generate-i18n.mjs',
		"import type { Catalog } from './types.js';",
		'',
		'export interface LocaleFile {',
		'\treadonly file: string;',
		'\treadonly code: string;',
		'}',
		'',
		'export const LOCALE_FILES: readonly LocaleFile[] = [',
		...entries.map((entry) => `\t{ file: '${entry.file}', code: '${entry.code}' },`),
		'];',
		'',
		'/** Codes BCP 47 normalisés, uniques (`en_US` et `en-us` partagent `en-us`). */',
		'export const SUPPORTED_LOCALES: ReadonlySet<string> = new Set([',
		...[...codeToFile.keys()].map((code) => `\t'${code}',`),
		']);',
		'',
		'type CatalogModule = { default: Catalog };',
		'type CatalogLoader = () => Promise<CatalogModule>;',
		'',
		'const FILE_LOADERS: Readonly<Record<string, CatalogLoader>> = {',
		...entries.map(
			(entry) => `\t'${entry.file}': () => import('../../strings/${entry.file}.json'),`
		),
		'};',
		'',
		'const CODE_TO_FILE: Readonly<Record<string, string>> = {',
		...[...codeToFile].map(([code, file]) => `\t'${code}': '${file}',`),
		'};',
		'',
		'/** Charge le catalogue brut d’un fichier (même vide, comme ar_SA dans la référence). */',
		'export async function loadLocaleFile(file: string): Promise<Catalog> {',
		'\tconst load = FILE_LOADERS[file];',
		'\tif (!load) return {};',
		'\tconst module = await load();',
		'\treturn module.default ?? {};',
		'}',
		'',
		'/** Charge la locale normalisée (`fr`, `pt-br`, `en-us`). Inconnue → objet vide. */',
		'export async function loadCatalog(code: string): Promise<Catalog> {',
		'\tconst file = CODE_TO_FILE[normalizeLocaleName(code)];',
		'\treturn file ? loadLocaleFile(file) : {};',
		'}',
		'',
		'export function normalizeLocaleName(code: string): string {',
		"\treturn code.replaceAll('_', '-').toLowerCase();",
		'}',
		''
	];

	return lines.join('\n');
}

/**
 * Noms de fichiers de `src/strings/` (sans extension), triés : c'est l'entrée du
 * manifeste généré. Exporté pour `scripts/parity-freshness.mjs` (comparaison en
 * mémoire) et pour les tests.
 *
 * @param {string} [dir]
 * @returns {string[]}
 */
export function readLocaleFiles(dir = STRINGS) {
	return readdirSync(dir)
		.filter((name) => name.endsWith('.json'))
		.map((name) => name.slice(0, -'.json'.length))
		.sort();
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

// Garde `main` : importer ce module (freshness, tests) ne doit jamais réécrire le
// fichier généré.
if (isMain) {
	const files = readLocaleFiles();
	const output = buildManifest(files);

	if (process.argv.includes('--check')) {
		let current = '';
		try {
			current = readFileSync(TARGET, 'utf8');
		} catch {
			// Fichier absent : c'est une dérive.
		}
		if (current !== output) {
			console.error('locales.generated.ts est périmé : lancer node scripts/generate-i18n.mjs');
			process.exitCode = 1;
		}
	} else {
		writeFileSync(TARGET, output);
		console.log(`${files.length} locales → src/lib/i18n/locales.generated.ts`);
	}
}

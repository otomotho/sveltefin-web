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
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const STRINGS = join(ROOT, 'src/strings');
const TARGET = join(ROOT, 'src/lib/i18n/locales.generated.ts');

const normalize = (name) => name.replaceAll('_', '-').toLowerCase();

export function buildManifest(files) {
	const entries = files.map((file) => ({ file, code: normalize(file) }));
	const codeToFile = new Map();
	for (const entry of entries) {
		if (!codeToFile.has(entry.code)) codeToFile.set(entry.code, entry.file);
	}

	const lines = [
		'// AUTO-GENERATED — ne pas éditer à la main.',
		'// Source : src/strings/*.json (jellyfin/jellyfin-web@6d967b1, GPL-2.0 — voir NOTICE).',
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

const files = readdirSync(STRINGS)
	.filter((name) => name.endsWith('.json'))
	.map((name) => name.slice(0, -'.json'.length))
	.sort();

const output = buildManifest(files);

if (process.argv.includes('--check')) {
	const current = readFileSync(TARGET, 'utf8');
	if (current !== output) {
		console.error('locales.generated.ts est périmé : lancer node scripts/generate-i18n.mjs');
		process.exitCode = 1;
	}
} else {
	writeFileSync(TARGET, output);
	console.log(`${files.length} locales → src/lib/i18n/locales.generated.ts`);
}

#!/usr/bin/env node
/**
 * Contrôle CI de l'i18n.
 *
 * 1. chaque clé littérale utilisée par `src/**` (`t('Clé')`, `$t('Clé')`) existe dans
 *    `src/strings/en-us.json` ou dans la surcouche `src/lib/i18n/app-strings.json` ;
 * 2. chaque catalogue de `src/strings/` n'ajoute pas de clé inconnue et ne contient pas de
 *    valeur vide (les traductions partielles restent permises : elles retombent sur en-us) ;
 * 3. chaque clé de la surcouche applicative est préfixée `App.`, non vide et sans collision
 *    avec les clés Weblate de la référence ;
 * 4. aucun texte visible en dur dans un composant : tout libellé passe par `t()`.
 *
 * Usage : node scripts/check-i18n.mjs [--quiet]
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
export const STRINGS_DIR = join(REPO_ROOT, 'src/strings');
export const SOURCE_DIR = join(REPO_ROOT, 'src');
export const APP_STRINGS_FILE = join(REPO_ROOT, 'src/lib/i18n/app-strings.json');

const SOURCE_EXTENSIONS = new Set(['.svelte', '.ts', '.js']);
// `t(` / `$t(` mais pas `it(` ni `split(` : la lettre précédente doit être un séparateur.
const USED_KEY = /(?:\$t|\bt)\s*\(\s*(['"])([A-Za-z0-9_.-]+)\1/g;
const LITERAL_ATTRIBUTE =
	/\b(aria-label|aria-description|aria-valuetext|alt|placeholder|title)="([^"]*)"/g;

/** Clés littérales passées à `t()` / `$t()` dans une source (hors commentaires). */
export function extractUsedKeys(source) {
	const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
	const keys = new Set();
	for (const match of code.matchAll(USED_KEY)) keys.add(match[2]);
	return [...keys];
}

/**
 * Retire les expressions Svelte `{…}` (y compris imbriquées) avant l'analyse des nœuds
 * texte : un `>` ou un `<` dans une expression ne doit pas casser la détection.
 */
function stripSvelteExpressions(source) {
	let output = '';
	let depth = 0;

	for (const char of source) {
		if (char === '{') {
			if (depth === 0) output += ' ';
			depth += 1;
			continue;
		}
		if (char === '}' && depth > 0) {
			depth -= 1;
			continue;
		}
		if (depth === 0) output += char;
	}

	return output;
}

/** Textes visibles écrits en dur (nœuds texte et attributs accessibles). */
export function findHardcodedText(source) {
	const markup = stripSvelteExpressions(
		source
			.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
			.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
			.replace(/<!--[\s\S]*?-->/g, '')
	);

	const findings = [];

	for (const match of markup.matchAll(/>([^<]*)</g)) {
		const text = match[1].trim();
		if (/[A-Za-zÀ-ÿ]/.test(text)) findings.push({ kind: 'text', value: text });
	}

	for (const match of markup.matchAll(LITERAL_ATTRIBUTE)) {
		const value = match[2].trim();
		if (value && /[A-Za-zÀ-ÿ]/.test(value)) {
			findings.push({ kind: 'attribute', name: match[1], value });
		}
	}

	return findings;
}

function walk(directory) {
	const files = [];
	for (const name of readdirSync(directory)) {
		const path = join(directory, name);
		if (statSync(path).isDirectory()) files.push(...walk(path));
		else if (SOURCE_EXTENSIONS.has(name.slice(name.lastIndexOf('.')))) files.push(path);
	}
	return files;
}

export function collectSourceFiles(root = SOURCE_DIR) {
	return walk(root).sort();
}

export function missingKeys(usedKeys, catalog) {
	return usedKeys.filter((key) => !Object.hasOwn(catalog, key));
}

function readJson(path, label, errors) {
	try {
		return JSON.parse(readFileSync(path, 'utf8'));
	} catch (error) {
		errors.push(`${label} illisible : ${error.message}`);
		return null;
	}
}

/**
 * Vérifie le dépôt. Retourne `{ ok, errors, stats }` sans lever : les tests et la CLI
 * peuvent l'appeler sur le vrai dépôt ou sur une fixture.
 */
export function checkI18n(root = REPO_ROOT) {
	const stringsDir = join(root, 'src/strings');
	const sourceDir = join(root, 'src');
	const errors = [];

	const enUs = readJson(join(stringsDir, 'en-us.json'), 'en-us.json', errors);
	if (!enUs) {
		return {
			ok: false,
			errors,
			stats: { locales: 0, keys: 0, appKeys: 0, usedKeys: 0, hardcoded: 0 }
		};
	}

	const appStrings = readJson(
		join(root, 'src/lib/i18n/app-strings.json'),
		'app-strings.json',
		errors
	);
	const appEn = appStrings?.['en-us'] ?? {};
	const appEnKeys = new Set(Object.keys(appEn));

	const localeFiles = readdirSync(stringsDir)
		.filter((name) => name.endsWith('.json'))
		.sort();
	const enKeys = new Set(Object.keys(enUs));

	for (const file of localeFiles) {
		const catalog = readJson(join(stringsDir, file), file, errors);
		if (!catalog) continue;
		if (Array.isArray(catalog) || typeof catalog !== 'object') {
			errors.push(`${file} : objet attendu`);
			continue;
		}
		for (const [key, value] of Object.entries(catalog)) {
			if (!enKeys.has(key)) errors.push(`${file} : clé inconnue « ${key} »`);
			if (typeof value !== 'string' || value.trim().length === 0) {
				errors.push(`${file} : valeur vide pour « ${key} »`);
			}
		}
	}

	for (const [key, value] of Object.entries(appEn)) {
		if (!key.startsWith('App.')) errors.push(`app-strings.json : clé hors préfixe App. « ${key} »`);
		if (enKeys.has(key)) errors.push(`app-strings.json : collision avec la référence « ${key} »`);
		if (typeof value !== 'string' || value.trim().length === 0) {
			errors.push(`app-strings.json : valeur vide pour « ${key} »`);
		}
	}
	for (const [locale, catalog] of Object.entries(appStrings ?? {})) {
		if (locale === 'en-us') continue;
		for (const key of Object.keys(catalog)) {
			if (!appEnKeys.has(key)) {
				errors.push(`app-strings.json : clé « ${key} » absente de en-us (${locale})`);
			}
		}
	}

	const used = new Map();
	for (const path of collectSourceFiles(sourceDir)) {
		for (const key of extractUsedKeys(readFileSync(path, 'utf8'))) {
			if (!used.has(path)) used.set(path, new Set());
			used.get(path).add(key);
		}
	}
	const allUsed = new Set();
	for (const [path, keys] of used) {
		for (const key of keys) {
			allUsed.add(key);
			if (!enKeys.has(key) && !appEnKeys.has(key)) {
				errors.push(`${relative(root, path)} : clé absente des catalogues « ${key} »`);
			}
		}
	}

	let hardcoded = 0;
	for (const path of collectSourceFiles(sourceDir)) {
		if (!path.endsWith('.svelte')) continue;
		const repositoryPath = relative(root, path).split(sep).join('/');
		const findings = findHardcodedText(readFileSync(path, 'utf8'));
		for (const finding of findings) {
			hardcoded += 1;
			errors.push(
				`${repositoryPath} : texte en dur (${finding.name ?? finding.kind}) « ${finding.value} »`
			);
		}
	}

	return {
		ok: errors.length === 0,
		errors,
		stats: {
			locales: localeFiles.length,
			keys: enKeys.size,
			appKeys: appEnKeys.size,
			usedKeys: allUsed.size,
			hardcoded
		}
	};
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
	const report = checkI18n();
	if (!report.ok) {
		for (const error of report.errors) console.error(error);
		process.exitCode = 1;
	} else if (!process.argv.includes('--quiet')) {
		console.log(
			`i18n OK : ${report.stats.locales} locales, ${report.stats.keys} clés + ` +
				`${report.stats.appKeys} applicatives, ${report.stats.usedKeys} utilisées, ` +
				`${report.stats.hardcoded} texte(s) en dur`
		);
	}
}

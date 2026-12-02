#!/usr/bin/env node
/**
 * Contrôle CI de l'i18n.
 *
 * 1. chaque clé littérale utilisée par `src/**` (`t('Clé')`, `$t('Clé')`) existe dans
 *    `src/strings/en-us.json` — une clé manquante casse la CI, pas l'écran ;
 * 2. chaque catalogue de `src/strings/` n'ajoute pas de clé inconnue et ne contient pas de
 *    valeur vide (les traductions partielles restent permises : elles retombent sur en-us) ;
 * 3. aucun texte visible en dur dans un composant hors liste héritée du shell.
 *
 * Les fichiers du shell existants sont antérieurs à l'i18n et hors périmètre de l'issue #15
 * (« ne pas toucher aux composants du shell ») : ils sont explicitement listés pour que la
 * garde bloque seulement les nouveaux composants.
 *
 * Usage : node scripts/check-i18n.mjs [--quiet]
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
export const STRINGS_DIR = join(REPO_ROOT, 'src/strings');
export const SOURCE_DIR = join(REPO_ROOT, 'src');

/** Fichiers visibles dans le shell avant l'issue #15 — à vider quand le shell sera traduit. */
export const LEGACY_HARDCODED_ALLOWLIST = new Set([
	'src/lib/layout/AppDrawer.svelte',
	'src/lib/layout/AppHeader.svelte',
	'src/lib/layout/AppShell.svelte',
	'src/lib/layout/ConnectionRequired.svelte',
	'src/lib/layout/NavLinks.svelte',
	'src/lib/layout/UserArea.svelte',
	'src/lib/layout/states/ConnectionForbidden.svelte',
	'src/lib/layout/states/ConnectionLoading.svelte',
	'src/lib/layout/states/ConnectionSignedOut.svelte',
	'src/lib/router/FallbackPlaceholder.svelte',
	'src/lib/router/HomePlaceholder.svelte',
	'src/lib/router/RoutePlaceholder.svelte',
	'src/routes/+layout.svelte',
	'src/routes/+page.svelte'
]);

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

/** Textes visibles écrits en dur (nœuds texte et attributs accessibles). */
export function findHardcodedText(source) {
	const withoutBlocks = source
		.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
		.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
		.replace(/<!--[\s\S]*?-->/g, '');

	const findings = [];

	for (const match of withoutBlocks.matchAll(/>([^<]*)</g)) {
		const text = match[1].replace(/\{[^}]*\}/g, '').trim();
		if (/[A-Za-zÀ-ÿ]/.test(text)) findings.push({ kind: 'text', value: text });
	}

	for (const match of withoutBlocks.matchAll(LITERAL_ATTRIBUTE)) {
		const value = match[2].trim();
		if (value && !value.includes('{') && /[A-Za-zÀ-ÿ]/.test(value)) {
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

/**
 * Vérifie le dépôt. Retourne `{ ok, errors, stats }` sans lever : les tests et la CLI
 * peuvent l'appeler sur le vrai dépôt ou sur une fixture.
 */
export function checkI18n(root = REPO_ROOT) {
	const stringsDir = join(root, 'src/strings');
	const sourceDir = join(root, 'src');
	const errors = [];

	let enUs;
	try {
		enUs = JSON.parse(readFileSync(join(stringsDir, 'en-us.json'), 'utf8'));
	} catch (error) {
		return {
			ok: false,
			errors: [`en-us.json illisible : ${error.message}`],
			stats: { locales: 0, keys: 0, usedKeys: 0, hardcoded: 0 }
		};
	}

	const localeFiles = readdirSync(stringsDir)
		.filter((name) => name.endsWith('.json'))
		.sort();
	const enKeys = new Set(Object.keys(enUs));

	for (const file of localeFiles) {
		let catalog;
		try {
			catalog = JSON.parse(readFileSync(join(stringsDir, file), 'utf8'));
		} catch (error) {
			errors.push(`${file} : JSON invalide (${error.message})`);
			continue;
		}
		if (catalog === null || Array.isArray(catalog) || typeof catalog !== 'object') {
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
			if (!enKeys.has(key)) {
				errors.push(`${relative(root, path)} : clé absente de en-us « ${key} »`);
			}
		}
	}

	let hardcoded = 0;
	for (const path of collectSourceFiles(sourceDir)) {
		if (!path.endsWith('.svelte')) continue;
		const repositoryPath = relative(root, path).split(sep).join('/');
		if (LEGACY_HARDCODED_ALLOWLIST.has(repositoryPath)) continue;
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
			`i18n OK : ${report.stats.locales} locales, ${report.stats.keys} clés, ` +
				`${report.stats.usedKeys} utilisées, ${report.stats.hardcoded} texte(s) en dur`
		);
	}
}

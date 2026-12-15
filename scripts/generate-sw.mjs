#!/usr/bin/env node
/**
 * Génère `build/sw.js` : remplace la version et le manifeste de préchargement du gabarit
 * `static/sw.js` (copié tel quel par Vite).
 *
 * Version = SHA-256 tronqué du contenu de l'app shell (index + assets référencés +
 * fichiers racine). Deux builds différents donnent deux versions différentes, donc deux
 * caches distincts : l'activation du nouveau supprime l'ancien (aucun mélange).
 *
 * Usage : node scripts/generate-sw.mjs [--build <dir>]
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
export const DEFAULT_BUILD_DIR = join(REPO_ROOT, 'build');
export const DEFAULT_TEMPLATE = join(REPO_ROOT, 'static/sw.js');
export const CACHE_PREFIX = 'sveltefin-shell-';

/** Fichiers racine servis à côté du client et utiles à l'app shell hors ligne. */
const ROOT_FILES = ['config.json', 'favicon.svg', 'logo.svg', 'manifest.json'];
const VERSION_LENGTH = 16;

/** @param {string} path @returns {string} */
function normalizePath(path) {
	return path.split(sep).join('/');
}

/** @param {string} reference @returns {boolean} */
function isRelativeReference(reference) {
	return (
		reference.length > 0 &&
		!reference.startsWith('data:') &&
		!reference.startsWith('//') &&
		!reference.startsWith('#') &&
		!/^[a-z][a-z0-9+.-]*:/i.test(reference)
	);
}

/**
 * Liste triée des chemins à précharger, relatifs à `buildDir`. L'app shell, ce sont les
 * assets référencés par `index.html` (qui portent le hash de build) plus les fichiers
 * racine lus au démarrage.
 *
 * @param {string} [buildDir]
 * @returns {string[]}
 */
export function collectPrecache(buildDir = DEFAULT_BUILD_DIR) {
	const index = readFileSync(join(buildDir, 'index.html'), 'utf8');
	const entries = new Set(['index.html']);

	for (const match of index.matchAll(/(?:href|src)="([^"]+)"/g)) {
		const reference = match[1];
		if (!isRelativeReference(reference)) continue;
		entries.add(normalizePath(reference.replace(/^\.\//, '')));
	}

	for (const name of ROOT_FILES) {
		if (existsSync(join(buildDir, name))) entries.add(name);
	}

	return [...entries].sort();
}

/**
 * Hash du contenu préchargé ; suffit à distinguer deux builds de l'app shell.
 *
 * @param {string} buildDir
 * @param {string[]} precache
 * @returns {string}
 */
export function computeVersion(buildDir, precache) {
	const hash = createHash('sha256');

	for (const entry of precache) {
		hash.update(entry);
		hash.update('\0');
		hash.update(readFileSync(join(buildDir, entry)));
		hash.update('\0');
	}

	return hash.digest('hex').slice(0, VERSION_LENGTH);
}

/**
 * Écrit `sw.js` à la racine du build. Retourne la version, le nom de cache et le
 * manifeste effectivement utilisés.
 *
 * @param {{ buildDir?: string, templatePath?: string }} [options]
 * @returns {{ version: string, cache: string, precache: string[] }}
 */
export function generateServiceWorker(options = {}) {
	const buildDir = options.buildDir ?? DEFAULT_BUILD_DIR;
	const templatePath = options.templatePath ?? DEFAULT_TEMPLATE;

	const precache = collectPrecache(buildDir);
	const version = computeVersion(buildDir, precache);
	const template = readFileSync(templatePath, 'utf8');

	if (!template.includes("'__SW_VERSION__'") || !template.includes('__SW_PRECACHE__')) {
		throw new Error(`Gabarit de service worker invalide : ${templatePath}`);
	}

	const code = template
		.replaceAll("'__SW_VERSION__'", `'${version}'`)
		.replaceAll("'__SW_PRECACHE__'", JSON.stringify(JSON.stringify(precache)));

	writeFileSync(join(buildDir, 'sw.js'), code);

	return { version, cache: `${CACHE_PREFIX}${version}`, precache };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
	const buildFlag = process.argv.indexOf('--build');
	const buildDir = buildFlag >= 0 ? process.argv[buildFlag + 1] : DEFAULT_BUILD_DIR;
	const result = generateServiceWorker({ buildDir });
	console.log(
		`sw.js : version ${result.version}, ${result.precache.length} fichier(s) préchargé(s)`
	);
}

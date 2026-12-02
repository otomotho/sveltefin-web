import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const absoluteAttribute = () => /(\s(?:href|src)=")\/(?!\/)([^"]*)"/g;
const absoluteImport = () => /import\("(\/[^"]*)"\)/g;

/**
 * Retire le préfixe de base puis la barre initiale d'un chemin absolu.
 * `/web/_app/x` avec base `/web` → `_app/x` ; `/_app/x` sans base → `_app/x`.
 *
 * @param {string} path
 * @param {string} [base]
 * @returns {string}
 */
export function relativizePath(path, base = '') {
	const cleanBase = base && base !== '/' ? base.replace(/\/+$/, '') : '';
	if (cleanBase && (path === cleanBase || path.startsWith(`${cleanBase}/`))) {
		return path.slice(cleanBase.length).replace(/^\/+/, '');
	}
	return path.replace(/^\/+/, '');
}

/**
 * Réécrit les URL racine du fallback SPA en URL relatives, en tenant compte de `paths.base`.
 *
 * @param {string} html
 * @param {{ base?: string }} [options]
 * @returns {string}
 */
export function relativizeFallback(html, { base = '' } = {}) {
	const withAttributes = html.replace(
		absoluteAttribute(),
		(_match, attribute, path) => `${attribute}${relativizePath(`/${path}`, base)}"`
	);

	return withAttributes.replace(absoluteImport(), (match, path) => {
		if (!path.startsWith('/')) return match;
		return `import("./${relativizePath(path, base)}")`;
	});
}

/**
 * Liste les URL encore absolues (attributs href/src et imports dynamiques).
 *
 * @param {string} html
 * @returns {string[]}
 */
export function findAbsoluteReferences(html) {
	const references = [];
	for (const match of html.matchAll(/(?:href|src)=["'](\/[^"']*)["']/g)) {
		references.push(match[1]);
	}
	for (const match of html.matchAll(absoluteImport())) references.push(match[1]);
	return references;
}

/**
 * Échoue si le HTML contient encore une URL racine.
 *
 * @param {string} html
 * @returns {void}
 */
export function assertRelativeOnly(html) {
	const references = findAbsoluteReferences(html);
	if (references.length > 0) {
		throw new Error(`Chemins absolus restants dans build/index.html : ${references.join(', ')}`);
	}
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
	const base = process.argv[2] ?? '/web';
	const file = resolve('build/index.html');
	const source = readFileSync(file, 'utf8');
	const relative = relativizeFallback(source, { base });

	assertRelativeOnly(relative);

	if (relative === source) {
		console.log('build/index.html: déjà relatif, rien à faire');
	} else {
		writeFileSync(file, relative);
		console.log(`build/index.html: assets racine réécrits en relatif (base ${base})`);
	}
}

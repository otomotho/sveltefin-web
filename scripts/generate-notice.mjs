#!/usr/bin/env node
/**
 * Génère la liste des dépendances et de leurs licences pour la release
 * (`NOTICE.dependencies.md`). Le contrat GPL-2.0-or-later impose d'accompagner
 * le binaire des notices des composants redistribués.
 *
 * Source : les `package.json` installés dans `node_modules` (production et
 * développement). Le bundle publié n'embarque que les dépendances de production,
 * mais lister l'ensemble est plus sûr qu'un filtrage approximatif.
 *
 * Reproductible : tri par nom puis version, aucune date, aucun chemin absolu.
 *
 * Usage : node scripts/generate-notice.mjs [--output dist/NOTICE.dependencies.md]
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { REPO_ROOT } from './version.mjs';

const LICENSE_FILES = ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'COPYING', 'COPYING.md', 'LICENCE'];

/**
 * Parcourt un dossier `node_modules` (y compris les `node_modules` imbriqués de
 * paquets qui embarquent une autre version d'une dépendance).
 * @param {string} directory
 * @param {Map<string, { name: string, version: string, license: string }>} packages
 */
export function collectPackages(directory, packages = new Map()) {
	if (!existsSync(directory)) return packages;

	for (const entry of readdirSync(directory, { withFileTypes: true })) {
		if (!entry.isDirectory() || entry.name === '.bin') continue;
		const path = join(directory, entry.name);
		if (entry.name.startsWith('@')) {
			for (const scoped of readdirSync(path, { withFileTypes: true })) {
				if (scoped.isDirectory()) visitPackage(join(path, scoped.name), packages);
			}
		} else if (entry.name !== 'node_modules') {
			visitPackage(path, packages);
		}
	}
	return packages;
}

function visitPackage(path, packages) {
	const manifest = join(path, 'package.json');
	if (existsSync(manifest)) {
		try {
			const pkg = JSON.parse(readFileSync(manifest, 'utf8'));
			if (pkg.name && pkg.version) {
				packages.set(`${pkg.name}@${pkg.version}`, {
					name: pkg.name,
					version: pkg.version,
					license: licenseOf(pkg, path)
				});
			}
		} catch {
			// Un package.json illisible ne doit pas bloquer la release.
		}
	}
	const nested = join(path, 'node_modules');
	if (existsSync(nested) && statSync(nested).isDirectory()) collectPackages(nested, packages);
}

function licenseOf(pkg, path) {
	if (typeof pkg.license === 'string' && pkg.license.length > 0) return pkg.license;
	if (typeof pkg.license?.type === 'string' && pkg.license.type.length > 0) return pkg.license.type;
	if (Array.isArray(pkg.licenses)) {
		const types = pkg.licenses.map((license) => license?.type).filter(Boolean);
		if (types.length > 0) return types.join(' OR ');
	}
	const licenseFile = LICENSE_FILES.find((name) => existsSync(join(path, name)));
	return licenseFile ? `voir ${licenseFile}` : 'non déclarée';
}

/**
 * @param {Array<{ name: string, version: string, license: string }>} packages
 * @returns {string}
 */
export function renderNotice(packages) {
	const sorted = [...packages].sort(
		(a, b) => a.name.localeCompare(b.name, 'en') || a.version.localeCompare(b.version, 'en')
	);
	const lines = [
		'# NOTICE — dépendances',
		'',
		'Généré par `node scripts/generate-notice.mjs` depuis les paquets installés (`node_modules`).',
		'Ne pas éditer à la main. Licences telles que déclarées par chaque paquet ; les textes de',
		'licence complets restent dans les paquets amont et, quand la licence l’exige, dans le bundle',
		'(`pdfjs/LICENSE.pdfjs.txt`, `libass/COPYRIGHT.txt`).',
		'',
		`${sorted.length} paquet(s).`,
		'',
		'| Paquet | Version | Licence |',
		'| --- | --- | --- |',
		...sorted.map((pkg) => `| ${pkg.name} | ${pkg.version} | ${pkg.license} |`),
		''
	];
	return lines.join('\n');
}

function isMain() {
	return Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href;
}

if (isMain()) {
	const args = process.argv.slice(2);
	const index = args.indexOf('--output');
	const output = index === -1 ? join(REPO_ROOT, 'dist', 'NOTICE.dependencies.md') : args[index + 1];
	const packages = [...collectPackages(join(REPO_ROOT, 'node_modules')).values()];
	mkdirSync(dirname(output), { recursive: true });
	writeFileSync(output, renderNotice(packages));
	console.log(`notice : ${output} — ${packages.length} paquet(s)`);
}

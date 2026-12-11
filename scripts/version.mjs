#!/usr/bin/env node
/**
 * Source unique de la version : `version.json` à la racine du dépôt.
 *
 * Le build lit ce fichier (constante `__SVELTEFIN_VERSION__` via Vite, puis
 * `scripts/stamp-version.mjs` qui écrit `build/version.json` et l'attribut
 * `data-app-version` de `build/index.html`). Le workflow de release refuse un
 * tag `v*` qui ne correspond pas à `version.json`.
 *
 * Usage :
 *   node scripts/version.mjs                       # affiche la version
 *   node scripts/version.mjs --check-tag v13.0.0   # échoue si le tag diffère
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
export const VERSION_FILE = join(REPO_ROOT, 'version.json');

const SEMVER =
	/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const TAG = /^v(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?)$/;

/**
 * Lit et valide `version.json`.
 * @param {string} [root]
 * @returns {import('./version.mjs').VersionInfo}
 */
export function readVersion(root = REPO_ROOT) {
	const file = join(root, 'version.json');
	const info = JSON.parse(readFileSync(file, 'utf8'));
	checkVersionFile(info);
	return info;
}

/**
 * Valide la structure et le format semver du fichier de version.
 * @param {import('./version.mjs').VersionInfo} info
 */
export function checkVersionFile(info) {
	const problems = [];
	if (info?.name !== 'sveltefin-web') problems.push(`name inattendu : ${info?.name}`);
	if (typeof info?.version !== 'string' || !SEMVER.test(info.version)) {
		problems.push(`version non semver : ${info?.version}`);
	}
	if (info?.license !== 'GPL-2.0-or-later') problems.push(`licence inattendue : ${info?.license}`);
	const reference = info?.reference;
	if (!reference || reference.project !== 'jellyfin/jellyfin-web') {
		problems.push('reference.project doit être jellyfin/jellyfin-web');
	} else {
		if (!SEMVER.test(reference.version ?? '')) {
			problems.push(`reference.version non semver : ${reference.version}`);
		}
		if (!/^[0-9a-f]{40}$/.test(reference.commit ?? '')) {
			problems.push(`reference.commit doit être un SHA complet : ${reference.commit}`);
		}
		if (!/^\d{4}-\d{2}-\d{2}$/.test(reference.date ?? '')) {
			problems.push(`reference.date doit être AAAA-MM-JJ : ${reference.date}`);
		}
	}
	if (!/^\d+\.\d+\.x$/.test(info?.compatibility?.jellyfinServer ?? '')) {
		problems.push(
			`compatibility.jellyfinServer doit être de la forme 12.4.x : ${info?.compatibility?.jellyfinServer}`
		);
	}
	if (problems.length > 0) {
		throw new Error(`version.json invalide :\n- ${problems.join('\n- ')}`);
	}
}

/**
 * Transforme un tag `v13.0.0` en version `13.0.0`.
 * @param {string} tag
 * @returns {string}
 */
export function parseTag(tag) {
	const match = TAG.exec(tag);
	if (!match) throw new Error(`tag invalide (attendu vX.Y.Z) : ${tag}`);
	if (!SEMVER.test(match[1])) throw new Error(`tag non semver : ${tag}`);
	return match[1];
}

/**
 * Échoue si le tag publié ne correspond pas à `version.json`.
 * @param {string} tag
 * @param {import('./version.mjs').VersionInfo} [info]
 * @returns {string} la version validée
 */
export function assertTag(tag, info = readVersion()) {
	const version = parseTag(tag);
	if (version !== info.version) {
		throw new Error(
			`le tag ${tag} ne correspond pas à version.json (${info.version}) : ` +
				'mettre à jour version.json puis re-taguer.'
		);
	}
	return version;
}

/**
 * Sérialise le fichier de version de façon stable (indentation tabulaire, saut
 * de ligne final), pour que `build/version.json` soit identique octet pour octet.
 * @param {import('./version.mjs').VersionInfo} info
 * @returns {string}
 */
export function formatVersionJson(info) {
	return `${JSON.stringify(info, null, '\t')}\n`;
}

/**
 * Ajoute/remplace `data-app-version` sur la balise `<html>`.
 * @param {string} html
 * @param {string} version
 * @returns {string}
 */
export function stampHtml(html, version) {
	const attributes = `data-app-version="${version}"`;
	return html.replace(/<html\b([^>]*)>/, (_match, existing) => {
		const cleaned = existing.replace(/\sdata-app-version="[^"]*"/g, '');
		return `<html${cleaned} ${attributes}>`;
	});
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
	const args = process.argv.slice(2);
	const checkTagIndex = args.indexOf('--check-tag');
	if (checkTagIndex !== -1) {
		const tag = args[checkTagIndex + 1];
		if (!tag) {
			console.error('usage : node scripts/version.mjs --check-tag vX.Y.Z');
			process.exit(2);
		}
		try {
			const version = assertTag(tag);
			console.log(`tag ${tag} ↔ version.json ${version} : OK`);
		} catch (error) {
			console.error(`::error::${error.message}`);
			process.exit(1);
		}
	} else {
		console.log(readVersion().version);
	}
}

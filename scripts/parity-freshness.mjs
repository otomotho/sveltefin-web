#!/usr/bin/env node
// Fraîcheur des artefacts dérivés de la référence (issue #200).
//
// Régénère en mémoire chaque artefact dérivé et le compare, contenu compris, au
// fichier committé — un simple compte de lignes ne suffit pas (le 2026-12-04 un
// `kind` d'API modifié passait les portes existantes).
//
// Aucun build, aucun réseau : les artefacts qui dérivent de la référence lisent le
// clone épinglé déjà présent (`.cache/jellyfin-web`, créé par
// `scripts/parity-inventory.mjs`). S'il manque, ces artefacts sont signalés comme
// ignorés avec la commande qui crée le clone — jamais un échec obscur.
//
// Usage :
//   node scripts/parity-freshness.mjs
//   node scripts/parity-freshness.mjs --root <dépôt> --reference <clone>

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildManifest, readLocaleFiles } from './generate-i18n.mjs';
import { buildInventory, collectCoverage, REFERENCE, renderParity } from './parity-inventory.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(HERE, '..');

/** Commandes exactes à afficher quand un artefact est périmé. */
export const COMMANDS = {
	parity: 'node scripts/parity-inventory.mjs',
	routes: 'node scripts/generate-routes.mjs',
	i18n: 'node scripts/generate-i18n.mjs',
	api: 'node scripts/api-report.mjs'
};

const MANIFESTS = ['routes', 'api', 'plugins', 'i18n', 'themes'];
const MAX_STRING_DETAILS = 5;

/**
 * Lit un fichier texte ; `null` s'il est absent (jamais d'exception).
 *
 * @param {string} file
 * @returns {string | null}
 */
function readText(file) {
	try {
		return readFileSync(file, 'utf8');
	} catch {
		return null;
	}
}

/**
 * @param {string} file
 * @returns {any | null}
 */
function readJson(file) {
	const text = readText(file);
	if (text === null) return null;
	try {
		return JSON.parse(text);
	} catch {
		return null;
	}
}

/**
 * @param {unknown} value
 * @param {number} [max]
 * @returns {string}
 */
function clip(value, max = 160) {
	const text = String(value);
	return text.length > max ? `${text.slice(0, max)}…` : text;
}

/**
 * Premier diff entre le contenu régénéré (attendu) et le fichier committé.
 * Retourne au plus `maxLines` lignes, préfixées `−` (attendu) et `+` (committé).
 *
 * @param {string} expected
 * @param {string} actual
 * @param {number} [maxLines]
 * @returns {string[]}
 */
export function firstDiff(expected, actual, maxLines = 5) {
	if (expected === actual) return [];
	const before = expected.split('\n');
	const after = actual.split('\n');
	const lines = [];
	for (let index = 0; index < Math.max(before.length, after.length); index += 1) {
		if (before[index] === after[index]) continue;
		if (lines.length >= maxLines) break;
		if (before[index] !== undefined) lines.push(`− ${index + 1}: ${clip(before[index])}`);
		if (lines.length >= maxLines) break;
		if (after[index] !== undefined) lines.push(`+ ${index + 1}: ${clip(after[index])}`);
	}
	return lines;
}

/**
 * Compare un contenu régénéré au fichier committé.
 *
 * @param {{ name: string, path: string, expected: string, command: string, hint?: string }} artifact
 * @returns {object | null}
 */
function compareText({ name, path, expected, command, hint }) {
	const actual = readText(path);
	if (actual === null) return { name, path, command, hint, problem: 'fichier absent' };
	if (actual === expected) return null;
	return { name, path, command, hint, diff: firstDiff(expected, actual) };
}

/**
 * Compare deux listes dérivées (membres, chemins) et décrit l'écart sans noyer la sortie.
 *
 * @param {{ name: string, path: string, expected: string[], actual: string[], command: string, hint?: string }} params
 * @returns {object | null}
 */
function compareList({ name, path, expected, actual, command, hint }) {
	const same =
		expected.length === actual.length && expected.every((value, index) => value === actual[index]);
	if (same) return null;

	const missing = expected.filter((value) => !actual.includes(value));
	const extra = actual.filter((value) => !expected.includes(value));
	const detail = [
		`${expected.length} attendu(s), ${actual.length} trouvé(s)`,
		...(missing.length > 0 ? [`absents : ${missing.slice(0, 4).join(', ')}`] : []),
		...(extra.length > 0 ? [`en trop : ${extra.slice(0, 4).join(', ')}`] : []),
		...(missing.length === 0 && extra.length === 0
			? ['même contenu, ordre différent (tri attendu)']
			: [])
	];
	return { name, path, command, hint, detail };
}

/**
 * Le pin de `version.json` doit être celui qu'utilisent les générateurs
 * (`REFERENCE` de `scripts/parity-inventory.mjs`). Modifier l'un sans l'autre est
 * exactement la dérive que cette porte doit intercepter.
 *
 * @param {string} root
 * @returns {object | null}
 */
function pinIssue(root) {
	const path = join(root, 'version.json');
	const version = readJson(path);
	if (!version?.reference) {
		return { name: 'version.json', path, command: COMMANDS.parity, problem: 'illisible ou absent' };
	}
	const expected = {
		project: REFERENCE.repository,
		commit: REFERENCE.commit,
		date: REFERENCE.date
	};
	const actual = {
		project: version.reference.project,
		commit: version.reference.commit,
		date: version.reference.date
	};
	if (
		actual.project === expected.project &&
		actual.commit === expected.commit &&
		actual.date === expected.date
	) {
		return null;
	}
	return {
		name: 'version.json',
		path,
		command: COMMANDS.parity,
		hint: 'aligner REFERENCE (repository/commit/date) dans scripts/parity-inventory.mjs, puis relancer',
		detail: [
			`version.json : ${actual.project}@${actual.commit} (${actual.date})`,
			`générateurs  : ${expected.project}@${expected.commit} (${expected.date})`
		]
	};
}

/**
 * Vérifie tous les artefacts. Ne lève pas : le rapport est la valeur de retour.
 *
 * @param {{ root?: string, referenceDir?: string }} [options]
 * @returns {{ ok: boolean, checked: number, elapsed: number, issues: object[], skipped: object[] }}
 */
export function checkFreshness({
	root = REPO_ROOT,
	referenceDir = join(root, '.cache/jellyfin-web')
} = {}) {
	const started = Date.now();
	const issues = [];
	const skipped = [];
	let checked = 0;

	const check = (/** @type {object} */ artifact) => {
		checked += 1;
		const issue = compareText(artifact);
		if (issue) issues.push(issue);
	};

	const versionIssue = pinIssue(root);
	checked += 1;
	if (versionIssue) issues.push(versionIssue);

	// Marker stable de la référence : `collectPlugins` et `collectThemes` lisent
	// `src/config.json`, sans lui l'inventaire échoue.
	const hasReference = existsSync(join(referenceDir, 'src/config.json'));

	if (hasReference) {
		const inventory = buildInventory(referenceDir);

		for (const manifest of MANIFESTS) {
			check({
				name: `parity/${manifest}.json`,
				path: join(root, 'parity', `${manifest}.json`),
				expected: `${JSON.stringify(inventory[manifest], null, 2)}\n`,
				command: COMMANDS.parity
			});
		}

		const mapping = readJson(join(root, 'parity/issues.json'));
		checked += 1;
		if (!mapping) {
			issues.push({
				name: 'parity/issues.json',
				path: join(root, 'parity/issues.json'),
				command: COMMANDS.parity,
				problem: 'illisible ou absent'
			});
		} else {
			check({
				name: 'PARITY.md',
				path: join(root, 'PARITY.md'),
				expected: renderParity({
					inventory,
					issues: mapping,
					coverage: collectCoverage(root)
				}),
				command: COMMANDS.parity
			});
		}

		// Les catalogues de locales sont des copies de la référence : comparer le
		// contenu octet par octet détecte une traduction modifiée en local, ce que
		// la liste de fichiers de `locales.generated.ts` ne voit pas.
		const referenceStrings = join(referenceDir, 'src/strings');
		const referenceFiles = readLocaleFiles(referenceStrings);
		const localStrings = join(root, 'src/strings');
		const localFiles = existsSync(localStrings) ? readLocaleFiles(localStrings) : [];
		let divergences = 0;
		let detailed = 0;

		for (const file of referenceFiles) {
			const expected = readText(join(referenceStrings, `${file}.json`));
			const actual = readText(join(localStrings, `${file}.json`));
			if (expected === actual) continue;
			divergences += 1;
			if (detailed >= MAX_STRING_DETAILS) continue;
			detailed += 1;
			issues.push({
				name: `src/strings/${file}.json`,
				path: join(localStrings, `${file}.json`),
				command: `cp ${relative(root, join(referenceStrings, `${file}.json`))} src/strings/${file}.json`,
				hint: `${COMMANDS.i18n} si la liste des fichiers change`,
				...(actual === null ? { problem: 'fichier absent' } : { diff: firstDiff(expected, actual) })
			});
		}

		for (const file of localFiles.filter((name) => !referenceFiles.includes(name))) {
			divergences += 1;
			if (detailed >= MAX_STRING_DETAILS) continue;
			detailed += 1;
			issues.push({
				name: `src/strings/${file}.json`,
				path: join(localStrings, `${file}.json`),
				command: `rm src/strings/${file}.json`,
				hint: `catalogue inconnu de la référence — le supprimer, puis ${COMMANDS.i18n}`,
				problem: 'fichier étranger à la référence'
			});
		}

		if (divergences > MAX_STRING_DETAILS) {
			issues.push({
				name: 'src/strings/*.json',
				path: localStrings,
				command: `cp -R ${relative(root, referenceStrings)}/. src/strings/`,
				hint: `puis ${COMMANDS.i18n}`,
				detail: [`${divergences} catalogues divergent, ${MAX_STRING_DETAILS} premiers affichés`]
			});
		}
		checked += 1;
	} else {
		const reason =
			`référence absente (${relative(root, referenceDir) || referenceDir}) : ` +
			`${COMMANDS.parity} crée le clone épinglé, ou passer --reference <clone>`;
		for (const name of [
			'PARITY.md',
			...MANIFESTS.map((manifest) => `parity/${manifest}.json`),
			'src/strings/*.json'
		]) {
			skipped.push({ name, reason });
		}
	}

	// `parity/api-catalog.json` n'a pas de générateur : il est édité à la main. Ce
	// qu'on peut dériver, c'est la liste des membres de `parity/api.json` — une
	// entrée par membre, triée — et l'ordre du fichier.
	const api = readJson(join(root, 'parity/api.json'));
	const catalog = readJson(join(root, 'parity/api-catalog.json'));
	checked += 1;
	if (!Array.isArray(api) || !Array.isArray(catalog)) {
		issues.push({
			name: 'parity/api-catalog.json',
			path: join(root, 'parity/api-catalog.json'),
			command: COMMANDS.api,
			problem: 'fichier absent, illisible, ou parity/api.json introuvable'
		});
	} else {
		const issue = compareList({
			name: 'parity/api-catalog.json',
			path: join(root, 'parity/api-catalog.json'),
			expected: api.map((entry) => entry.name),
			actual: catalog.map((entry) => entry.member),
			command: COMMANDS.api,
			hint: 'aucun générateur : compléter à la main (une entrée par membre, triée)'
		});
		if (issue) issues.push(issue);
	}

	// Le manifeste de routes doit couvrir exactement les routes de la référence.
	const routes = readJson(join(root, 'parity/routes.json'));
	const manifest = readJson(join(root, 'src/lib/router/routes.manifest.json'));
	const manifestPath = join(root, 'src/lib/router/routes.manifest.json');
	checked += 1;
	if (
		!Array.isArray(routes) ||
		!Array.isArray(manifest?.screens) ||
		!Array.isArray(manifest?.auxiliary)
	) {
		issues.push({
			name: 'src/lib/router/routes.manifest.json',
			path: manifestPath,
			command: COMMANDS.routes,
			problem: 'fichier absent, illisible, ou parity/routes.json introuvable'
		});
	} else {
		const issue = compareList({
			name: 'src/lib/router/routes.manifest.json',
			path: manifestPath,
			expected: routes.map((route) => route.path).sort(),
			actual: [...manifest.screens, ...manifest.auxiliary]
				.map((route) => `/${String(route.path).replace(/^\/+/, '')}`)
				.sort(),
			command: COMMANDS.routes,
			hint: 'éditer le manifeste, puis régénérer routes.ts'
		});
		if (issue) issues.push(issue);

		const expectedPin = `${REFERENCE.repository}@${REFERENCE.shortCommit}`;
		if (manifest.reference !== expectedPin) {
			issues.push({
				name: 'src/lib/router/routes.manifest.json',
				path: manifestPath,
				command: COMMANDS.routes,
				hint: 'aligner le champ « reference » sur le pin, puis régénérer routes.ts',
				detail: [`reference : « ${manifest.reference} » au lieu de « ${expectedPin} »`]
			});
		}
	}

	// `locales.generated.ts` est régénéré en mémoire depuis les noms de fichiers.
	const stringsDir = join(root, 'src/strings');
	checked += 1;
	if (!existsSync(stringsDir)) {
		issues.push({
			name: 'src/lib/i18n/locales.generated.ts',
			path: join(root, 'src/lib/i18n/locales.generated.ts'),
			command: COMMANDS.i18n,
			problem: 'src/strings/ absent'
		});
	} else {
		const issue = compareText({
			name: 'src/lib/i18n/locales.generated.ts',
			path: join(root, 'src/lib/i18n/locales.generated.ts'),
			expected: buildManifest(readLocaleFiles(stringsDir)),
			command: COMMANDS.i18n
		});
		if (issue) issues.push(issue);
	}

	return {
		ok: issues.length === 0,
		checked,
		elapsed: Date.now() - started,
		issues,
		skipped
	};
}

/**
 * Rend le rapport pour la CLI (et pour les tests : le message fait partie du contrat).
 *
 * @param {ReturnType<typeof checkFreshness>} report
 * @param {{ root?: string }} [options]
 * @returns {string}
 */
export function formatReport(report, { root = REPO_ROOT } = {}) {
	const lines = [];

	if (report.issues.length > 0) {
		lines.push(
			`parity-freshness : ${report.issues.length} problème(s) sur ${report.checked} artefact(s) vérifié(s)`
		);
		for (const issue of report.issues) {
			lines.push('', `✗ ${issue.name}`, `  fichier : ${relative(root, issue.path) || issue.path}`);
			if (issue.problem) lines.push(`  problème : ${issue.problem}`);
			if (issue.detail) {
				lines.push('  détail :');
				for (const line of issue.detail) lines.push(`    ${line}`);
			}
			if (issue.diff) {
				lines.push('  diff (5 lignes max, « − » = attendu régénéré, « + » = committé) :');
				for (const line of issue.diff) lines.push(`    ${line}`);
				if (issue.diff.length >= 5) lines.push('    … (diff tronqué)');
			}
			lines.push(`  Commande : ${issue.command}`);
			if (issue.hint) lines.push(`  Note : ${issue.hint}`);
		}
	} else {
		lines.push(
			`parity-freshness : ${report.checked} artefact(s) à jour en ${report.elapsed} ms ` +
				'(PARITY.md, parity/*.json, api-catalog, routes.manifest, locales.generated, src/strings, pin version.json)'
		);
	}

	for (const skip of report.skipped) {
		lines.push(`⚠ ${skip.name} ignoré — ${skip.reason}`);
	}

	return lines.join('\n');
}

function usage() {
	console.log(`Usage: node scripts/parity-freshness.mjs [options]

  --root <dir>       dépôt à vérifier (défaut : racine du dépôt)
  --reference <dir>  clone de la référence (défaut : <root>/.cache/jellyfin-web)`);
}

/**
 * @param {string[]} argv
 * @returns {{ root?: string, reference?: string, help?: boolean }}
 */
function parseArgs(argv) {
	const args = {};
	for (let index = 0; index < argv.length; index += 1) {
		const arg = argv[index];
		if (arg === '--help' || arg === '-h') args.help = true;
		else if (arg === '--root' || arg === '--reference') {
			const value = argv[index + 1];
			if (!value) throw new Error(`${arg} attend un chemin`);
			args[arg.slice(2)] = value;
			index += 1;
		} else {
			throw new Error(`option inconnue : ${arg}`);
		}
	}
	return args;
}

function main() {
	const args = parseArgs(process.argv.slice(2));
	if (args.help) {
		usage();
		return;
	}
	const root = resolve(args.root ?? REPO_ROOT);
	const referenceDir = args.reference ? resolve(args.reference) : join(root, '.cache/jellyfin-web');
	const report = checkFreshness({ root, referenceDir });
	const output = formatReport(report, { root });
	if (report.ok) console.log(output);
	else {
		console.error(output);
		process.exitCode = 1;
	}
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
	try {
		main();
	} catch (error) {
		console.error(`parity-freshness: ${error instanceof Error ? error.message : String(error)}`);
		process.exitCode = 1;
	}
}

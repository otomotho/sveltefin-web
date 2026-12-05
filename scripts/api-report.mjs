#!/usr/bin/env node
// Génère `parity/api-report.md` depuis `parity/api.json` et
// `parity/api-catalog.json`, et vérifie la couverture du gate.
//
//   node scripts/api-report.mjs            # écrit le rapport
//   node scripts/api-report.mjs --check    # échoue si le rapport est périmé
//                                          # ou si une entrée n'est pas couverte
//
// `--check` est l'étape CI : il ne dépend ni du réseau ni de Docker.

import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const API_PATH = join(ROOT, 'parity/api.json');
const CATALOG_PATH = join(ROOT, 'parity/api-catalog.json');
const REPORT_PATH = join(ROOT, 'parity/api-report.md');
const DOMAINS_DIR = join(ROOT, 'src/lib/api/domains');
const CLIENT_PATH = join(ROOT, 'src/lib/api/client.ts');

const STATUSES = {
	exercised: 'exercée',
	local: 'locale',
	'not-exercisable': 'non-exerçable'
};

const RESERVED = new Set([
	'if',
	'for',
	'while',
	'switch',
	'return',
	'await',
	'catch',
	'function',
	'constructor'
]);

function fail(message) {
	console.error(`api-report: ${message}`);
	process.exit(1);
}

function readJson(path) {
	if (!existsSync(path)) fail(`fichier manquant : ${path}`);
	return JSON.parse(readFileSync(path, 'utf8'));
}

/** Méthodes de nos interfaces de domaine et de la façade principale. */
function collectClientMethods() {
	const methods = [];
	const collectFromFile = (path, label) => {
		const source = readFileSync(path, 'utf8');
		let inInterface = false;
		for (const line of source.split('\n')) {
			if (/^export interface \w+/.test(line)) inInterface = true;
			else if (inInterface && line === '}') inInterface = false;
			if (!inInterface) continue;
			const match = /^\t(?:readonly )?(?:async )?([A-Za-z][A-Za-z0-9_]*)\(/.exec(line);
			if (match && !RESERVED.has(match[1])) methods.push({ name: match[1], domain: label });
		}
	};

	for (const file of readdirSync(DOMAINS_DIR).filter((name) => name.endsWith('.ts')).sort()) {
		collectFromFile(join(DOMAINS_DIR, file), file.replace(/\.ts$/, ''));
	}
	collectFromFile(CLIENT_PATH, 'client');

	const unique = new Map();
	for (const method of methods) if (!unique.has(method.name)) unique.set(method.name, method);
	return [...unique.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function validate(api, catalog) {
	if (!Array.isArray(catalog)) fail('parity/api-catalog.json doit être un tableau');

	const seen = new Set();
	for (const entry of catalog) {
		if (typeof entry.member !== 'string') fail('entrée sans member');
		if (seen.has(entry.member)) fail(`doublon dans le catalogue : ${entry.member}`);
		seen.add(entry.member);
		if (!(entry.status in STATUSES)) fail(`statut inconnu pour ${entry.member} : ${entry.status}`);
		if (typeof entry.title !== 'string' || !entry.title.trim()) fail(`titre manquant : ${entry.member}`);
		if (entry.status === 'exercised' && !entry.endpoint)
			fail(`endpoint manquant pour la méthode exercée ${entry.member}`);
		if (entry.status !== 'exercised' && !entry.reason)
			fail(`raison manquante pour ${entry.member} (${entry.status})`);
	}

	const expected = api.map((entry) => entry.name);
	for (const name of expected) if (!seen.has(name)) fail(`entrée absente du catalogue : ${name}`);
	for (const name of seen) if (!expected.includes(name)) fail(`entrée hors parity/api.json : ${name}`);
	if (catalog.length !== api.length) fail(`catalogue ${catalog.length} ≠ api.json ${api.length}`);
}

function summary(entries) {
	return entries.reduce(
		(acc, entry) => {
			if (entry.status === 'exercised') acc.exercised += 1;
			else if (entry.status === 'local') acc.local += 1;
			else acc.notExercisable += 1;
			return acc;
		},
		{ exercised: 0, local: 0, notExercisable: 0 }
	);
}

function render(api, catalog, clientMethods) {
	const byName = new Map(catalog.map((entry) => [entry.member, entry]));
	const stats = summary(catalog);
	const extensions = clientMethods.filter((method) => !api.some((entry) => entry.name === method.name));

	const lines = [];
	lines.push('# Contrat API — gate M8');
	lines.push('');
	lines.push(
		`Généré par \`node scripts/api-report.mjs\` depuis \`parity/api.json\` (${api.length} entrées) et ` +
			'`parity/api-catalog.json`. Ne pas éditer à la main.'
	);
	lines.push('');
	lines.push('## Chiffre réel');
	lines.push('');
	lines.push(`- **${stats.exercised}/${api.length} exercées contre le serveur jetable** (méthode, chemin, query, corps et DTO assertés) ;`);
	lines.push(`- ${stats.local}/${api.length} locales : pas d'appel HTTP par conception, assertion sur notre équivalent réel ;`);
	lines.push(
		stats.notExercisable === 0
			? `- aucune non-exerçable : chaque méthode absente d'une requête réelle a un équivalent local asserté.`
			: `- ${stats.notExercisable}/${api.length} non-exerçables : raison mesurée sur le serveur jetable.`
	);
	lines.push('');
	lines.push(
		`Ce n'est donc pas un « ${api.length}/${api.length} » : ` +
			`${stats.exercised} méthodes sont prouvées par une requête réelle, ${stats.local} par une assertion locale` +
			(stats.notExercisable === 0 ? ' et aucune ne reste justifiée.' : ` et ${stats.notExercisable} sont justifiées.`)
	);
	lines.push('');
	lines.push('## Méthodes');
	lines.push('');
	lines.push('| # | Membre | Type | Statut | Endpoint / raison | Test |');
	lines.push('| ---: | --- | --- | --- | --- | --- |');
	api.forEach((entry, index) => {
		const item = byName.get(entry.name);
		const status = STATUSES[item.status];
		const detail =
			item.status === 'exercised'
				? `\`${item.endpoint}\``
				: item.reason;
		const test = item.status === 'not-exercisable' ? '— (justifié)' : `\`contract.ts#${entry.name}\``;
		lines.push(
			`| ${index + 1} | \`${entry.name}\` | ${entry.kind} | **${status}** | ${detail} | ${test} |`
		);
	});
	lines.push('');

	const notExercisable = catalog.filter((entry) => entry.status === 'not-exercisable');
	lines.push('## Non-exerçables (justifiées)');
	lines.push('');
	if (notExercisable.length === 0) lines.push('Aucune.');
	else {
		for (const entry of notExercisable) lines.push(`- \`${entry.member}\` — ${entry.reason}`);
	}
	lines.push('');

	lines.push('## Extensions additives (hors parité)');
	lines.push('');
	lines.push(
		`${extensions.length} méthodes de notre client n'ont pas d'équivalent dans les ${api.length} de la référence. ` +
			'Elles sont assumées (M4/M6/M7) et ne comptent pas dans le gate.'
	);
	lines.push('');
	lines.push('| Méthode | Domaine |');
	lines.push('| --- | --- |');
	for (const method of extensions) lines.push(`| \`${method.name}\` | ${method.domain} |`);
	lines.push('');

	lines.push('## Vérification');
	lines.push('');
	lines.push('```sh');
	lines.push('node scripts/api-report.mjs --check');
	lines.push('node qa/api-contract/run.mjs --host thomo@10.50.20.12');
	lines.push('```');
	lines.push('');
	return `${lines.join('\n')}\n`;
}

const api = readJson(API_PATH);
const catalog = readJson(CATALOG_PATH);
validate(api, catalog);

const clientMethods = collectClientMethods();
const report = render(api, catalog, clientMethods);
const check = process.argv.includes('--check');

if (check) {
	if (!existsSync(REPORT_PATH)) fail('parity/api-report.md absent — lance `node scripts/api-report.mjs`');
	const current = readFileSync(REPORT_PATH, 'utf8');
	if (current !== report) {
		fail(
			'parity/api-report.md périmé — relance `node scripts/api-report.mjs` et commit le diff ' +
				'(une méthode non couverte ou un rapport non régénéré fait échouer la CI)'
		);
	}
	console.log(`api-report: OK (${api.length} entrées, rapport à jour)`);
} else {
	writeFileSync(REPORT_PATH, report, 'utf8');
	const stats = summary(catalog);
	console.log(
		`api-report: écrit ${REPORT_PATH} — ${stats.exercised} exercées, ${stats.local} locales, ${stats.notExercisable} non-exerçables`
	);
}

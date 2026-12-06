#!/usr/bin/env node
// Gate « stricte identité d'API » (#226).
//
// Règle (docs/COMPATIBILITY.md) : notre client peut ajouter des méthodes, mais
// seulement sur des endpoints que la référence `v12.4` appelle déjà (helper /
// wrapper = mécanisme interne). Un endpoint absent de `parity/api-reference.json`
// est un **écart de contrat** : il doit être déclaré dans
// `parity/api-extensions.json` avec une raison, sinon la CI échoue.
//
// Le gate mesure aussi les **manques** : les endpoints de la référence que nous
// n'appelons pas. Ce sont de la dette visible, pas un échec.
//
// Usage :
//   node scripts/api-identity.mjs            # régénère parity/api-identity.md
//   node scripts/api-identity.mjs --check    # échoue si le rapport est périmé,
//                                            # si un écart n'est pas justifié ou
//                                            # si une exception ne correspond à rien
//
// Aucun réseau, aucun Docker : les endpoints de la référence viennent du
// fichier committé `parity/api-reference.json` (provenance vérifiée par
// `scripts/api-reference.mjs --check`).

import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

import { formatEndpoint, pathSegments } from './api-reference.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(HERE, '..');

export const PATHS = {
	reference: 'parity/api-reference.json',
	extensions: 'parity/api-extensions.json',
	report: 'parity/api-identity.md',
	api: 'parity/api.json',
	catalog: 'parity/api-catalog.json',
	domains: 'src/lib/api/domains',
	client: 'src/lib/api/client.ts'
};

const ANY = '*';

/** Lit un JSON ; `null` s'il est absent ou illisible. */
function readJson(path) {
	try {
		return JSON.parse(readFileSync(path, 'utf8'));
	} catch {
		return null;
	}
}

function parseSource(path, source) {
	return ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
}

/**
 * Chemin lisible d'une expression : template `${…}` → `{itemId}`, concaténation
 * `'/a' + x` → `/a/{x}`. `null` si le chemin n'est pas dérivable statiquement.
 */
function pathShape(node) {
	if (!node) return null;
	if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;

	const placeholder = (expression) => {
		if (ts.isIdentifier(expression)) return `{${expression.text}}`;
		if (ts.isPropertyAccessExpression(expression) && ts.isIdentifier(expression.name)) {
			return `{${expression.name.text}}`;
		}
		if (ts.isCallExpression(expression) && expression.arguments.length > 0) {
			return placeholder(expression.arguments[0]);
		}
		return '{id}';
	};

	if (ts.isTemplateExpression(node)) {
		let text = node.head.text;
		for (const span of node.templateSpans) text += `${placeholder(span.expression)}${span.literal.text}`;
		return text;
	}
	if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
		const left = pathShape(node.left);
		const right = pathShape(node.right);
		if (left === null && right === null) return null;
		return `${left ?? placeholder(node.left)}${right ?? placeholder(node.right)}`;
	}
	return null;
}

function stringsIn(node) {
	const found = [];
	const visit = (child) => {
		if (ts.isStringLiteral(child) && /^[A-Z]+$/.test(child.text)) found.push(child.text);
		ts.forEachChild(child, visit);
	};
	visit(node);
	return found;
}

/** Endpoints d'un corps de méthode : chaque `run({ method, path })` du domaine. */
function endpointsInBody(body) {
	/** @type {Map<string,string>} */
	const vars = new Map();
	/** @type {string[]} */
	const unresolved = [];
	const endpoints = [];

	const collect = (node) => {
		if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
			const shape = pathShape(node.initializer);
			if (shape !== null) vars.set(node.name.text, shape);
		}
		ts.forEachChild(node, collect);
	};
	collect(body);

	const visit = (node) => {
		if (
			ts.isCallExpression(node) &&
			ts.isIdentifier(node.expression) &&
			node.expression.text === 'run' &&
			node.arguments.length > 0 &&
			ts.isObjectLiteralExpression(node.arguments[0])
		) {
			let verbs = [];
			let path = null;
			for (const property of node.arguments[0].properties) {
				if (ts.isPropertyAssignment(property) && ts.isIdentifier(property.name)) {
					if (property.name.text === 'method') verbs = stringsIn(property.initializer);
					if (property.name.text === 'path') {
						path =
							pathShape(property.initializer) ??
							(ts.isIdentifier(property.initializer) ? vars.get(property.initializer.text) : null);
					}
				} else if (ts.isShorthandPropertyAssignment(property) && property.name.text === 'path') {
					path = vars.get('path') ?? null;
				}
			}
			if (path === null) {
				unresolved.push(node.getText());
				return;
			}
			for (const verb of verbs.length > 0 ? verbs : [ANY]) {
				const duplicate = endpoints.some(
					(entry) => entry.verb === verb && entry.path === path
				);
				if (!duplicate) endpoints.push({ verb, path });
			}
		}
		ts.forEachChild(node, visit);
	};
	visit(body);

	return { endpoints, unresolved };
}

/** Signatures des interfaces `*Domain` (pas des types de requête annexes). */
function interfacesOf(sourceFile) {
	const names = new Set();
	const visit = (node) => {
		if (ts.isInterfaceDeclaration(node) && node.name && /Domain$/.test(node.name.text)) {
			for (const member of node.members) {
				if (ts.isMethodSignature(member) && ts.isIdentifier(member.name)) names.add(member.name.text);
			}
		}
		ts.forEachChild(node, visit);
	};
	visit(sourceFile);
	return names;
}

function implementationsOf(sourceFile, factoryPattern) {
	const methods = new Map();
	const visit = (node) => {
		if (
			ts.isFunctionDeclaration(node) &&
			node.name &&
			factoryPattern.test(node.name.text) &&
			node.body
		) {
			const findReturn = (child) => {
				if (
					ts.isReturnStatement(child) &&
					child.expression &&
					ts.isObjectLiteralExpression(child.expression)
				) {
					return child.expression;
				}
				let found = null;
				ts.forEachChild(child, (nested) => {
					if (!found) found = findReturn(nested);
				});
				return found;
			};
			const returned = findReturn(node.body);
			if (returned) {
				for (const property of returned.properties) {
					if (ts.isMethodDeclaration(property) && ts.isIdentifier(property.name)) {
						methods.set(property.name.text, property);
					}
				}
			}
		}
		ts.forEachChild(node, visit);
	};
	visit(sourceFile);
	return methods;
}

/**
 * Méthodes publiques de notre façade et endpoints qu'elles appellent.
 *
 * @param {{ root?: string }} [options]
 * @returns {{ methods: Array<{ name: string, file: string, endpoints: Array<{verb:string,path:string}> }>,
 *   noHttp: string[], unresolved: Array<{ method: string, snippet: string }> }}
 */
export function collectClientEndpoints({ root = REPO_ROOT } = {}) {
	const methods = [];
	const unresolved = [];
	const noHttp = [];
	const domainsDir = join(root, PATHS.domains);

	for (const file of readdirSync(domainsDir).filter((name) => name.endsWith('.ts')).sort()) {
		const path = join(domainsDir, file);
		const sourceFile = parseSource(path, readFileSync(path, 'utf8'));
		const declared = interfacesOf(sourceFile);
		const implementations = implementationsOf(sourceFile, /^create\w+Domain$/);

		// Exhaustivité : une méthode de l'interface `*Domain` qui n'est pas dans
		// l'objet retourné (ou l'inverse) rendrait le gate menteur par omission.
		for (const name of declared) {
			if (!implementations.has(name)) {
				unresolved.push({
					method: name,
					snippet: 'déclarée dans l’interface du domaine sans implémentation mesurée'
				});
			}
		}
		for (const name of implementations.keys()) {
			if (!declared.has(name)) {
				unresolved.push({
					method: name,
					snippet: 'implémentée hors de l’interface du domaine mesurée'
				});
			}
		}

		for (const [name, method] of implementations) {
			if (!declared.has(name) || !method.body) continue;
			const { endpoints, unresolved: unknown } = endpointsInBody(method.body);
			if (endpoints.length === 0) {
				noHttp.push(name);
				continue;
			}
			for (const snippet of unknown) unresolved.push({ method: name, snippet });
			methods.push({ name, file: relative(root, path), endpoints });
		}
	}

	// Méthodes transversales de `client.ts` (auth, session, découverte).
	const clientPath = join(root, PATHS.client);
	const clientFile = parseSource(clientPath, readFileSync(clientPath, 'utf8'));
	const clientImpl = implementationsOf(clientFile, /^createJellyfinApiClient$/);
	for (const [name, method] of clientImpl) {
		if (!method.body) continue;
		const { endpoints, unresolved: unknown } = endpointsInBody(method.body);
		if (endpoints.length === 0) continue;
		for (const snippet of unknown) unresolved.push({ method: name, snippet });
		methods.push({ name, file: relative(root, clientPath), endpoints });
	}

	methods.sort((a, b) => a.name.localeCompare(b.name));
	noHttp.sort();
	return { methods, noHttp, unresolved };
}

/** Endpoint de référence structurel. */
function parseEndpoint(endpoint) {
	const space = endpoint.indexOf(' ');
	const verb = endpoint.slice(0, space) || ANY;
	const segments = endpoint
		.slice(space + 1)
		.split('/')
		.filter(Boolean);
	return { verb, segments };
}

/** Un endpoint de notre client tombe-t-il sur un endpoint de la référence ? */
export function endpointMatches(our, reference) {
	if (our.verb !== ANY && reference.verb !== ANY && our.verb !== reference.verb) return false;
	const ours = pathSegments(our.path);
	if (ours.length !== reference.segments.length) return false;
	return ours.every(
		(segment, index) => segment === '{}' || reference.segments[index] === '{}' || segment === reference.segments[index]
	);
}

/**
 * Compare nos endpoints à la référence.
 *
 * @param {Array<{name:string,file:string,endpoints:Array<{verb:string,path:string}>}>} methods
 * @param {Array<{endpoint:string,members:string[]}>} reference
 */
export function compare(methods, reference) {
	const parsed = reference.map((entry) => ({ ...parseEndpoint(entry.endpoint), members: entry.members }));
	const gaps = [];
	const conform = [];
	const matchedReference = new Set();

	for (const method of methods) {
		const failures = [];
		for (const endpoint of method.endpoints) {
			const display = formatEndpoint(endpoint.verb, endpoint.path);
			const hits = parsed.filter((candidate) => endpointMatches(endpoint, candidate));
			if (hits.length === 0) failures.push({ method: method.name, file: method.file, endpoint, display });
			else for (const hit of hits) matchedReference.add(hit);
		}
		if (failures.length === 0) conform.push(method);
		else gaps.push(...failures);
	}

	const missing = parsed.filter((candidate) => !matchedReference.has(candidate));
	return { conform, gaps, missing };
}

/** Une entrée d'exception est-elle valide ? (structure, pas correspondance) */
function validateExtension(entry, index) {
	const where = `parity/api-extensions.json[${index}]`;
	if (!entry || typeof entry !== 'object') return `${where} : entrée non objet`;
	for (const key of ['method', 'endpoint', 'reason', 'since']) {
		if (typeof entry[key] !== 'string' || !entry[key].trim()) return `${where} : champ \`${key}\` manquant`;
	}
	if (!/^\d{4}-\d{2}-\d{2}$/.test(entry.since)) return `${where} : \`since\` doit être AAAA-MM-JJ`;
	if (!/^(GET|POST|PUT|PATCH|DELETE) \/.+/.test(entry.endpoint)) {
		return `${where} : \`endpoint\` doit être « VERBE /chemin » (ex. « POST /Collections/{id}/Items »)`;
	}
	return null;
}

/**
 * Vérifie que les exceptions couvrent exactement les écarts (pas de morte).
 *
 * @param {Array<{method:string,endpoint:{verb:string,path:string},display:string}>} gaps
 * @param {Array<object>} extensions
 */
export function reconcile(gaps, extensions) {
	const problems = [];
	const byKey = new Map();
	for (const gap of gaps) {
		const display = formatEndpoint(gap.endpoint.verb, gap.endpoint.path);
		const key = `${gap.method} ${display}`;
		if (byKey.has(key)) continue;
		byKey.set(key, { ...gap, display, justified: null });
	}

	for (const [index, entry] of extensions.entries()) {
		const invalid = validateExtension(entry, index);
		if (invalid) {
			problems.push(invalid);
			continue;
		}
		const space = entry.endpoint.indexOf(' ');
		if (space < 0) {
			problems.push(`parity/api-extensions.json[${index}] : \`endpoint\` doit être « VERBE /chemin »`);
			continue;
		}
		const key = `${entry.method} ${formatEndpoint(entry.endpoint.slice(0, space), entry.endpoint.slice(space + 1))}`;
		const gap = byKey.get(key);
		if (!gap) {
			problems.push(
				`exception morte : \`${entry.method}\` ${entry.endpoint} ne correspond à aucun écart — ` +
					'retire l’entrée de parity/api-extensions.json'
			);
			continue;
		}
		if (gap.justified) {
			problems.push(`écart \`${gap.method}\` ${gap.display} justifié deux fois`);
			continue;
		}
		gap.justified = entry;
	}

	for (const gap of byKey.values()) {
		if (!gap.justified) {
			problems.push(
				`\`${gap.method}\` appelle ${gap.display} (${gap.file}), absent de la référence ` +
					'v12.4 : ajoute-le à parity/api-extensions.json avec une raison, ou retire le code'
			);
		}
	}

	return { gaps: [...byKey.values()], problems };
}

function catalogReasons(root) {
	const catalog = readJson(join(root, PATHS.catalog)) ?? [];
	return new Map(catalog.map((entry) => [entry.member, entry]));
}

function render({ methods, noHttp, conform, gaps, missing, reference, root }) {
	const catalog = catalogReasons(root);
	const justified = gaps.filter((gap) => gap.justified);
	const unjustified = gaps.filter((gap) => !gap.justified);
	const endpoints = methods.reduce((total, method) => total + method.endpoints.length, 0);

	const lines = [];
	lines.push('# Identité d’API — gate #226');
	lines.push('');
	lines.push(
		`Généré par \`node scripts/api-identity.mjs\` depuis \`parity/api-reference.json\` ` +
			`(${reference.endpoints.length} endpoints de la référence ` +
			`\`${reference.reference.project}@${reference.reference.version}\`, commit ` +
			`\`${reference.reference.commit.slice(0, 7)}\`), \`${PATHS.domains}/*\`, ` +
			`\`${PATHS.client}\` et \`${PATHS.extensions}\`. Ne pas éditer à la main.`
	);
	lines.push('');
	lines.push('## Règle');
	lines.push('');
	lines.push(
		'Une méthode de notre client peut ajouter une surface (helper, wrapper) seulement si ' +
			'**l’endpoint qu’elle appelle est déjà appelé par la référence**. Un endpoint absent de ' +
			'la référence est un écart de contrat : il est déclaré dans `parity/api-extensions.json` ' +
			'avec une raison, sinon le gate échoue. Un endpoint de la référence que nous n’appelons ' +
			'pas est un **manque** (dette visible, pas un échec).'
	);
	lines.push('');
	lines.push('## Chiffre');
	lines.push('');
	lines.push(`- **${methods.length} méthodes** portent ${endpoints} appels HTTP (sur ${methods.length + noHttp.length} méthodes publiques) ;`);
	lines.push(
		`- **${conform.length} conformes** : tous leurs endpoints existent dans la référence ;`
	);
	lines.push(
		`- **${justified.length} écarts justifiés** (${gaps.length - justified.length} non justifiés) : ` +
			'endpoints absents de la référence, déclarés dans `parity/api-extensions.json` ;'
	);
	lines.push(
		`- **${missing.length} manques** : endpoints de la référence que nous ne couvrons pas encore.`
	);
	if (noHttp.length > 0) {
		lines.push(
			`- ${noHttp.length} méthodes sans appel HTTP (WebSocket ou construction d’URL) : ` +
				noHttp.map((name) => `\`${name}\``).join(', ') +
				'.'
		);
	}
	lines.push('');
	lines.push('## Conformes');
	lines.push('');
	lines.push('| Méthode | Endpoints |');
	lines.push('| --- | --- |');
	for (const method of conform) {
		const list = method.endpoints
			.map((endpoint) => `\`${formatEndpoint(endpoint.verb, endpoint.path)}\``)
			.join(', ');
		lines.push(`| \`${method.name}\` | ${list} |`);
	}
	lines.push('');
	lines.push('## Écarts justifiés');
	lines.push('');
	if (justified.length === 0) lines.push('Aucun.');
	else {
		lines.push('| Méthode | Endpoint | Raison | Depuis |');
		lines.push('| --- | --- | --- | --- |');
		for (const gap of justified) {
			const reason = gap.justified.reason.replaceAll('|', '\\|');
			lines.push(`| \`${gap.method}\` | \`${gap.display}\` | ${reason} | ${gap.justified.since} |`);
		}
	}
	if (unjustified.length > 0) {
		lines.push('');
		lines.push('### Écarts NON justifiés (le gate échoue)');
		lines.push('');
		for (const gap of unjustified) {
			lines.push(
				`- \`${gap.method}\` appelle \`${gap.display}\` (${gap.file}) — ajoute-le à ` +
					'`parity/api-extensions.json` avec une raison, ou retire le code.'
			);
		}
	}
	lines.push('');
	lines.push('## Manques (dette visible)');
	lines.push('');
	if (missing.length === 0) lines.push('Aucun.');
	else {
		lines.push('| Endpoint de la référence | Membres de la référence | Note catalogue |');
		lines.push('| --- | --- | --- |');
		for (const endpoint of missing) {
			const display = `${endpoint.verb} /${endpoint.segments.join('/')}`;
			const members = endpoint.members.map((name) => `\`${name}\``).join(', ') || '—';
			const note = endpoint.members
				.map((name) => catalog.get(name))
				.filter((entry) => entry?.status === 'local')
				.map((entry) => `${entry.member} : ${entry.reason}`)
				.join(' ; ');
			lines.push(`| \`${display}\` | ${members} | ${note.replaceAll('|', '\\|') || '—'} |`);
		}
	}
	lines.push('');
	lines.push('## Vérification');
	lines.push('');
	lines.push('```sh');
	lines.push('node scripts/api-reference.mjs --check');
	lines.push('node scripts/api-identity.mjs --check');
	lines.push('```');
	lines.push('');
	return `${lines.join('\n')}\n`;
}

/** Charge et valide les entrées nécessaires au gate. */
export function load({ root = REPO_ROOT } = {}) {
	const reference = readJson(join(root, PATHS.reference));
	if (!reference) throw new Error(`${PATHS.reference} absent — lance \`node scripts/api-reference.mjs --fetch\``);
	const api = readJson(join(root, PATHS.api));
	if (!Array.isArray(api)) throw new Error(`${PATHS.api} absent ou illisible`);
	const extensions = readJson(join(root, PATHS.extensions)) ?? [];
	if (!Array.isArray(extensions)) throw new Error(`${PATHS.extensions} doit être un tableau`);

	const { methods, noHttp, unresolved } = collectClientEndpoints({ root });
	if (unresolved.length > 0) {
		throw new Error(
			'chemins indéterminés dans les domaines (le gate doit être exhaustif) : ' +
				unresolved.map((item) => `${item.method} → ${item.snippet.replaceAll('\n', ' ')}`).join(' | ')
		);
	}

	const { conform, gaps, missing } = compare(methods, reference.endpoints);
	const reconciled = reconcile(gaps, extensions);
	return { root, reference, api, extensions, methods, noHttp, conform, gaps: reconciled.gaps, missing, problems: reconciled.problems };
}

export function check({ root = REPO_ROOT } = {}) {
	const state = load({ root });
	if (state.problems.length > 0) {
		return {
			ok: false,
			problems: state.problems,
			summary:
				`${state.methods.length} méthodes, ${state.conform.length} conformes, ` +
				`${state.gaps.length} écarts, ${state.missing.length} manques`
		};
	}
	const expected = render(state);
	const reportPath = join(root, PATHS.report);
	const current = existsSync(reportPath) ? readFileSync(reportPath, 'utf8') : null;
	if (current === null) {
		return {
			ok: false,
			problems: [`${PATHS.report} absent — lance \`node scripts/api-identity.mjs\``],
			summary:
				`${state.methods.length} méthodes, ${state.conform.length} conformes, ` +
				`${state.gaps.length} écarts, ${state.missing.length} manques`
		};
	}
	if (current !== expected) {
		return {
			ok: false,
			problems: [`${PATHS.report} périmé — lance \`node scripts/api-identity.mjs\` et commit le diff`],
			summary:
				`${state.methods.length} méthodes, ${state.conform.length} conformes, ` +
				`${state.gaps.length} écarts, ${state.missing.length} manques`
		};
	}
	return {
		ok: true,
		summary:
			`${state.methods.length} méthodes, ${state.conform.length} conformes, ` +
			`${state.gaps.length} écarts justifiés, ${state.missing.length} manques`
	};
}

function usage() {
	console.log(`Usage: node scripts/api-identity.mjs [options]

  --check            vérifie le rapport et la couverture des exceptions
  --root <dir>       dépôt à vérifier (défaut : racine du dépôt)`);
}

function parseArgs(argv) {
	const args = {};
	for (let index = 0; index < argv.length; index += 1) {
		const arg = argv[index];
		if (arg === '--check') args.check = true;
		else if (arg === '--help' || arg === '-h') args.help = true;
		else if (arg === '--root') {
			const value = argv[index + 1];
			if (!value) throw new Error('--root attend un chemin');
			args.root = value;
			index += 1;
		} else throw new Error(`option inconnue : ${arg}`);
	}
	return args;
}

function main() {
	const args = parseArgs(process.argv.slice(2));
	if (args.help) {
		usage();
		return;
	}
	const root = args.root ? resolve(args.root) : REPO_ROOT;

	if (args.check) {
		const result = check({ root });
		if (!result.ok) {
			console.error(`api-identity: ${result.problems.length} problème(s) — ${result.summary}`);
			for (const problem of result.problems) console.error(`  - ${problem}`);
			process.exitCode = 1;
			return;
		}
		console.log(`api-identity: OK (${result.summary})`);
		return;
	}

	const state = load({ root });
	const reportPath = join(root, PATHS.report);
	writeFileSync(reportPath, render(state), 'utf8');
	console.log(
		`api-identity: écrit ${relative(root, reportPath)} — ${state.methods.length} méthodes, ` +
			`${state.conform.length} conformes, ${state.gaps.length} écarts, ${state.missing.length} manques`
	);
	if (state.problems.length > 0) {
		for (const problem of state.problems) console.error(`  ! ${problem}`);
		process.exitCode = 1;
	}
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
	try {
		main();
	} catch (error) {
		console.error(`api-identity: ${error instanceof Error ? error.message : String(error)}`);
		process.exitCode = 1;
	}
}

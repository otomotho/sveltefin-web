#!/usr/bin/env node
// Inventaire des endpoints HTTP *appelés par la référence* épinglée (`version.json`).
//
// Sortie : `parity/api-reference.json` — la surface de contrat de la release
// `v12.4`, dérivée de trois sources, toutes épinglées et vérifiables :
//
//   1. `jellyfin-apiclient` (version + intégrité lues dans le `package-lock.json`
//      du clone de référence) : les endpoints des membres `apiClient.*` ;
//   2. `@jellyfin/sdk` 1.0.2 (même version que la référence) : les endpoints des
//      appels SDK directs présents dans les sources de la référence ;
//   3. les `getUrl(...)` bruts des sources de la référence (wizard, admin, etc.).
//
// Aucun endpoint n'est inventé : chacun est extrait d'une source épinglée. Le
// fichier est committé ; `--check` vérifie sa provenance (commit de référence,
// version et intégrité du paquet) sans réseau. La régénération exige les sources
// du paquet : `node scripts/api-reference.mjs --fetch`.
//
// Usage :
//   node scripts/api-reference.mjs                 # régénère (sources en cache requises)
//   node scripts/api-reference.mjs --fetch         # télécharge d'abord le paquet épinglé
//   node scripts/api-reference.mjs --check         # vérifie provenance + contenu
//   node scripts/api-reference.mjs --reference <clone>

import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

import { readVersion } from './version.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(HERE, '..');
export const OUTPUT = 'parity/api-reference.json';
export const API_CACHE = '.cache/jellyfin-apiclient';

// Verbe HTTP d'un endpoint non déterminable (ex. URL construite passée à un
// helper générique) : la comparaison l'accepte pour n'importe quel verbe.
const ANY = '*';

/**
 * @typedef {{ verb: string, path: string }} RawEndpoint
 * @typedef {{ reference: { project: string, commit: string, version: string },
 *   sources: { apiclient: { version: string, integrity: string }, sdk: { version: string } },
 *   endpoints: Array<{ endpoint: string, members: string[] }> }} ReferenceInventory
 */

/** Lit un JSON ; `null` s'il est absent ou illisible. */
function readJson(path) {
	try {
		return JSON.parse(readFileSync(path, 'utf8'));
	} catch {
		return null;
	}
}

/** Lit un fichier texte ; `null` s'il est absent. */
function readText(path) {
	try {
		return readFileSync(path, 'utf8');
	} catch {
		return null;
	}
}

function parseSource(path, source, { js = false } = {}) {
	const kind =
		js || path.endsWith('.js') || path.endsWith('.jsx')
			? ts.ScriptKind.JSX
			: ts.ScriptKind.TSX;
	return ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, kind);
}

/** Liste récursive des sources de la référence. */
export function referenceSources(srcDir) {
	/** @type {string[]} */
	const files = [];
	const walk = (dir) => {
		for (const entry of readdirSync(dir)) {
			if (entry === 'node_modules' || entry.startsWith('.')) continue;
			const path = join(dir, entry);
			if (statSync(path).isDirectory()) walk(path);
			else if (/\.(?:js|jsx|ts|tsx)$/.test(entry) && !entry.endsWith('.d.ts')) files.push(path);
		}
	};
	if (existsSync(srcDir)) walk(srcDir);
	return files.sort();
}

/**
 * Remplace chaque interpolation d'un template par `{}` (segment dynamique).
 * Les concaténations `a + b` (où `a` est littéral) sont traitées pareil.
 */
function literalShape(node) {
	if (!node) return null;
	if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
	if (ts.isTemplateExpression(node)) {
		let text = node.head.text;
		for (const span of node.templateSpans) text += `\u0000${span.literal.text}`;
		return text;
	}
	// Le client généré du SDK applique `.replace('{id}', …)` sur le gabarit.
	if (
		ts.isCallExpression(node) &&
		ts.isPropertyAccessExpression(node.expression) &&
		node.expression.name.text === 'replace'
	) {
		return literalShape(node.expression.expression);
	}
	if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
		const left = literalShape(node.left);
		const right = literalShape(node.right);
		if (left === null && right === null) return null;
		return `${left ?? '\u0000'}${right ?? '\u0000'}`;
	}
	return null;
}

/** Segments canoniques d'un chemin (segment dynamique = `{}`). */
export function pathSegments(path) {
	// `{id}`, `${…}` et `{}{}` deviennent un unique segment dynamique : un
	// segment qui contient un placeholder est comparé comme `{}`.
	const parts = String(path)
		.replace(/\{[^}]*\}/g, '\u0000')
		.split('/')
		.filter(Boolean);
	return parts.map((part) => (part.includes('\u0000') ? '{}' : part.toLowerCase()));
}

/** Forme lisible et stable d'un endpoint, utilisée par la comparaison. */
export function formatEndpoint(verb, path) {
	return `${verb.toUpperCase()} /${pathSegments(path).join('/')}`;
}

/**
 * Extrait les endpoints directs d'un corps de méthode `ApiClient` : chemins
 * passés à `getUrl`, verbes des objets `ajax/fetch` (y compris via une variable
 * intermédiaire `const method = … ? 'POST' : 'DELETE'`) et concaténations
 * (`url += …`) qui complètent l'URL.
 */
function methodEndpoints(sourceFile, method) {
	if (!method.body) return { paths: [], verbs: new Set(), defaults: new Set() };

	/** @type {Map<string,string>} */
	const vars = new Map();
	/** @type {Map<string,string[]>} */
	const verbVars = new Map();
	/** @type {string[]} */
	const paths = [];
	/** @type {Set<string>} */
	const appends = new Set();
	const verbs = new Set();
	let usesGetJson = false;
	let usesImagePrefix = false;

	const stringsIn = (node) => {
		const found = new Set();
		const visit = (child) => {
			if (ts.isStringLiteral(child) && /^[A-Z]+$/.test(child.text)) found.add(child.text);
			ts.forEachChild(child, visit);
		};
		visit(node);
		return [...found];
	};

	const visit = (node) => {
		if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
			const shape = literalShape(node.initializer);
			if (shape !== null) vars.set(node.name.text, shape);
			if (node.name.text === 'method' || node.name.text === 'type') {
				verbVars.set(node.name.text, stringsIn(node.initializer));
			}
		}
		if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusEqualsToken) {
			const shape = literalShape(node.right);
			if (shape !== null) appends.add(shape);
		}
		if (ts.isCallExpression(node)) {
			const callee = node.expression;
			const name = ts.isPropertyAccessExpression(callee)
				? callee.name.text
				: ts.isIdentifier(callee)
					? callee.text
					: null;
			if (name === 'getUrl') {
				const arg = node.arguments[0];
				const shape = literalShape(arg);
				if (shape !== null) paths.push(shape);
				else if (ts.isIdentifier(arg) && vars.has(arg.text)) paths.push(vars.get(arg.text));
			}
			if (name === 'getJSON') usesGetJson = true;
			if (name === 'getRemoteImagePrefix') usesImagePrefix = true;
		}
		if (ts.isPropertyAssignment(node) && ts.isIdentifier(node.name) && node.name.text === 'type') {
			for (const value of stringsIn(node.initializer)) verbs.add(value);
			if (ts.isIdentifier(node.initializer) && verbVars.has(node.initializer.text)) {
				for (const value of verbVars.get(node.initializer.text)) verbs.add(value);
			}
		}
		ts.forEachChild(node, visit);
	};
	visit(method.body);

	// `url += '/x'` complète le dernier `getUrl` : produit le chemin court et le
	// chemin long (le suffixe est conditionnel dans l'apiclient).
	const completed = [];
	for (const path of paths) {
		completed.push(path);
		if (appends.size > 0) {
			let current = path;
			for (const append of appends) {
				current += append;
				completed.push(current);
			}
		}
	}

	return {
		paths: completed.map((path) =>
			usesImagePrefix && path.startsWith('\u0000') ? `Items/{}${path.slice(1)}` : path
		),
		verbs,
		usesGetJson
	};
}

/**
 * Endpoints des membres `ApiClient` atteints par la référence (transitivement :
 * `getCurrentUser` délègue à `getUser`).
 */
export function legacyEndpoints(sourceFile, wantedMembers) {
	const methods = new Map();
	const visit = (node) => {
		if (
			ts.isClassDeclaration(node) &&
			node.name?.text === 'ApiClient'
		) {
			for (const member of node.members) {
				if (ts.isMethodDeclaration(member) && ts.isIdentifier(member.name)) {
					methods.set(member.name.text, member);
				}
			}
		}
		ts.forEachChild(node, visit);
	};
	visit(sourceFile);

	const resolved = new Map();
	const resolveMember = (name, seen = new Set()) => {
		if (resolved.has(name)) return resolved.get(name);
		if (seen.has(name)) return [];
		const method = methods.get(name);
		if (!method) return [];
		seen.add(name);

		const own = methodEndpoints(sourceFile, method);
		const verbs = own.verbs.size > 0 ? own.verbs : new Set([own.usesGetJson ? 'GET' : ANY]);
		const endpoints = [];
		for (const path of own.paths) {
			for (const verb of verbs) endpoints.push({ verb, path });
		}

		// Délégations à d'autres méthodes de la classe.
		const delegated = new Set();
		const walk = (node) => {
			if (
				ts.isCallExpression(node) &&
				ts.isPropertyAccessExpression(node.expression) &&
				node.expression.expression.getText(sourceFile) === 'this' &&
				methods.has(node.expression.name.text)
			) {
				delegated.add(node.expression.name.text);
			}
			ts.forEachChild(node, walk);
		};
		walk(method.body);
		for (const other of delegated) {
			for (const endpoint of resolveMember(other, new Set(seen))) endpoints.push(endpoint);
		}

		resolved.set(name, endpoints);
		return endpoints;
	};

	const byMember = new Map();
	for (const name of wantedMembers) {
		const endpoints = resolveMember(name);
		if (endpoints.length > 0) byMember.set(name, endpoints);
	}
	return byMember;
}

/** Table `méthode SDK → { verb, path }` depuis les createurs de paramètres. */
export function sdkMethodTable(sdkDir) {
	const apiDir = join(sdkDir, 'lib/generated-client/api');
	const table = new Map();
	if (!existsSync(apiDir)) return table;

	for (const file of readdirSync(apiDir).filter((name) => name.endsWith('.js'))) {
		const source = readFileSync(join(apiDir, file), 'utf8');
		const sourceFile = parseSource(file, source, { js: true });
		const visit = (node) => {
			if (
				ts.isPropertyAssignment(node) &&
				ts.isIdentifier(node.name) &&
				(ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))
			) {
				let path = null;
				let verb = null;
				const walk = (child) => {
					if (
						ts.isVariableDeclaration(child) &&
						ts.isIdentifier(child.name) &&
						child.name.text === 'localVarPath' &&
						child.initializer
					) {
						const shape = literalShape(child.initializer);
						if (shape !== null) path = shape;
					}
					if (
						ts.isPropertyAssignment(child) &&
						ts.isIdentifier(child.name) &&
						child.name.text === 'method' &&
						ts.isStringLiteral(child.initializer)
					) {
						verb = child.initializer.text;
					}
					ts.forEachChild(child, walk);
				};
				walk(node.initializer.body);
				if (path !== null && verb) {
					if (!table.has(node.name.text)) table.set(node.name.text, []);
					table.get(node.name.text).push({ verb, path });
				}
			}
			ts.forEachChild(node, visit);
		};
		visit(sourceFile);
	}
	return table;
}

/**
 * Endpoints des appels SDK directs des sources de la référence :
 * `getXxxApi(api).method(...)` et `const x = getXxxApi(api); x.method(...)`.
 */
export function sdkDirectEndpoints(files, table) {
	/** @type {Map<string, string[]>} */
	const byMethod = new Map();
	const isApiFactory = (node) =>
		node &&
		ts.isCallExpression(node) &&
		ts.isIdentifier(node.expression) &&
		/^get\w+Api$/.test(node.expression.text);

	for (const path of files) {
		const source = readFileSync(path, 'utf8');
		const sourceFile = parseSource(path, source);
		const aliases = new Set();
		const visit = (node) => {
			if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && isApiFactory(node.initializer)) {
				aliases.add(node.name.text);
			}
			if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
				const receiver = node.expression.expression;
				const name = node.expression.name.text;
				const fromApi =
					isApiFactory(receiver) || (ts.isIdentifier(receiver) && aliases.has(receiver.text));
				if (fromApi && table.has(name)) {
					if (!byMethod.has(name)) byMethod.set(name, []);
					byMethod.get(name).push(relative(REPO_ROOT, path));
				}
			}
			ts.forEachChild(node, visit);
		};
		visit(sourceFile);
	}
	return byMethod;
}

/**
 * Endpoints des `getUrl(...)` bruts (hors apiclient) et des URL littérales
 * passées à `ajax({ url: … })`. Le verbe vient de l'appel englobant quand il
 * est déterminable (`getJSON` → GET, `ajax({ type })`, `get` → GET) ; sinon `*`,
 * qui accepte n'importe quel verbe à la comparaison.
 */
export function rawEndpoints(files) {
	/** @type {Array<{verb:string,path:string,file:string}>} */
	const found = [];

	for (const path of files) {
		const source = readFileSync(path, 'utf8');
		const sourceFile = parseSource(path, source);
		const visit = (node) => {
			if (
				ts.isCallExpression(node) &&
				ts.isPropertyAccessExpression(node.expression) &&
				node.expression.name.text === 'getUrl'
			) {
				const shape = literalShape(node.arguments[0]);
				if (shape !== null) {
					found.push({
						verb: verbAround(sourceFile, node),
						path: shape,
						file: relative(REPO_ROOT, path)
					});
				}
			}
			// URL construite à la main : `api.basePath + '/Playback/BitrateTest?…'`.
			if (
				ts.isBinaryExpression(node) &&
				node.operatorToken.kind === ts.SyntaxKind.PlusToken &&
				ts.isPropertyAccessExpression(node.left) &&
				ts.isIdentifier(node.left.name) &&
				node.left.name.text === 'basePath' &&
				node.right &&
				(ts.isStringLiteral(node.right) || ts.isTemplateExpression(node.right))
			) {
				const shape = literalShape(node.right);
				if (shape !== null) {
					found.push({
						verb: verbAround(sourceFile, node),
						path: shape,
						file: relative(REPO_ROOT, path)
					});
				}
			}
			ts.forEachChild(node, visit);
		};
		visit(sourceFile);
	}
	return found;
}

/**
 * Un `getUrl(...)` brut n'est un endpoint REST que si son chemin littéral est
 * exploitable : pas de query, pas de base runtime (`{}` en premier segment),
 * pas d'asset web (`web/…`, `*.jpg`), pas de segment vide ou à espaces.
 */
function isServicePath(path) {
	const withoutQuery = String(path).split('?')[0];
	if (!withoutQuery || /\s/.test(withoutQuery)) return false;
	const segments = withoutQuery.split('/').filter(Boolean);
	if (segments.length === 0) return false;
	if (segments[0] === '\u0000' || segments[0] === '{}') return false;
	if (/^web$/i.test(segments[0])) return false;
	const last = segments[segments.length - 1];
	if (/\.[a-z0-9]{2,4}$/i.test(last)) return false;
	return true;
}

/** Verbe du premier appel `getJSON`/`get`/`ajax`/`fetch` qui englobe `node`. */
function verbAround(sourceFile, node) {
	let current = node.parent;
	while (current) {
		if (ts.isCallExpression(current) && ts.isPropertyAccessExpression(current.expression)) {
			const name = current.expression.name.text;
			if (name === 'getJSON' || name === 'get') return 'GET';
			if (name === 'ajax' || name === 'fetch') {
				const options = current.arguments[0];
				if (options && ts.isObjectLiteralExpression(options)) {
					for (const property of options.properties) {
						if (
							ts.isPropertyAssignment(property) &&
							ts.isIdentifier(property.name) &&
							(property.name.text === 'type' || property.name.text === 'method') &&
							ts.isStringLiteral(property.initializer)
						) {
							return property.initializer.text;
						}
					}
				}
				return ANY;
			}
		}
		current = current.parent;
	}
	return ANY;
}

/** Noms des méthodes de la classe `ApiClient`. */
export function legacyMemberNames(sourceFile) {
	const names = new Set();
	const visit = (node) => {
		if (ts.isClassDeclaration(node) && node.name?.text === 'ApiClient') {
			for (const member of node.members) {
				if (ts.isMethodDeclaration(member) && ts.isIdentifier(member.name)) {
					names.add(member.name.text);
				}
			}
		}
		ts.forEachChild(node, visit);
	};
	visit(sourceFile);
	return names;
}

/**
 * Membres `ApiClient` réellement référencés par les sources de la référence :
 * accès `apiClient.x` / `window.ApiClient.x` et dispatch dynamique
 * `apiClient['reportPlaybackProgress']` (chaîne littérale égale à un nom de
 * méthode de la classe).
 */
export function referencedMembers(files, inventoryMembers, methodNames = new Set()) {
	const names = new Set(inventoryMembers);
	for (const path of files) {
		const source = readFileSync(path, 'utf8');
		const sourceFile = parseSource(path, source);
		const visit = (node) => {
			if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.name)) {
				const base = node.expression;
				const isClient =
					(ts.isIdentifier(base) && /ApiClient$/.test(base.text)) ||
					(ts.isPropertyAccessExpression(base) && /ApiClient$/.test(base.name.text)) ||
					(ts.isCallExpression(base) &&
						((ts.isIdentifier(base.expression) && base.expression.text === 'getApiClient') ||
							(ts.isPropertyAccessExpression(base.expression) &&
								base.expression.name.text === 'getApiClient')));
				if (isClient) names.add(node.name.text);
			}
			if (
				ts.isElementAccessExpression(node) &&
				(ts.isIdentifier(node.expression) ? /ApiClient$/.test(node.expression.text) : false) &&
				node.argumentExpression &&
				(ts.isStringLiteral(node.argumentExpression) ||
					ts.isNoSubstitutionTemplateLiteral(node.argumentExpression))
			) {
				names.add(node.argumentExpression.text);
			}
			if (
				(ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
				methodNames.has(node.text)
			) {
				names.add(node.text);
			}
			ts.forEachChild(node, visit);
		};
		visit(sourceFile);
	}
	return [...names].filter((name) => name !== 'constructor');
}

/** Provenance lue dans le clone de référence (sans réseau). */
export function readProvenance(referenceDir, root = REPO_ROOT) {
	const version = readVersion(root);
	const lock = readJson(join(referenceDir, 'package-lock.json')) ?? {};
	const packages = lock.packages ?? {};
	const entry = packages['node_modules/jellyfin-apiclient'];
	const sdkEntry = packages['node_modules/@jellyfin/sdk'];

	if (!entry) {
		throw new Error(
			'package-lock.json de la référence sans jellyfin-apiclient : clone incomplet ' +
				'(`node scripts/parity-inventory.mjs` le crée)'
		);
	}
	if (!sdkEntry?.version) {
		throw new Error('package-lock.json de la référence sans @jellyfin/sdk : clone incomplet');
	}

	return {
		reference: {
			project: version.reference.project,
			commit: version.reference.commit,
			version: version.reference.version
		},
		sources: {
			apiclient: {
				version: entry.version,
				integrity: entry.integrity,
				resolved: entry.resolved
			},
			sdk: { version: sdkEntry.version }
		}
	};
}

/** Télécharge le paquet `jellyfin-apiclient` épinglé, vérifie l'intégrité, extrait les sources. */
export async function fetchApiclient(provenance, cacheRoot = join(REPO_ROOT, API_CACHE)) {
	const { version, integrity, resolved } = provenance.sources.apiclient;
	const target = join(cacheRoot, version);
	const sourcePath = join(target, 'src/apiClient.js');
	if (existsSync(sourcePath)) return target;

	if (!resolved) throw new Error('package-lock.json sans URL `resolved` pour jellyfin-apiclient');
	mkdirSync(cacheRoot, { recursive: true });
	const work = mkdtempSync(join(tmpdir(), 'apiclient-'));
	const tarball = join(work, 'package.tgz');

	const response = await fetch(resolved);
	if (!response.ok) throw new Error(`téléchargement ${resolved} : HTTP ${response.status}`);
	const buffer = Buffer.from(await response.arrayBuffer());
	const digest = `sha512-${createHash('sha512').update(buffer).digest('base64')}`;
	if (integrity && digest !== integrity) {
		rmSync(work, { recursive: true, force: true });
		throw new Error(`intégrité de jellyfin-apiclient@${version} invalide (${digest} ≠ ${integrity})`);
	}
	writeFileSync(tarball, buffer);
	execFileSync('tar', ['-xzf', tarball, '-C', work]);
	const mapPath = join(work, 'package/dist/jellyfin-apiclient.js.map');
	if (!existsSync(mapPath)) throw new Error('paquet sans sourcemap : impossible d’extraire les sources');
	const map = JSON.parse(readFileSync(mapPath, 'utf8'));
	mkdirSync(join(target, 'src'), { recursive: true });
	for (let index = 0; index < map.sources.length; index += 1) {
		const name = map.sources[index];
		if (!/src\/apiClient(?:Core)?\.js$/.test(name)) continue;
		writeFileSync(join(target, 'src', name.split('/').pop()), map.sourcesContent[index] ?? '');
	}
	rmSync(work, { recursive: true, force: true });
	return target;
}

/**
 * Construit l'inventaire complet.
 *
 * @param {{ root?: string, referenceDir?: string, apiclientDir?: string, sdkDir?: string }} [options]
 * @returns {ReferenceInventory}
 */
export function buildReferenceInventory({
	root = REPO_ROOT,
	referenceDir = join(root, '.cache/jellyfin-web'),
	apiclientDir = join(root, API_CACHE),
	sdkDir = join(root, 'node_modules/@jellyfin/sdk')
} = {}) {
	const provenance = readProvenance(referenceDir, root);
	const api = readJson(join(root, 'parity/api.json')) ?? [];
	if (!Array.isArray(api) || api.length === 0) throw new Error('parity/api.json absent ou vide');

	const apiclientSource = readText(join(apiclientDir, provenance.sources.apiclient.version, 'src/apiClient.js'));
	if (apiclientSource === null) {
		throw new Error(
			`sources de jellyfin-apiclient@${provenance.sources.apiclient.version} absentes — ` +
				'lance `node scripts/api-reference.mjs --fetch`'
		);
	}

	const apiclientFile = parseSource('apiClient.js', apiclientSource, { js: true });
	const files = referenceSources(join(referenceDir, 'src'));
	const members = referencedMembers(
		files,
		api.map((entry) => entry.name),
		legacyMemberNames(apiclientFile)
	);
	const legacy = legacyEndpoints(apiclientFile, members);

	const sdkTable = sdkMethodTable(sdkDir);
	const sdkCalls = sdkDirectEndpoints(files, sdkTable);
	const sdkEndpoints = [];
	for (const [method, filesUsed] of sdkCalls) {
		for (const { verb, path } of sdkTable.get(method)) {
			sdkEndpoints.push({ verb, path, member: method, files: filesUsed });
		}
	}

	const raw = rawEndpoints(files);

	/** @type {Map<string, Set<string>>} */
	const byEndpoint = new Map();
	const remember = (verb, path, member) => {
		const endpoint = formatEndpoint(verb, path);
		if (!byEndpoint.has(endpoint)) byEndpoint.set(endpoint, new Set());
		if (member) byEndpoint.get(endpoint).add(member);
	};

	for (const [member, endpoints] of legacy) {
		for (const { verb, path } of endpoints) remember(verb, path, member);
	}
	for (const endpoint of sdkEndpoints) remember(endpoint.verb, endpoint.path, endpoint.member);
	for (const endpoint of raw) {
		if (!isServicePath(endpoint.path)) continue;
		remember(endpoint.verb, endpoint.path.split('?')[0], undefined);
	}

	return {
		reference: provenance.reference,
		sources: {
			apiclient: {
				version: provenance.sources.apiclient.version,
				integrity: provenance.sources.apiclient.integrity
			},
			sdk: provenance.sources.sdk
		},
		endpoints: [...byEndpoint.entries()]
			.map(([endpoint, members]) => ({ endpoint, members: [...members].sort() }))
			.sort((a, b) => a.endpoint.localeCompare(b.endpoint))
	};
}

/** Sérialisation stable (aucun horodatage) : diffable et comparable octet pour octet. */
export function renderInventory(inventory) {
	return `${JSON.stringify(inventory, null, 2)}\n`;
}

function usage() {
	console.log(`Usage: node scripts/api-reference.mjs [options]

  --fetch            télécharge le paquet jellyfin-apiclient épinglé avant extraction
  --check            vérifie la provenance et le contenu de ${OUTPUT}
  --reference <dir>  clone de la référence (défaut : .cache/jellyfin-web)
  --out <file>       fichier de sortie (défaut : ${OUTPUT})`);
}

function parseArgs(argv) {
	const args = {};
	for (let index = 0; index < argv.length; index += 1) {
		const arg = argv[index];
		if (arg === '--check') args.check = true;
		else if (arg === '--fetch') args.fetch = true;
		else if (arg === '--help' || arg === '-h') args.help = true;
		else if (arg === '--reference' || arg === '--out') {
			const value = argv[index + 1];
			if (!value) throw new Error(`${arg} attend un chemin`);
			args[arg.slice(2)] = value;
			index += 1;
		} else throw new Error(`option inconnue : ${arg}`);
	}
	return args;
}

export function checkInventory({ root = REPO_ROOT, output = join(root, OUTPUT), referenceDir = join(root, '.cache/jellyfin-web') }) {
	const actual = readText(output);
	if (actual === null) {
		return { ok: false, problem: `${OUTPUT} absent`, fix: 'node scripts/api-reference.mjs --fetch' };
	}
	const committed = JSON.parse(actual);

	// Provenance vérifiable hors réseau : le clone de référence porte le commit,
	// la version et l'intégrité du paquet. Un pin qui bouge sans régénération est
	// une incohérence, même quand les sources ne sont pas en cache.
	let provenance;
	try {
		provenance = readProvenance(referenceDir, root);
	} catch (error) {
		return {
			ok: false,
			problem: `provenance illisible (${relative(root, referenceDir)} : ${
				error instanceof Error ? error.message : String(error)
			})`,
			fix: 'node scripts/parity-inventory.mjs'
		};
	}
	const expectedReference = provenance.reference;
	const expectedSources = {
		apiclient: {
			version: provenance.sources.apiclient.version,
			integrity: provenance.sources.apiclient.integrity
		},
		sdk: provenance.sources.sdk
	};
	if (
		JSON.stringify(committed.reference) !== JSON.stringify(expectedReference) ||
		JSON.stringify(committed.sources) !== JSON.stringify(expectedSources)
	) {
		return {
			ok: false,
			problem: `${OUTPUT} ne correspond plus au pin (commit, version ou intégrité du paquet)`,
			fix: 'node scripts/api-reference.mjs --fetch'
		};
	}

	const cache = join(root, API_CACHE, committed.sources?.apiclient?.version ?? '', 'src/apiClient.js');
	if (!existsSync(cache)) {
		return {
			ok: true,
			skipped: true,
			reason:
				`sources de jellyfin-apiclient@${committed.sources?.apiclient?.version ?? '?'} absentes : ` +
				'régénération non vérifiée (lancer `node scripts/api-reference.mjs --fetch` pour la vérifier)'
		};
	}
	const expected = renderInventory(buildReferenceInventory({ root, referenceDir }));
	if (expected !== actual) {
		return {
			ok: false,
			problem: `${OUTPUT} périmé`,
			fix: 'node scripts/api-reference.mjs'
		};
	}
	return { ok: true };
}

async function main() {
	const args = parseArgs(process.argv.slice(2));
	if (args.help) {
		usage();
		return;
	}
	const root = REPO_ROOT;
	const referenceDir = resolve(args.reference ?? join(root, '.cache/jellyfin-web'));
	const output = resolve(args.out ?? join(root, OUTPUT));

	if (args.fetch) {
		const provenance = readProvenance(referenceDir, root);
		const dir = await fetchApiclient(provenance, join(root, API_CACHE));
		console.log(`api-reference: sources extraites dans ${relative(root, dir)}`);
	}

	if (args.check) {
		const result = checkInventory({ root, output });
		if (!result.ok) {
			console.error(`api-reference: ${result.problem}`);
			if (result.fix) console.error(`  Commande : ${result.fix}`);
			process.exitCode = 1;
			return;
		}
		console.log(
			result.skipped ? `api-reference: OK (${result.reason})` : `api-reference: OK (${OUTPUT} à jour)`
		);
		return;
	}

	const inventory = buildReferenceInventory({ root, referenceDir });
	writeFileSync(output, renderInventory(inventory), 'utf8');
	console.log(
		`api-reference: écrit ${relative(root, output)} — ${inventory.endpoints.length} endpoints, ` +
			`${inventory.sources.apiclient.version} / SDK ${inventory.sources.sdk.version}`
	);
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
	try {
		await main();
	} catch (error) {
		console.error(`api-reference: ${error instanceof Error ? error.message : String(error)}`);
		process.exitCode = 1;
	}
}

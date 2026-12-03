#!/usr/bin/env node
// Génère src/lib/router/routes.ts depuis routes.manifest.json.
//
// Usage :
//   node scripts/generate-routes.mjs           # écrit le fichier
//   node scripts/generate-routes.mjs --check   # échoue si le fichier a dérivé
//
// Vérifie aussi la couverture des écrans (issue #124) : chaque route d'écran doit être
// enregistrée dans `SCREEN_REGISTRY` (src/lib/router/screens.ts) ou déclarée dans
// `SCREEN_PLACEHOLDERS`. `--check` échoue avec la liste des routes orphelines.
//
// Aucune dépendance : Node 22+ (fs, path, url).
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const manifestPath = join(here, '..', 'src', 'lib', 'router', 'routes.manifest.json');
const outputPath = join(here, '..', 'src', 'lib', 'router', 'routes.ts');
const screensPath = join(here, '..', 'src', 'lib', 'router', 'screens.ts');

const EXPECTED_SCREEN_COUNT = 65;
const EXPECTED_AUXILIARY_COUNT = 3;
const EXPECTED_GROUP_COUNTS = {
	public: 5,
	modern: 16,
	legacy: 8,
	video: 1,
	wizard: 6,
	dashboard: 27,
	'dashboard-legacy': 2,
	auxiliary: 3
};

const GROUPS = Object.keys(EXPECTED_GROUP_COUNTS);
const ACCESS_LEVELS = ['public', 'user', 'admin', 'wizard'];
const KINDS = ['async', 'legacy', 'video', 'index', 'server'];
const QUERY_TYPES = ['string', 'number', 'boolean', 'string[]'];

function fail(message) {
	throw new Error(`routes.manifest.json invalide : ${message}`);
}

function assertRoute(route, section, index) {
	const label = `${section}[${index}]`;
	if (!route || typeof route !== 'object') fail(`${label} n’est pas un objet`);
	for (const field of ['id', 'path', 'group', 'access', 'kind', 'title']) {
		if (typeof route[field] !== 'string' || route[field].length === 0) {
			fail(`${label}.${field} doit être une chaîne non vide`);
		}
	}
	if (!GROUPS.includes(route.group)) fail(`${label}.group « ${route.group} » inconnu`);
	if (!ACCESS_LEVELS.includes(route.access)) fail(`${label}.access « ${route.access} » inconnu`);
	if (!KINDS.includes(route.kind)) fail(`${label}.kind « ${route.kind} » inconnu`);
	if (route.path.startsWith('/') || route.path.endsWith('/') || route.path.includes('//')) {
		fail(`${label}.path doit être un chemin relatif sans slash superflu`);
	}
	if (route.path.toLowerCase().endsWith('.html')) fail(`${label}.path ne doit pas finir par .html`);

	const segments = route.path.split('/');
	for (const segment of segments) {
		if (segment.length === 0) fail(`${label}.path contient un segment vide`);
		if (segment.startsWith(':') && !/^:[A-Za-z][A-Za-z0-9]*$/.test(segment)) {
			fail(`${label}.path a un paramètre invalide « ${segment} »`);
		}
	}
	const params = segments
		.filter((segment) => segment.startsWith(':'))
		.map((segment) => segment.slice(1));
	if (new Set(params).size !== params.length) fail(`${label}.path répète un nom de paramètre`);

	if (route.query !== undefined) {
		if (typeof route.query !== 'object' || Array.isArray(route.query)) {
			fail(`${label}.query doit être un objet`);
		}
		for (const [key, type] of Object.entries(route.query)) {
			if (!QUERY_TYPES.includes(type)) fail(`${label}.query.${key} a un type inconnu « ${type} »`);
		}
	}
}

// Couverture des écrans (issue #124) : chaque route du manifeste doit être soit dans
// `SCREEN_REGISTRY` (écran livré), soit dans `SCREEN_PLACEHOLDERS` (rendu placeholder).
//
// `screens.ts` est lu sans l'exécuter (Node ne charge pas le TypeScript) : on extrait
// les clés du registre et les chaînes du tableau, dans un format volontairement stable
// (une entrée par ligne, indentation d'une tabulation). Les clés contenant un tiret
// (`wizard-start`) sont nécessairement entre guillemets.
const REGISTRY_START = 'export const SCREEN_REGISTRY';
const PLACEHOLDERS_START = 'export const SCREEN_PLACEHOLDERS';

function failScreens(message) {
	throw new Error(`screens.ts invalide : ${message}`);
}

function screenSection(source, startToken, openChar, endToken) {
	const start = source.indexOf(startToken);
	if (start === -1) failScreens(`section « ${startToken} » introuvable`);
	const open = source.indexOf(openChar, start);
	if (open === -1) failScreens(`ouverture de « ${startToken} » introuvable`);
	const end = source.indexOf(endToken, open);
	if (end === -1) failScreens(`fermeture de « ${startToken} » introuvable`);
	return source.slice(open + 1, end);
}

function loadScreenCoverage() {
	let source;
	try {
		source = readFileSync(screensPath, 'utf8');
	} catch {
		failScreens(`fichier introuvable (${screensPath})`);
	}

	const registryBlock = screenSection(source, REGISTRY_START, '{', '} as const satisfies');
	const placeholdersBlock = screenSection(source, PLACEHOLDERS_START, '[', '] as const satisfies');

	const registry = [...registryBlock.matchAll(/^\t(?:'([a-z][a-z0-9-]*)'|([a-z][a-z0-9-]*)):/gm)].map(
		(match) => match[1] ?? match[2]
	);
	const placeholders = [...placeholdersBlock.matchAll(/^\t'([a-z][a-z0-9-]*)'/gm)].map(
		(match) => match[1]
	);

	for (const [label, ids] of [
		['SCREEN_REGISTRY', registry],
		['SCREEN_PLACEHOLDERS', placeholders]
	]) {
		const duplicate = ids.find((id, index) => ids.indexOf(id) !== index);
		if (duplicate) failScreens(`${label} répète « ${duplicate} »`);
	}

	return { registry, placeholders };
}

function checkScreenCoverage(manifest) {
	const { registry, placeholders } = loadScreenCoverage();
	const screenIds = new Set(manifest.screens.map((route) => route.id));
	const auxiliaryIds = new Set(manifest.auxiliary.map((route) => route.id));

	const unknown = [...registry, ...placeholders].filter(
		(id) => !screenIds.has(id) && !auxiliaryIds.has(id)
	);
	if (unknown.length > 0) {
		failScreens(`identifiants absents du manifeste : ${unknown.join(', ')}`);
	}

	const both = registry.filter((id) => placeholders.includes(id));
	if (both.length > 0) {
		failScreens(`identifiants à la fois écran et placeholder : ${both.join(', ')}`);
	}

	const orphans = manifest.screens
		.map((route) => route.id)
		.filter((id) => !registry.includes(id) && !placeholders.includes(id));
	if (orphans.length > 0) {
		console.error('Routes d’écran sans entrée de registre ni placeholder :');
		for (const id of orphans) console.error(`  - ${id}`);
		console.error(
			'Ajoute l’écran dans SCREEN_REGISTRY (src/lib/router/screens.ts) ou déclare-le dans SCREEN_PLACEHOLDERS.'
		);
		process.exit(1);
	}

	console.log(
		`couverture des écrans : ${registry.length} livrés, ${placeholders.length} placeholders, ${manifest.screens.length} routes.`
	);
}

function loadManifest() {
	const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
	if (!Array.isArray(manifest.screens)) fail('screens doit être un tableau');
	if (!Array.isArray(manifest.auxiliary)) fail('auxiliary doit être un tableau');

	if (manifest.screens.length !== EXPECTED_SCREEN_COUNT) {
		fail(
			`screens doit contenir ${EXPECTED_SCREEN_COUNT} entrées, trouvé ${manifest.screens.length}`
		);
	}
	if (manifest.auxiliary.length !== EXPECTED_AUXILIARY_COUNT) {
		fail(
			`auxiliary doit contenir ${EXPECTED_AUXILIARY_COUNT} entrées, trouvé ${manifest.auxiliary.length}`
		);
	}

	const all = [
		...manifest.screens.map((route, index) => ({ route, section: 'screens', index })),
		...manifest.auxiliary.map((route, index) => ({ route, section: 'auxiliary', index }))
	];
	const ids = new Set();
	const paths = new Set();
	for (const { route, section, index } of all) {
		assertRoute(route, section, index);
		if (ids.has(route.id)) fail(`id dupliqué « ${route.id} »`);
		if (paths.has(route.path)) fail(`path dupliqué « ${route.path} »`);
		ids.add(route.id);
		paths.add(route.path);
	}

	for (const [group, expected] of Object.entries(EXPECTED_GROUP_COUNTS)) {
		const actual = all.filter(({ route }) => route.group === group).length;
		if (actual !== expected) fail(`groupe « ${group} » : ${actual} entrées, ${expected} attendues`);
	}

	return manifest;
}

function quote(value) {
	return JSON.stringify(value);
}

function renderRoute(route, indent) {
	const pad = '\t'.repeat(indent);
	const params = route.path
		.split('/')
		.filter((segment) => segment.startsWith(':'))
		.map((segment) => segment.slice(1));
	const query = route.query ?? {};
	const queryEntries = Object.entries(query);
	const properties = [
		`id: ${quote(route.id)}`,
		`path: ${quote(route.path)}`,
		`group: ${quote(route.group)}`,
		`access: ${quote(route.access)}`,
		`kind: ${quote(route.kind)}`,
		...(route.standalone === true ? ['standalone: true'] : []),
		`title: ${quote(route.title)}`,
		`params: [${params.map((param) => quote(param)).join(', ')}]`,
		`query: {}`
	];
	if (queryEntries.length > 0) {
		properties[properties.length - 1] = [
			'query: {',
			queryEntries.map(([key, type]) => `${pad}\t\t${quote(key)}: ${quote(type)}`).join(',\n'),
			`${pad}\t}`
		].join('\n');
	}
	const lines = [`${pad}{`];
	properties.forEach((property, index) => {
		const comma = index === properties.length - 1 ? '' : ',';
		lines.push(`${pad}\t${property}${comma}`);
	});
	lines.push(`${pad}}`);
	return lines.join('\n');
}

function renderRoutes(name, routes, indent = 0) {
	const body = routes.map((route) => renderRoute(route, indent + 1)).join(',\n');
	return `export const ${name} = [\n${body}\n] as const satisfies readonly RouteDefinition[];`;
}

function render(manifest) {
	return `// AUTO-GENERATED — ne pas éditer à la main.
// Source : src/lib/router/routes.manifest.json (${manifest.reference}).
// Régénérer : node scripts/generate-routes.mjs
//
// ${manifest.screens.length} routes d'écran + ${manifest.auxiliary.length} routes auxiliaires.
// Les routes auxiliaires couvrent l'index du dashboard, l'éditeur de métadonnées et la page de
// configuration des plugins : trois URLs de la référence qui ne sont pas des écrans à réimplémenter.

export type RouteGroup =
	| 'public'
	| 'modern'
	| 'legacy'
	| 'video'
	| 'wizard'
	| 'dashboard'
	| 'dashboard-legacy'
	| 'auxiliary';

export type AccessLevel = 'public' | 'user' | 'admin' | 'wizard';

export type RouteKind = 'async' | 'legacy' | 'video' | 'index' | 'server';

export type QueryType = 'string' | 'number' | 'boolean' | 'string[]';

export type QuerySchema = Readonly<Record<string, QueryType>>;

export interface RouteDefinition {
	readonly id: string;
	readonly path: string;
	readonly group: RouteGroup;
	readonly access: AccessLevel;
	readonly kind: RouteKind;
	/**
	 * Écran autonome de la référence (standalonePage) : pas de bandeau ni de
	 * tiroir. Donnée pure de routage, sans import de composant.
	 */
	readonly standalone?: boolean;
	readonly title: string;
	readonly params: readonly string[];
	readonly query: QuerySchema;
}

${renderRoutes('SCREEN_ROUTES', manifest.screens)}

export type ScreenRoute = (typeof SCREEN_ROUTES)[number];
export type ScreenRouteId = ScreenRoute['id'];

${renderRoutes('AUXILIARY_ROUTES', manifest.auxiliary)}

export type AuxiliaryRoute = (typeof AUXILIARY_ROUTES)[number];
export type AuxiliaryRouteId = AuxiliaryRoute['id'];

export type RouteId = ScreenRouteId | AuxiliaryRouteId;

export const ROUTES: readonly RouteDefinition[] = [...SCREEN_ROUTES, ...AUXILIARY_ROUTES];

export const SCREEN_ROUTE_COUNT = SCREEN_ROUTES.length;
export const AUXILIARY_ROUTE_COUNT = AUXILIARY_ROUTES.length;
export const ROUTE_COUNT = ROUTES.length;
`;
}

const manifest = loadManifest();
checkScreenCoverage(manifest);
const rendered = render(manifest);

if (process.argv.includes('--check')) {
	let current = '';
	try {
		current = readFileSync(outputPath, 'utf8');
	} catch {
		// Fichier absent : c'est une dérive.
	}
	if (current !== rendered) {
		console.error(
			'routes.ts a dérivé du manifeste. Lance `node scripts/generate-routes.mjs` et commit le résultat.'
		);
		process.exit(1);
	}
	console.log('routes.ts est à jour.');
} else {
	writeFileSync(outputPath, rendered);
	console.log(
		`routes.ts écrit (${manifest.screens.length} écrans, ${manifest.auxiliary.length} auxiliaires).`
	);
}

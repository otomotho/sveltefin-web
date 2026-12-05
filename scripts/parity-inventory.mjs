#!/usr/bin/env node
// Inventaire de parité : mesure la référence épinglée dans `version.json`.
//
// Produit parity/{routes,api,plugins,i18n,themes}.json et PARITY.md.
// La sortie ne contient que des chemins relatifs à la référence et aucun horodatage :
// elle est donc stable et diffable. `parity/issues.json` n'est jamais réécrit.
//
// Usage :
//   node scripts/parity-inventory.mjs
//   node scripts/parity-inventory.mjs --check
//   node scripts/parity-inventory.mjs --root <clone> --out <dir> --doc <fichier>
//   node --test scripts/parity-inventory.test.mjs   (tests hors ligne, sans dépendance)
//
// --check échoue si un compte a changé sans que les manifestes (parity/*.json) ni
// PARITY.md soient régénérés. Il ne fait aucun accès réseau quand --root est fourni.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { readVersion } from './version.mjs';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(SCRIPT_DIR, '..');

/**
 * Référence épinglée, dérivée de `version.json` (issue #198).
 *
 * `version.json.reference` est la **seule** source de vérité : la constante
 * historique dupliquait le commit et la date, si bien qu'un bump qui n'en mettait
 * qu'une à jour produisait un inventaire mesuré sur un commit et un rapport qui
 * en annonçait un autre. Ici, les deux ne peuvent plus diverger.
 *
 * @param {import('./version.mjs').VersionInfo} [info]
 * @returns {{ repository: string, url: string, commit: string, shortCommit: string, date: string }}
 */
export function referenceFromVersion(info = readVersion()) {
	const reference = info.reference;
	return {
		repository: reference.project,
		url: `https://github.com/${reference.project}.git`,
		commit: reference.commit,
		shortCommit: reference.commit.slice(0, 7),
		date: reference.date
	};
}

export const REFERENCE = referenceFromVersion();

// Comptes attendus pour la référence épinglée, assertés par les tests et le
// manifeste comparé par --check (pas de fourchette dans le rapport).
export const EXPECTED_COUNTS = {
	routes: 68,
	api: 107,
	plugins: 15,
	locales: 109,
	themes: 10
};

// Tous les plugins déclarés dans config.json sont livrés et chargés par la
// référence (15 à 4be956d), y compris `experimentalWarnings`.

const ROUTE_ARRAY = /export const \w+_ROUTES[^=]*=\s*/;
const WIZARD_ARRAY = /const ROUTES:\s*LegacyRoute\[\]\s*=\s*/;

const ROUTE_FILES = [
	{
		app: 'modern',
		category: 'public',
		kind: 'async',
		file: 'src/apps/modern/routes/asyncRoutes/public.ts',
		prefix: ''
	},
	{
		app: 'modern',
		category: 'user',
		kind: 'async',
		file: 'src/apps/modern/routes/asyncRoutes/user.ts',
		prefix: ''
	},
	{
		app: 'modern',
		category: 'public',
		kind: 'legacy',
		file: 'src/apps/modern/routes/legacyRoutes/public.ts',
		prefix: ''
	},
	{
		app: 'modern',
		category: 'user',
		kind: 'legacy',
		file: 'src/apps/modern/routes/legacyRoutes/user.ts',
		prefix: ''
	},
	{
		app: 'legacy',
		category: 'public',
		kind: 'async',
		file: 'src/apps/legacy/routes/asyncRoutes/public.ts',
		prefix: ''
	},
	{
		app: 'legacy',
		category: 'user',
		kind: 'async',
		file: 'src/apps/legacy/routes/asyncRoutes/user.ts',
		prefix: ''
	},
	{
		app: 'legacy',
		category: 'public',
		kind: 'legacy',
		file: 'src/apps/legacy/routes/legacyRoutes/public.ts',
		prefix: ''
	},
	{
		app: 'legacy',
		category: 'user',
		kind: 'legacy',
		file: 'src/apps/legacy/routes/legacyRoutes/user.ts',
		prefix: ''
	},
	{
		app: 'dashboard',
		category: 'admin',
		kind: 'async',
		file: 'src/apps/dashboard/routes/_asyncRoutes.ts',
		prefix: '/dashboard'
	},
	{
		app: 'dashboard',
		category: 'admin',
		kind: 'legacy',
		file: 'src/apps/dashboard/routes/_legacyRoutes.ts',
		prefix: '/dashboard'
	},
	{
		app: 'wizard',
		category: 'wizard',
		kind: 'legacy',
		file: 'src/apps/wizard/routes/routes.tsx',
		prefix: '/wizard',
		marker: WIZARD_ARRAY
	}
];

// Routes hors tableaux : lecteur vidéo moderne, éditeur de métadonnées et
// configuration de plugin (dashboard). Les redirections (`plugins/catalog`,
// `*`, `!/*`) ne sont pas des écrans et ne sont pas inventoriées.
const SPECIAL_ROUTES = [
	{
		path: '/video',
		app: 'modern',
		category: 'user',
		kind: 'special',
		file: 'src/apps/modern/routes/routes.tsx',
		needle: /path:\s*'video'/
	},
	{
		path: '/metadata',
		app: 'dashboard',
		category: 'admin',
		kind: 'special',
		file: 'src/apps/dashboard/routes/routes.tsx',
		needle: /MetadataManager:\s*'metadata'/
	},
	{
		path: '/configurationpage',
		app: 'dashboard',
		category: 'admin',
		kind: 'special',
		file: 'src/apps/dashboard/routes/routes.tsx',
		needle: /PluginConfig:\s*'configurationpage'/
	}
];

const CATEGORY_PRIORITY = ['wizard', 'admin', 'public', 'user'];

/* ------------------------------------------------------------------ fichiers */

/**
 * Liste récursivement les fichiers d'un dossier, en chemins POSIX relatifs.
 *
 * @param {string} root
 * @param {string} [dir]
 * @returns {string[]}
 */
export function listFiles(root, dir = '') {
	const absolute = join(root, dir);
	if (!existsSync(absolute)) return [];
	const files = [];
	for (const entry of readdirSync(absolute, { withFileTypes: true }).sort((a, b) =>
		a.name.localeCompare(b.name)
	)) {
		const nested = dir ? `${dir}/${entry.name}` : entry.name;
		if (entry.isDirectory()) {
			files.push(...listFiles(root, nested));
		} else if (entry.isFile()) {
			files.push(nested);
		}
	}
	return files;
}

/**
 * @param {string} file
 * @returns {string}
 */
function read(file) {
	return readFileSync(file, 'utf8');
}

/**
 * Numéro de ligne (1-based) de la première correspondance.
 *
 * @param {string} text
 * @param {RegExp} pattern
 * @returns {number}
 */
function lineOf(text, pattern) {
	const match = pattern.exec(text);
	if (!match) return 1;
	return text.slice(0, match.index).split('\n').length;
}

/* ------------------------------------------------------------------- routes */

/**
 * Délimite le littéral de tableau qui suit un marqueur (`export const X_ROUTES = [`).
 *
 * @param {string} text
 * @param {RegExp} marker
 * @returns {{ start: number, end: number } | null}
 */
function arrayBounds(text, marker) {
	const match = marker.exec(text);
	if (!match) return null;
	const start = text.indexOf('[', match.index + match[0].length);
	if (start === -1) return null;

	let depth = 0;
	let quote = null;
	let escaped = false;
	for (let i = start; i < text.length; i += 1) {
		const char = text[i];
		if (quote !== null) {
			if (escaped) escaped = false;
			else if (char === '\\') escaped = true;
			else if (char === quote) quote = null;
			continue;
		}
		if (char === "'" || char === '"' || char === '`') {
			quote = char;
		} else if (char === '[') {
			depth += 1;
		} else if (char === ']') {
			depth -= 1;
			if (depth === 0) return { start, end: i };
		}
	}
	return null;
}

/**
 * Découpe les objets de premier niveau d'un tableau de routes.
 *
 * @param {string} text
 * @param {{ start: number, end: number }} bounds
 * @returns {{ start: number, body: string }[]}
 */
function topLevelObjects(text, bounds) {
	const objects = [];
	let depth = 0;
	let start = -1;
	let quote = null;
	let escaped = false;

	for (let i = bounds.start; i <= bounds.end; i += 1) {
		const char = text[i];
		if (quote !== null) {
			if (escaped) escaped = false;
			else if (char === '\\') escaped = true;
			else if (char === quote) quote = null;
			continue;
		}
		if (char === "'" || char === '"' || char === '`') {
			quote = char;
		} else if (char === '{') {
			if (depth === 0) start = i;
			depth += 1;
		} else if (char === '}') {
			depth -= 1;
			if (depth === 0 && start !== -1) {
				objects.push({ start, body: text.slice(start, i + 1) });
				start = -1;
			}
		}
	}
	return objects;
}

/**
 * Extrait les routes d'un fichier de table (`asyncRoutes`, `legacyRoutes`, wizard).
 *
 * @param {string} text
 * @param {string} file
 * @param {RegExp} marker
 * @returns {{ path: string, page?: string, controller?: string, line: number }[]}
 */
export function parseRouteTable(text, file, marker = ROUTE_ARRAY) {
	const bounds = arrayBounds(text, marker);
	if (!bounds) throw new Error(`${file}: tableau de routes introuvable`);

	const routes = [];
	for (const object of topLevelObjects(text, bounds)) {
		const path = object.body.match(/path:\s*['"]([^'"]*)['"]/);
		if (!path) continue;
		const page = object.body.match(/page:\s*['"]([^'"]*)['"]/);
		const controller = object.body.match(/controller:\s*['"]([^'"]*)['"]/);
		const pathIndex = object.start + path.index + path[0].indexOf(path[1]);
		routes.push({
			path: path[1],
			...(page ? { page: page[1] } : {}),
			...(controller ? { controller: controller[1] } : {}),
			line: text.slice(0, pathIndex).split('\n').length
		});
	}
	return routes;
}

/**
 * @param {string} prefix
 * @param {string} path
 * @returns {string}
 */
function withPrefix(prefix, path) {
	const clean = path.replace(/^\/+/, '');
	if (!prefix) return `/${clean}`;
	if (!clean) return prefix;
	return `${prefix}/${clean}`;
}

/**
 * Inventaire des routes distinctes, modern et legacy fusionnés par chemin.
 *
 * @param {string} root
 * @returns {{ path: string, category: string, variants: object[] }[]}
 */
export function collectRoutes(root) {
	/** @type {Map<string, { path: string, variants: Map<string, object> }>} */
	const byPath = new Map();

	const add = (path, variant) => {
		if (!byPath.has(path)) byPath.set(path, { path, variants: new Map() });
		const key = JSON.stringify(variant);
		byPath.get(path).variants.set(key, variant);
	};

	for (const source of ROUTE_FILES) {
		const file = join(root, source.file);
		if (!existsSync(file)) continue;
		const text = read(file);
		for (const route of parseRouteTable(text, source.file, source.marker ?? ROUTE_ARRAY)) {
			add(withPrefix(source.prefix, route.path), {
				app: source.app,
				kind: source.kind,
				category: source.category,
				source: `${source.file}:${route.line}`,
				...(route.page ? { page: route.page } : {}),
				...(route.controller ? { controller: route.controller } : {})
			});
		}
	}

	for (const special of SPECIAL_ROUTES) {
		const file = join(root, special.file);
		if (!existsSync(file)) continue;
		const text = read(file);
		add(special.path, {
			app: special.app,
			kind: special.kind,
			category: special.category,
			source: `${special.file}:${lineOf(text, special.needle)}`
		});
	}

	return [...byPath.values()]
		.map((entry) => {
			const variants = [...entry.variants.values()].sort(compareVariants);
			const category =
				CATEGORY_PRIORITY.find((candidate) =>
					variants.some((variant) => variant.category === candidate)
				) ?? 'user';
			return { path: entry.path, category, variants };
		})
		.sort((a, b) => a.path.localeCompare(b.path));
}

/**
 * @param {object} a
 * @param {object} b
 * @returns {number}
 */
function compareVariants(a, b) {
	return `${a.app}/${a.kind}/${a.source}`.localeCompare(`${b.app}/${b.kind}/${b.source}`);
}

/* ---------------------------------------------------------------------- API */

const API_SOURCE_EXTENSIONS = ['.js', '.ts', '.tsx'];
const API_MEMBER = /(?<![\w$.])apiClient\.([A-Za-z0-9_]+)([ \t]*\()?/g;

/**
 * Membres `apiClient.*` distincts avec leurs fichiers appelants.
 * Le décompte de la référence (107) inclut les accesseurs (`serverId`, `_sdk`, …)
 * en plus des méthodes : c'est la mesure documentée dans PLAN.md §0. `kind`
 * distingue les méthodes réellement appelées des propriétés lues ou affectées.
 *
 * @param {string} root
 * @returns {{ name: string, kind: 'method' | 'property', files: string[] }[]}
 */
export function collectApiMembers(root) {
	/** @type {Map<string, { files: Set<string>, called: boolean }>} */
	const members = new Map();
	for (const file of listFiles(root, 'src')) {
		if (!API_SOURCE_EXTENSIONS.some((extension) => file.endsWith(extension))) continue;
		const text = read(join(root, file));
		for (const match of text.matchAll(API_MEMBER)) {
			if (!members.has(match[1])) members.set(match[1], { files: new Set(), called: false });
			const member = members.get(match[1]);
			member.files.add(file);
			if (match[2]) member.called = true;
		}
	}
	return [...members.entries()]
		.map(([name, member]) => ({
			name,
			kind: member.called ? 'method' : 'property',
			files: [...member.files].sort()
		}))
		.sort((a, b) => a.name.localeCompare(b.name));
}

/* ------------------------------------------------------------------ plugins */

/**
 * @param {string} text
 * @returns {string}
 */
function pluginType(text) {
	const explicit = text.match(/PluginType\.(\w+)/);
	if (explicit) return explicit[1].toLowerCase();
	const base = text.match(/extends\s+(\w+)Plugin\b/);
	if (base) return base[1].toLowerCase();
	return 'unknown';
}

/**
 * Identifiant du plugin : littéral direct, ou constante importée (`id = ID`)
 * résolue dans le `constants.ts` voisin.
 *
 * @param {string} text
 * @param {string} folder
 * @param {string} root
 * @returns {string}
 */
function pluginId(text, folder, root) {
	const direct =
		text.match(/(?:this|self)\.id\s*=\s*['"]([^'"]+)['"]/) ??
		text.match(/^\s*id\s*=\s*['"]([^'"]+)['"]/m);
	if (direct) return direct[1];

	const reference =
		text.match(/(?:this|self)\.id\s*=\s*([A-Za-z_$][\w$]*)/) ??
		text.match(/^\s*id\s*=\s*([A-Za-z_$][\w$]*)/m);
	if (reference) {
		for (const name of ['constants.ts', 'constants.js', 'constants.tsx', 'index.ts']) {
			const candidate = join(root, 'src/plugins', folder, name);
			if (!existsSync(candidate)) continue;
			const match = read(candidate).match(
				new RegExp(`export const ${reference[1]}\\s*=\\s*['"]([^'"]+)['"]`)
			);
			if (match) return match[1];
		}
	}
	return folder;
}

/**
 * @param {string} text
 * @param {string} fallback
 * @returns {string}
 */
function pluginName(text, fallback) {
	const match =
		text.match(/(?:this|self)\.name\s*=\s*['"]([^'"]+)['"]/) ??
		text.match(/^\s*name\s*=\s*['"]([^'"]+)['"]/m);
	return match ? match[1] : fallback;
}

/**
 * Plugins client déclarés dans `config.json`, résolus vers leur module.
 *
 * @param {string} root
 * @returns {{ id: string, folder: string, name: string, type: string, spec: string, source: string }[]}
 */
export function collectPlugins(root) {
	const config = JSON.parse(read(join(root, 'src/config.json')));
	const plugins = [];

	for (const spec of config.plugins ?? []) {
		const folder = spec.split('/')[0];
		const candidate = ['plugin.js', 'plugin.ts', 'plugin.tsx']
			.map((name) => `src/plugins/${folder}/${name}`)
			.find((file) => existsSync(join(root, file)));
		const text = candidate ? read(join(root, candidate)) : '';
		plugins.push({
			id: pluginId(text, folder, root),
			folder,
			name: pluginName(text, folder),
			type: pluginType(text),
			spec,
			source: candidate ?? `src/plugins/${folder}`
		});
	}

	return plugins.sort((a, b) => a.id.localeCompare(b.id) || a.spec.localeCompare(b.spec));
}

/* --------------------------------------------------------------- i18n/thèmes */

/**
 * @param {string} root
 * @returns {string[]}
 */
export function collectLocales(root) {
	const strings = join(root, 'src/strings');
	if (!existsSync(strings)) return [];
	return readdirSync(strings)
		.filter((file) => file.endsWith('.json'))
		.map((file) => file.slice(0, -'.json'.length))
		.sort((a, b) => a.localeCompare(b));
}

/**
 * @param {string} root
 * @returns {{ id: string, name: string, default: boolean }[]}
 */
export function collectThemes(root) {
	const config = JSON.parse(read(join(root, 'src/config.json')));
	return (config.themes ?? []).map((theme) => ({
		id: theme.id,
		name: theme.name,
		default: theme.default === true
	}));
}

/* ----------------------------------------------------------------- inventaire */

/**
 * @param {string} root racine du clone de référence
 * @returns {{ routes: object[], api: object[], plugins: object[], i18n: { locales: string[] }, themes: object[] }}
 */
export function buildInventory(root) {
	return {
		routes: collectRoutes(root),
		api: collectApiMembers(root),
		plugins: collectPlugins(root),
		i18n: { locales: collectLocales(root) },
		themes: collectThemes(root)
	};
}

/* ------------------------------------------------------------------ couverture */

/**
 * Détecte ce que le repo implémente déjà, pour la colonne « statut » de PARITY.md.
 * Les manifestes JSON restent purement descriptifs de la référence.
 *
 * @param {string} repoRoot
 * @returns {{ routes: Set<string>, api: Set<string>, plugins: Set<string>, locales: Set<string>, themes: Set<string> }}
 */
export function collectCoverage(repoRoot) {
	const routes = new Set();
	const srcRoutes = join(repoRoot, 'src/routes');
	if (existsSync(srcRoutes)) {
		for (const file of listFiles(srcRoutes)) {
			if (!file.endsWith('+page.svelte')) continue;
			const segments = file
				.split('/')
				.slice(0, -1)
				.filter((segment) => !/^\(.*\)$/.test(segment))
				.map((segment) => segment.replace(/^\[(.+)\]$/, ':$1'));
			routes.add(`/${segments.join('/')}`.replace(/\/+$/, '') || '/');
		}
	}

	const plugins = new Set();
	const locales = new Set();
	const themes = new Set();

	const source = listFiles(join(repoRoot, 'src'))
		.filter((file) => API_SOURCE_EXTENSIONS.some((extension) => file.endsWith(extension)))
		.map((file) => read(join(repoRoot, 'src', file)))
		.join('\n');

	for (const directory of ['src/lib/plugins', 'src/plugins']) {
		const absolute = join(repoRoot, directory);
		if (!existsSync(absolute)) continue;
		for (const entry of readdirSync(absolute, { withFileTypes: true })) {
			if (entry.isDirectory()) plugins.add(entry.name);
		}
	}

	for (const directory of ['src/lib/i18n', 'src/lib/i18n/locales', 'static/i18n']) {
		const absolute = join(repoRoot, directory);
		if (!existsSync(absolute)) continue;
		for (const entry of readdirSync(absolute)) {
			if (entry.endsWith('.json')) locales.add(entry.slice(0, -'.json'.length));
		}
	}

	for (const directory of ['src/lib/themes', 'src/themes', 'static/themes']) {
		const absolute = join(repoRoot, directory);
		if (!existsSync(absolute)) continue;
		for (const entry of readdirSync(absolute)) {
			const id = entry.replace(/\.(css|scss|ts|json)$/, '').replace(/\/$/, '');
			themes.add(id);
		}
	}

	return {
		routes,
		api: {
			has: (/** @type {string} */ name) =>
				new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\(`).test(source)
		},
		plugins,
		locales,
		themes
	};
}

/* ---------------------------------------------------------------- issues liées */

const ROUTE_ISSUES = {
	'/addserver': 'm5-01',
	'/selectserver': 'm5-01',
	'/login': 'm5-02',
	'/forgotpassword': 'm5-02',
	'/forgotpasswordpin': 'm5-02',
	'/quickconnect': 'm5-03',
	'/home': 'm2-01',
	'/homevideos': 'm2-02',
	'/movies': 'm2-02',
	'/mixed': 'm2-02',
	'/tv': 'm2-03',
	'/livetv': 'm3-09',
	'/music': 'm2-04',
	'/musicvideos': 'm2-05',
	'/books': 'm2-06',
	'/boxsets': 'm2-07',
	'/playlists': 'm2-08',
	'/search': 'm2-09',
	'/details': 'm2-10',
	'/list': 'm2-12',
	'/queue': 'm4-05',
	'/lyrics': 'm4-06',
	'/userprofile': 'm4-03',
	'/video': 'm3-07'
};

const DASHBOARD_ISSUES = {
	'/dashboard': 'm6-01',
	'/dashboard/settings': 'm6-01',
	'/dashboard/activity': 'm6-02',
	'/dashboard/users': 'm6-03',
	'/dashboard/users/add': 'm6-03',
	'/dashboard/users/:userId/:tab': 'm6-03',
	'/dashboard/libraries': 'm6-04',
	'/dashboard/libraries/display': 'm6-04',
	'/dashboard/libraries/metadata': 'm6-04',
	'/dashboard/libraries/nfo': 'm6-04',
	'/metadata': 'm6-06',
	'/dashboard/plugins': 'm6-07',
	'/dashboard/plugins/:pluginId': 'm6-07',
	'/dashboard/plugins/repositories': 'm6-07',
	'/configurationpage': 'm6-07',
	'/dashboard/tasks': 'm6-08',
	'/dashboard/tasks/:id': 'm6-08',
	'/dashboard/logs': 'm6-09',
	'/dashboard/logs/:file': 'm6-09',
	'/dashboard/networking': 'm6-10',
	'/dashboard/devices': 'm6-11',
	'/dashboard/keys': 'm6-12',
	'/dashboard/backups': 'm6-13',
	'/dashboard/branding': 'm6-14',
	'/dashboard/playback/resume': 'm6-15',
	'/dashboard/playback/streaming': 'm6-15',
	'/dashboard/playback/transcoding': 'm6-15',
	'/dashboard/playback/trickplay': 'm6-15',
	'/dashboard/livetv': 'm6-16',
	'/dashboard/livetv/guide': 'm6-16',
	'/dashboard/livetv/recordings': 'm6-16',
	'/dashboard/livetv/tuner': 'm6-16'
};

const PLUGIN_ISSUES = {
	playAccessValidation: 'm3-12',
	stillWatching: 'm3-12',
	backdropScreensaver: 'm3-12',
	logoScreensaver: 'm3-12',
	htmlVideoPlayer: 'm3-07',
	youtubePlayer: 'm3-07',
	htmlAudioPlayer: 'm3-08',
	sessionPlayer: 'm3-10',
	chromecastPlayer: 'm3-10',
	syncPlay: 'm3-11',
	bookPlayer: 'm2-06',
	comicsPlayer: 'm2-06',
	pdfPlayer: 'm2-06'
};

/**
 * @param {{ path: string, category: string }} route
 * @returns {string}
 */
export function routeIssueKey(route) {
	if (route.category === 'wizard') return 'm5-04';
	if (route.path.startsWith('/dashboard') || route.path === '/metadata') {
		return DASHBOARD_ISSUES[route.path] ?? 'm6-01';
	}
	if (route.path.startsWith('/mypreferences')) return 'm4-04';
	return ROUTE_ISSUES[route.path] ?? 'm2-10';
}

/**
 * @param {string} name
 * @returns {string}
 */
export function apiIssueKey(name) {
	if (/syncplay/i.test(name)) return 'm3-11';
	if (/livetv|livestream/i.test(name)) return 'm3-09';
	if (/playback|playstate|sendplay|stopactive/i.test(name)) return 'm3-06';
	if (/favorite|markplayed|markunplayed|rating/i.test(name)) return 'm4-01';
	if (/auth|currentuser|accesstoken|logout|login|password/i.test(name)) return 'm1-03';
	if (/plugin|package|repositor/i.test(name)) return 'm6-07';
	if (/userconfiguration|userpolicy/i.test(name)) return 'm4-04';
	if (/userimage|userprofile/i.test(name)) return 'm4-03';
	if (/createuser|deleteuser|updateuser|getusers/i.test(name)) return 'm6-03';
	return 'm1-01';
}

/**
 * @param {string} id
 * @returns {string}
 */
export function pluginIssueKey(id) {
	return PLUGIN_ISSUES[id] ?? 'm7-03';
}

/* --------------------------------------------------------------- PARITY.md */

/**
 * @param {string[]} headers
 * @param {string[][]} rows
 * @returns {string[]}
 */
function table(headers, rows) {
	const lines = [`| ${headers.join(' | ')} |`, `| ${headers.map(() => '---').join(' | ')} |`];
	for (const row of rows) lines.push(`| ${row.join(' | ')} |`);
	return lines;
}

/**
 * @param {Record<string, number>} issues
 * @param {string} key
 * @returns {string}
 */
function issueCell(issues, key) {
	const number = issues[key];
	return number ? `#${number}` : key;
}

/**
 * Comptes de dérivation des routes (union modern/legacy par chemin).
 *
 * @param {{ path: string, category: string, variants: object[] }[]} routes
 * @returns {Record<string, number>}
 */
function routeBreakdown(routes) {
	const user = routes.filter((route) => route.category === 'user');
	const legacyUser = user.filter((route) =>
		route.variants.some((variant) => variant.app === 'modern' && variant.kind === 'legacy')
	);
	const video = user.filter((route) => route.path === '/video');
	const pagesUser = user.filter(
		(route) =>
			!legacyUser.includes(route) &&
			!video.includes(route) &&
			(route.path.startsWith('/mypreferences') ||
				route.variants.some((variant) => variant.app === 'legacy' && variant.kind === 'async'))
	);
	const admin = routes.filter((route) => route.category === 'admin');
	const dashboardAsync = admin.filter((route) =>
		route.variants.some((variant) => variant.app === 'dashboard' && variant.kind === 'async')
	);
	const dashboardLegacy = admin.filter((route) =>
		route.variants.some((variant) => variant.app === 'dashboard' && variant.kind === 'legacy')
	);
	const dashboardSpecial = admin.filter((route) =>
		route.variants.some((variant) => variant.app === 'dashboard' && variant.kind === 'special')
	);

	return {
		public: routes.filter((route) => route.category === 'public').length,
		user: user.length,
		legacyUser: legacyUser.length,
		video: video.length,
		pagesUser: pagesUser.length,
		modernUser: user.length - legacyUser.length - video.length - pagesUser.length,
		admin: admin.length,
		dashboardAsync: dashboardAsync.length,
		dashboardLegacy: dashboardLegacy.length,
		dashboardSpecial: dashboardSpecial.length,
		wizard: routes.filter((route) => route.category === 'wizard').length,
		total: routes.length
	};
}

/**
 * @param {string[]} variants
 * @returns {string}
 */
function variantSummary(variants) {
	return variants
		.map((variant) => `${variant.app}/${variant.kind}`)
		.filter((value, index, list) => list.indexOf(value) === index)
		.join(', ');
}

/**
 * @param {string[]} values
 * @returns {string}
 */
function pluralFiles(values) {
	return `${values.length} fichier${values.length > 1 ? 's' : ''}`;
}

/**
 * Rend PARITY.md à partir de l'inventaire et de la couverture du repo.
 *
 * @param {object} params
 * @param {{ routes: object[], api: object[], plugins: object[], i18n: { locales: string[] }, themes: object[] }} params.inventory
 * @param {Record<string, number>} params.issues
 * @param {ReturnType<typeof collectCoverage>} params.coverage
 * @param {typeof REFERENCE} [params.reference]
 * @returns {string}
 */
export function renderParity({
	inventory,
	issues,
	coverage,
	reference = REFERENCE,
	expected = EXPECTED_COUNTS
}) {
	const breakdown = routeBreakdown(inventory.routes);
	const lines = [
		'# Parité avec la référence',
		'',
		`- Référence : \`${reference.repository}@${reference.commit}\` (\`${reference.shortCommit}\`, ${reference.date})`,
		'- Généré par `npm run parity:report` ; ne pas éditer à la main.',
		'- Contrôle : `node scripts/parity-inventory.mjs --check` (échoue si un compte baisse).',
		'',
		'## Comptes mesurés',
		'',
		...table(
			['Catégorie', 'Compte', 'Attendu', 'Fichier'],
			[
				['Routes', String(breakdown.total), String(expected.routes), '`parity/routes.json`'],
				['Membres API', String(inventory.api.length), String(expected.api), '`parity/api.json`'],
				[
					'Plugins',
					String(inventory.plugins.length),
					String(expected.plugins),
					'`parity/plugins.json`'
				],
				[
					'Locales',
					String(inventory.i18n.locales.length),
					String(expected.locales),
					'`parity/i18n.json`'
				],
				['Thèmes', String(inventory.themes.length), String(expected.themes), '`parity/themes.json`']
			]
		),
		'',
		'### Dérivation des routes',
		'',
		`- Routes publiques : ${breakdown.public}`,
		`- Routes utilisateur : ${breakdown.user}`,
		`  - modern : ${breakdown.modernUser}`,
		`  - pages utilisateur : ${breakdown.pagesUser}`,
		`  - legacy : ${breakdown.legacyUser}`,
		`  - lecteur vidéo : ${breakdown.video}`,
		`- Dashboard : ${breakdown.admin}`,
		`  - async : ${breakdown.dashboardAsync}`,
		`  - legacy : ${breakdown.dashboardLegacy}`,
		`  - pages spéciales (éditeur de métadonnées, configuration de plugin) : ${breakdown.dashboardSpecial}`,
		`- Wizard : ${breakdown.wizard}`,
		`- **Total : ${breakdown.total}** (65 était une estimation ; l'inventaire fait foi)`,
		'',
		'---',
		'',
		'## Routes',
		''
	];

	const groups = [
		['public', 'Routes publiques'],
		['user', 'Routes utilisateur'],
		['admin', 'Dashboard'],
		['wizard', 'Wizard']
	];

	for (const [category, title] of groups) {
		const routes = inventory.routes.filter((route) => route.category === category);
		lines.push(`### ${title} (${routes.length})`, '');
		lines.push(
			...table(
				['Chemin', 'Déclaration', 'Source', 'Issue', 'Statut', 'Note'],
				routes.map((route) => {
					const first = route.variants[0];
					const extra = route.variants.length > 1 ? ` (+${route.variants.length - 1})` : '';
					return [
						`\`${route.path}\``,
						variantSummary(route.variants),
						`${first.source}${extra}`,
						issueCell(issues, routeIssueKey(route)),
						coverage.routes.has(route.path) ? 'couvert' : 'non couvert',
						first.page ?? first.controller ?? '—'
					];
				})
			),
			''
		);
	}

	lines.push('## Membres API', '');
	lines.push(
		...table(
			['Membre', 'Type', 'Appelants', 'Issue', 'Statut', 'Note'],
			inventory.api.map((member) => [
				`\`${member.name}\``,
				member.kind,
				`${pluralFiles(member.files)}`,
				issueCell(issues, apiIssueKey(member.name)),
				coverage.api.has(member.name) ? 'couvert' : 'non couvert',
				`\`${member.files[0]}\``
			])
		),
		''
	);
	const properties = inventory.api
		.filter((member) => member.kind === 'property')
		.map((member) => `\`${member.name}\``);
	lines.push(
		`Les ${inventory.api.length} membres distincts comptent ${
			inventory.api.length - properties.length
		} méthodes appelées et ${properties.length} propriétés/accesseurs` +
			(properties.length ? ` (${properties.join(', ')}).` : '.'),
		''
	);

	lines.push('## Plugins client', '');
	lines.push(
		...table(
			['Plugin', 'Type', 'Source', 'Issue', 'Statut'],
			inventory.plugins.map((plugin) => [
				`\`${plugin.id}\``,
				plugin.type,
				`\`${plugin.source}\``,
				issueCell(issues, pluginIssueKey(plugin.folder)),
				coverage.plugins.has(plugin.folder) ? 'couvert' : 'non couvert'
			])
		),
		''
	);

	lines.push('## Locales', '');
	lines.push(
		...table(
			['Locale', 'Fichier', 'Issue', 'Statut'],
			inventory.i18n.locales.map((locale) => [
				`\`${locale}\``,
				`\`src/strings/${locale}.json\``,
				issueCell(issues, 'm1-06'),
				coverage.locales.has(locale) ? 'couvert' : 'non couvert'
			])
		),
		''
	);

	lines.push('## Thèmes', '');
	lines.push(
		...table(
			['Thème', 'Nom', 'Défaut', 'Issue', 'Statut'],
			inventory.themes.map((theme) => [
				`\`${theme.id}\``,
				theme.name,
				theme.default ? 'oui' : '—',
				issueCell(issues, 'm1-05'),
				coverage.themes.has(theme.id) ? 'couvert' : 'non couvert'
			])
		),
		''
	);

	return `${lines.join('\n').replace(/\n+$/, '')}\n`;
}

/* ------------------------------------------------------------- écriture/lecture */

const MANIFESTS = ['routes', 'api', 'plugins', 'i18n', 'themes'];

/**
 * @param {string} outDir
 * @param {ReturnType<typeof buildInventory>} inventory
 */
export function writeInventory(outDir, inventory) {
	mkdirSync(outDir, { recursive: true });
	for (const name of MANIFESTS) {
		writeFileSync(join(outDir, `${name}.json`), `${JSON.stringify(inventory[name], null, 2)}\n`);
	}
}

/**
 * @param {string} outDir
 * @returns {ReturnType<typeof buildInventory>}
 */
export function readInventory(outDir) {
	const readManifest = (name) => JSON.parse(read(join(outDir, `${name}.json`)));
	return {
		routes: readManifest('routes'),
		api: readManifest('api'),
		plugins: readManifest('plugins'),
		i18n: readManifest('i18n'),
		themes: readManifest('themes')
	};
}

/**
 * Compare l'inventaire mesuré aux manifestes committés.
 *
 * @param {ReturnType<typeof buildInventory>} current
 * @param {ReturnType<typeof buildInventory>} manifest
 * @returns {string[]}
 */
export function compareInventory(current, manifest) {
	const errors = [];
	const pairs = [
		['routes', current.routes, manifest.routes, (entry) => entry.path],
		['api', current.api, manifest.api, (entry) => entry.name],
		['plugins', current.plugins, manifest.plugins, (entry) => entry.id],
		['themes', current.themes, manifest.themes, (entry) => entry.id],
		['i18n', current.i18n.locales, manifest.i18n.locales, (entry) => entry]
	];

	for (const [name, measured, committed, key] of pairs) {
		if (measured.length !== committed.length) {
			const direction = measured.length < committed.length ? 'baisse' : 'hausse';
			errors.push(
				`${name}: ${direction} de compte (${measured.length} mesuré, ${committed.length} au manifeste)`
			);
			continue;
		}
		const measuredKeys = new Set(measured.map(key));
		const committedKeys = new Set(committed.map(key));
		const missing = [...committedKeys].filter((entry) => !measuredKeys.has(entry));
		const added = [...measuredKeys].filter((entry) => !committedKeys.has(entry));
		if (missing.length || added.length) {
			errors.push(
				`${name}: contenu différent (${missing.length} disparu(s), ${added.length} ajouté(s))` +
					(missing.length ? ` ; ex. ${missing.slice(0, 3).join(', ')}` : '') +
					(added.length ? ` ; ex. ${added.slice(0, 3).join(', ')}` : '')
			);
		}
	}
	return errors;
}

/* ------------------------------------------------------------------------ CLI */

/**
 * @param {string[]} argv
 * @returns {Record<string, string | boolean>}
 */
function parseArgs(argv) {
	const args = { check: false };
	for (let i = 0; i < argv.length; i += 1) {
		const arg = argv[i];
		if (arg === '--check') args.check = true;
		else if (arg === '--help' || arg === '-h') args.help = true;
		else if (arg === '--root' || arg === '--out' || arg === '--doc' || arg === '--issues') {
			const value = argv[i + 1];
			if (!value) throw new Error(`${arg} attend un chemin`);
			args[arg.slice(2)] = value;
			i += 1;
		} else {
			throw new Error(`option inconnue : ${arg}`);
		}
	}
	return args;
}

/**
 * Clone superficiel épinglé dans `.cache/jellyfin-web`.
 *
 * @param {string} cacheDir
 * @param {{ url: string, commit: string }} [reference] référence à placer dans le
 *   cache ; par défaut le pin de `version.json`. Un bump l'appelle avec le commit
 *   cible avant d'avoir réécrit `version.json` (le module ne relit pas le fichier).
 */
export function ensureReference(cacheDir, reference = REFERENCE) {
	if (!existsSync(join(cacheDir, '.git'))) {
		mkdirSync(cacheDir, { recursive: true });
		execFileSync('git', ['init', '-q', cacheDir], { stdio: 'inherit' });
	}
	let remote = '';
	try {
		remote = execFileSync('git', ['-C', cacheDir, 'remote', 'get-url', 'origin'], {
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'ignore']
		}).trim();
	} catch {
		// pas de remote : on l'ajoute
	}
	if (!remote) {
		execFileSync('git', ['-C', cacheDir, 'remote', 'add', 'origin', reference.url], {
			stdio: 'inherit'
		});
	}
	let head = '';
	try {
		head = execFileSync('git', ['-C', cacheDir, 'rev-parse', 'HEAD'], {
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'ignore']
		}).trim();
	} catch {
		// dépôt vide : fetch ci-dessous
	}
	if (head !== reference.commit) {
		execFileSync(
			'git',
			['-C', cacheDir, 'fetch', '-q', '--depth', '1', 'origin', reference.commit],
			{ stdio: 'inherit' }
		);
		execFileSync('git', ['-C', cacheDir, 'checkout', '-q', '--detach', 'FETCH_HEAD'], {
			stdio: 'inherit'
		});
	}
	const actual = execFileSync('git', ['-C', cacheDir, 'rev-parse', 'HEAD'], {
		encoding: 'utf8'
	}).trim();
	if (actual !== reference.commit) {
		throw new Error(`référence ${actual} inattendue, attendu ${reference.commit}`);
	}
}

function usage() {
	console.log(`Usage: node scripts/parity-inventory.mjs [options]

  --check        vérifie les manifestes et PARITY.md sans écrire
  --root <dir>   clone de référence (défaut : .cache/jellyfin-web)
  --out <dir>    dossier des manifestes (défaut : parity)
  --doc <file>   chemin de PARITY.md (défaut : PARITY.md)
  --issues <file> mapping backlog → issue (défaut : parity/issues.json)`);
}

function main() {
	const args = parseArgs(process.argv.slice(2));
	if (args.help) {
		usage();
		return;
	}

	const root = args.root
		? resolve(REPO_ROOT, String(args.root))
		: join(REPO_ROOT, '.cache/jellyfin-web');
	if (!args.root) ensureReference(root);
	else if (!existsSync(root)) throw new Error(`référence introuvable : ${root}`);

	const outDir = resolve(REPO_ROOT, String(args.out ?? 'parity'));
	const docPath = resolve(REPO_ROOT, String(args.doc ?? 'PARITY.md'));
	const issuesPath = resolve(REPO_ROOT, String(args.issues ?? 'parity/issues.json'));

	const inventory = buildInventory(root);
	const issues = JSON.parse(read(issuesPath));
	const coverage = collectCoverage(REPO_ROOT);
	const doc = renderParity({ inventory, issues, coverage });
	const summary = `${inventory.routes.length} routes, ${inventory.api.length} API, ${inventory.plugins.length} plugins, ${inventory.i18n.locales.length} locales, ${inventory.themes.length} thèmes`;

	if (args.check) {
		const errors = compareInventory(inventory, readInventory(outDir));
		const currentDoc = existsSync(docPath) ? read(docPath) : null;
		if (currentDoc === null) errors.push(`PARITY.md absent : ${docPath}`);
		else if (currentDoc !== doc) errors.push('PARITY.md obsolète : lancer npm run parity:report');
		if (errors.length) {
			for (const error of errors) console.error(`parity --check: ${error}`);
			process.exitCode = 1;
			return;
		}
		console.log(`parity --check: à jour (${summary})`);
		return;
	}

	writeInventory(outDir, inventory);
	writeFileSync(docPath, doc);
	console.log(
		`parity: ${summary} → ${relative(REPO_ROOT, outDir) || '.'}/, ${relative(REPO_ROOT, docPath)}`
	);
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
	try {
		main();
	} catch (error) {
		console.error(`parity: ${error instanceof Error ? error.message : String(error)}`);
		process.exitCode = 1;
	}
}

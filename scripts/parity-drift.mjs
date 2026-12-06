#!/usr/bin/env node
// Dérive de la référence (issue #197) : mesure ce qui a bougé chez
// jellyfin/jellyfin-web entre le commit épinglé dans `version.json` et `master`.
//
// Produit `parity/drift-report.md` (lisible) et `parity/drift.json` (machine), avec
// pour chaque catégorie la **liste** des entrées ajoutées/retirées/renommées :
//   - routes      : manifeste de la référence vs notre `routes.manifest.json` ;
//   - API         : membres `apiClient.*` régénérés depuis les sources de la référence ;
//   - locales     : `src/strings/*.json` ;
//   - plugins     : `config.json.plugins` ;
//   - fichiers    : `git diff --name-status`, classés par priorité d'écran.
//
// Aucune sortie ne contient d'horodatage de génération ni de chemin absolu : le
// rapport ne dépend que du couple de commits. `--check` échoue s'il est périmé.
//
// Usage :
//   node scripts/parity-drift.mjs                 # écrit les deux sorties
//   node scripts/parity-drift.mjs --check         # échoue si elles sont périmées
//   node scripts/parity-drift.mjs --offline       # mesure sur les refs locales
//   node scripts/parity-drift.mjs --pin <commit> --master <ref>
//   node scripts/parity-drift.mjs --help
//   node --test scripts/parity-drift.test.mjs     # tests hors ligne (fixtures)
//
// Le clone de référence vit dans `.cache/jellyfin-web` (créé par
// `scripts/parity-inventory.mjs`). Le script ne compile rien : il lit les sources
// de chaque commit via `git archive`, donc il ne dépend ni de `npm install` ni
// d'un build de la référence.

import { execFileSync } from 'node:child_process';
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	rmSync,
	writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildInventory, listFiles } from './parity-inventory.mjs';
import { readVersion } from './version.mjs';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(SCRIPT_DIR, '..');
export const DEFAULT_CACHE = join(REPO_ROOT, '.cache/jellyfin-web');
export const DEFAULT_OUT = join(REPO_ROOT, 'parity');
export const DEFAULT_MASTER = 'origin/master';
export const REFERENCE_URL = 'https://github.com/jellyfin/jellyfin-web.git';

const API_EXTENSIONS = ['.js', '.ts', '.tsx', '.mjs', '.svelte'];
const PRIORITY_RANK = { screen: 0, code: 1, noise: 2 };

/* ------------------------------------------------------------------ outils */

/**
 * @param {string} value
 * @returns {string}
 */
function escapeRegExp(value) {
	return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Première ligne d'une sortie d'erreur, pour un message court.
 *
 * @param {unknown} value
 * @returns {string}
 */
function firstLine(value) {
	const text = Buffer.isBuffer(value) ? value.toString('utf8') : String(value ?? '');
	return text.trim().split('\n').find(Boolean) ?? '';
}

/**
 * Chemin lisible dans les messages : relatif au dépôt quand c'est possible.
 *
 * @param {string} path
 * @returns {string}
 */
function displayPath(path) {
	const relativePath = relative(REPO_ROOT, path);
	return relativePath && !relativePath.startsWith('..') ? relativePath : path;
}

/**
 * Lit un JSON avec un message d'erreur qui dit quoi faire.
 *
 * @param {string} path
 * @param {string} label
 * @returns {any}
 */
function readJson(path, label) {
	if (!existsSync(path)) {
		throw new Error(
			`${label} introuvable : ${displayPath(path)}\n` +
				'Régénérer les manifestes : `node scripts/parity-inventory.mjs`'
		);
	}
	try {
		return JSON.parse(readFileSync(path, 'utf8'));
	} catch (error) {
		throw new Error(`${label} illisible : ${displayPath(path)} (${error.message})`, {
			cause: error
		});
	}
}

/* ------------------------------------------------------------- classification */

const NOISE_RULES = [
	[/^src\/strings\//, 'traductions'],
	[/\.(?:test|spec)\.[cm]?[jt]sx?$/, 'tests'],
	[/^(?:tests?|__tests__)\//, 'tests'],
	[/^docs\//, 'docs'],
	[/^(?:README|CHANGELOG|CONTRIBUTORS|AUTHORS|LICENSE|NOTICE)(?:\.|$)/i, 'docs'],
	[/\.md$/i, 'docs'],
	[/^\.github\//, 'CI'],
	[
		/^(?:Dockerfile|\.dockerignore|\.editorconfig|\.gitattributes|\.gitignore|\.nvmrc|\.node-version)$/,
		'CI'
	],
	[/^(?:deployment|ci|\.ci)\//, 'CI'],
	[/^(?:package(?:-lock)?\.json|bun\.lock|yarn\.lock|pnpm-lock\.yaml)$/, 'dépendances'],
	[/^(?:tsconfig|eslint|prettier|vite|webpack|babel|playwright|rollup|svelte\.config)/, 'build'],
	[/^(?:\.vscode|\.devcontainer|\.idea)\//, 'outillage']
];

const SCREEN_RULES = [
	[/^src\/apps\/dashboard\//, 'dashboard'],
	[/^src\/apps\/wizard\//, 'wizard'],
	[/^src\/apps\/(?:modern|legacy)\/features\/playback\//, 'lecture'],
	[/^src\/apps\/(?:modern|legacy)\/routes\//, 'routes'],
	[/^src\/apps\/(?:modern|legacy)\/(?:controllers|components|features|pages)\//, 'écrans'],
	[/^src\/apps\/(?:modern|legacy)\//, 'écrans'],
	[/^src\/components\/homesections\//, 'home sections'],
	[/^src\/components\/playback\//, 'lecture'],
	[/^src\/plugins\//, 'lecture'],
	[/^src\/components\/themeMediaPlayer\b/, 'lecture'],
	[/^src\/components\/slideshow\//, 'écrans'],
	[/^src\/elements\/emby-(?:video|audio)-player/, 'lecture'],
	[/^src\/scripts\/(?:playbackmanager|playback|mediaSession)/i, 'lecture'],
	[/^src\/(?:layouts|themes|styles)\//, 'layout'],
	[
		/^src\/components\/(?:AppBody|AppHeader|AppFooter|Backdrop|OffsetAppBar|Page|ResponsiveDrawer)\b/,
		'layout'
	],
	[/^src\/components\/router\//, 'layout'],
	[/^src\/scripts\/libraryMenu/, 'layout'],
	[/^src\/utils\/dashboard/, 'dashboard']
];

/**
 * Classe un fichier de la référence par priorité de dérive.
 *
 * `screen` = fichier d'un écran que nous implémentons (dashboard, home sections,
 * lecture, layout) ; `code` = autre code source ; `noise` = docs, traductions,
 * CI, tests, dépendances.
 *
 * @param {string} path chemin POSIX relatif à la référence
 * @returns {{ priority: 'screen' | 'code' | 'noise', area: string }}
 */
export function classifyFile(path) {
	for (const [pattern, area] of NOISE_RULES) {
		if (pattern.test(path)) return { priority: 'noise', area };
	}
	for (const [pattern, area] of SCREEN_RULES) {
		if (pattern.test(path)) return { priority: 'screen', area };
	}
	return { priority: 'code', area: 'code' };
}

/**
 * @param {'screen'|'code'|'noise'} a
 * @param {'screen'|'code'|'noise'} b
 * @returns {'screen'|'code'|'noise'}
 */
function strongestPriority(a, b) {
	return PRIORITY_RANK[a] <= PRIORITY_RANK[b] ? a : b;
}

/* ------------------------------------------------------------------- routes */

/**
 * Signature lisible des variantes d'une route (`app/kind`, page, contrôleur).
 *
 * @param {{ variants: object[] }} route
 * @returns {string[]}
 */
function routeVariants(route) {
	return route.variants
		.map((variant) =>
			[
				`${variant.app}/${variant.kind}`,
				variant.page ? `page:${variant.page}` : '',
				variant.controller ? `controller:${variant.controller}` : ''
			]
				.filter(Boolean)
				.join(' ')
		)
		.sort();
}

/**
 * Clés permettant de reconnaître un écran déplacé : page ou contrôleur.
 *
 * @param {{ variants: object[] }} route
 * @returns {Set<string>}
 */
function routeKeys(route) {
	const keys = new Set();
	for (const variant of route.variants) {
		if (variant.page) keys.add(`page:${variant.page}`);
		if (variant.controller) keys.add(`controller:${variant.controller}`);
	}
	return keys;
}

/**
 * @param {Set<string>} a
 * @param {Set<string>} b
 * @returns {boolean}
 */
function intersects(a, b) {
	for (const value of a) if (b.has(value)) return true;
	return false;
}

/**
 * @param {string[]} referencePaths
 * @param {string[]} manifestPaths
 * @returns {{ missing: string[], extra: string[], inSync: boolean }}
 */
function coverageOf(referencePaths, manifestPaths) {
	const reference = new Set(referencePaths);
	const manifest = new Set(manifestPaths);
	const missing = [...reference].filter((path) => !manifest.has(path)).sort();
	const extra = [...manifest].filter((path) => !reference.has(path)).sort();
	return { missing, extra, inSync: missing.length === 0 && extra.length === 0 };
}

/**
 * Delta des routes : la référence pin → master, plus la couverture de notre
 * manifeste (contre le pin et contre master).
 *
 * @param {object[]} pinned routes du pin (`collectRoutes`)
 * @param {object[]} master routes de master
 * @param {{ reference: string|null, paths: string[] }} manifest
 * @returns {object}
 */
export function diffRoutes(pinned, master, manifest) {
	const pinByPath = new Map(pinned.map((route) => [route.path, route]));
	const masterByPath = new Map(master.map((route) => [route.path, route]));

	const added = [...masterByPath.keys()]
		.filter((path) => !pinByPath.has(path))
		.sort()
		.map((path) => masterByPath.get(path));
	const removed = [...pinByPath.keys()]
		.filter((path) => !masterByPath.has(path))
		.sort()
		.map((path) => pinByPath.get(path));

	const changed = [];
	for (const [path, pinRoute] of pinByPath) {
		const masterRoute = masterByPath.get(path);
		if (!masterRoute) continue;
		const before = routeVariants(pinRoute);
		const after = routeVariants(masterRoute);
		if (JSON.stringify(before) !== JSON.stringify(after)) {
			changed.push({ path, pin: before, master: after });
		}
	}
	changed.sort((a, b) => a.path.localeCompare(b.path));

	// Renommage : chemin déplacé mais même page/contrôleur. On ne pair que si le
	// rapprochement est unique dans les deux sens, sinon on laisse ajout + retrait.
	const candidates = new Map();
	for (const route of removed) {
		const matches = added.filter((entry) => intersects(routeKeys(route), routeKeys(entry)));
		if (matches.length > 0) candidates.set(route.path, matches);
	}
	const renamed = [];
	const usedDuplicates = new Set();
	for (const [from, matches] of candidates) {
		if (matches.length !== 1) continue;
		const to = matches[0];
		const reverse = removed.filter((route) => intersects(routeKeys(to), routeKeys(route)));
		if (reverse.length !== 1) continue;
		renamed.push({ from, to: to.path, keys: [...routeKeys(pinByPath.get(from))].sort() });
		usedDuplicates.add(from);
		usedDuplicates.add(to.path);
	}
	renamed.sort((a, b) => a.from.localeCompare(b.from));

	const addedFinal = added.filter((route) => !usedDuplicates.has(route.path));
	const removedFinal = removed.filter((route) => !usedDuplicates.has(route.path));
	const pinPaths = pinned.map((route) => route.path);
	const masterPaths = master.map((route) => route.path);

	return {
		pinned: pinned.length,
		master: master.length,
		added: addedFinal,
		removed: removedFinal,
		renamed,
		changed,
		manifest: {
			count: manifest.paths.length,
			reference: manifest.reference,
			pin: coverageOf(pinPaths, manifest.paths),
			master: coverageOf(masterPaths, manifest.paths)
		}
	};
}

/* ---------------------------------------------------------------------- API */

/**
 * @param {string[]} a
 * @param {string[]} b
 * @returns {boolean}
 */
function sameArray(a, b) {
	return a.length === b.length && a.every((value, index) => value === b[index]);
}

/**
 * Delta des membres API, plus la cohérence de `parity/api.json` avec le pin et
 * les références du membre dans notre propre code.
 *
 * @param {{ name: string, kind: string, files: string[] }[]} pinned
 * @param {{ name: string, kind: string, files: string[] }[]} master
 * @param {{ name: string, kind: string, files: string[] }[]} manifest
 * @param {Record<string, number>} [usage] références trouvées chez nous
 * @returns {object}
 */
export function diffApi(pinned, master, manifest, usage = {}) {
	const pinByName = new Map(pinned.map((member) => [member.name, member]));
	const masterByName = new Map(master.map((member) => [member.name, member]));

	const added = [...masterByName.values()]
		.filter((member) => !pinByName.has(member.name))
		.sort((a, b) => a.name.localeCompare(b.name));
	const removed = [...pinByName.values()]
		.filter((member) => !masterByName.has(member.name))
		.sort((a, b) => a.name.localeCompare(b.name));

	const changed = [];
	for (const [name, pinMember] of pinByName) {
		const masterMember = masterByName.get(name);
		if (masterMember && masterMember.kind !== pinMember.kind) {
			changed.push({ name, pin: pinMember.kind, master: masterMember.kind });
		}
	}
	changed.sort((a, b) => a.name.localeCompare(b.name));

	const manifestByName = new Map(manifest.map((member) => [member.name, member]));
	const missing = [...pinByName.keys()].filter((name) => !manifestByName.has(name)).sort();
	const extra = [...manifestByName.keys()].filter((name) => !pinByName.has(name)).sort();
	const divergent = [...pinByName.keys()]
		.filter((name) => {
			const pinMember = pinByName.get(name);
			const manifestMember = manifestByName.get(name);
			if (!manifestMember) return false;
			return (
				manifestMember.kind !== pinMember.kind ||
				!sameArray(manifestMember.files ?? [], pinMember.files ?? [])
			);
		})
		.sort();

	return {
		pinned: pinned.length,
		master: master.length,
		added,
		removed,
		changed,
		manifest: {
			count: manifest.length,
			missing,
			extra,
			divergent,
			inSync: missing.length === 0 && extra.length === 0 && divergent.length === 0
		},
		usedByUs: [
			...removed.map((member) => ({
				name: member.name,
				side: 'removed',
				references: usage[member.name] ?? 0
			})),
			...added.map((member) => ({
				name: member.name,
				side: 'added',
				references: usage[member.name] ?? 0
			}))
		].sort((a, b) => a.name.localeCompare(b.name))
	};
}

/* ------------------------------------------------------------------ locales */

/**
 * @param {string[]} pinned
 * @param {string[]} master
 * @param {string[]} manifest
 * @returns {object}
 */
export function diffLocales(pinned, master, manifest) {
	const pinSet = new Set(pinned);
	const masterSet = new Set(master);
	const pinCoverage = coverageOf(pinned, manifest);
	const masterCoverage = coverageOf(master, manifest);

	return {
		pinned: pinned.length,
		master: master.length,
		added: [...masterSet].filter((locale) => !pinSet.has(locale)).sort(),
		removed: [...pinSet].filter((locale) => !masterSet.has(locale)).sort(),
		manifest: {
			count: manifest.length,
			pin: pinCoverage,
			master: masterCoverage,
			inSync: pinCoverage.inSync && masterCoverage.inSync
		}
	};
}

/* ------------------------------------------------------------------ plugins */

const PLUGIN_FIELDS = ['folder', 'name', 'type', 'spec', 'source'];

/**
 * @param {object[]} pinned
 * @param {object[]} master
 * @param {object[]} manifest
 * @returns {object}
 */
export function diffPlugins(pinned, master, manifest) {
	const pinById = new Map(pinned.map((plugin) => [plugin.id, plugin]));
	const masterById = new Map(master.map((plugin) => [plugin.id, plugin]));

	const added = [...masterById.values()]
		.filter((plugin) => !pinById.has(plugin.id))
		.sort((a, b) => a.id.localeCompare(b.id));
	const removed = [...pinById.values()]
		.filter((plugin) => !masterById.has(plugin.id))
		.sort((a, b) => a.id.localeCompare(b.id));

	// Un id qui change mais garde le même dossier est un renommage. On ne pair que
	// si le rapprochement est unique dans les deux sens.
	const renamed = [];
	const movedIds = new Set();
	for (const plugin of removed) {
		const matches = added.filter((entry) => entry.folder === plugin.folder);
		if (matches.length !== 1) continue;
		const reverse = removed.filter((entry) => entry.folder === matches[0].folder);
		if (reverse.length !== 1) continue;
		renamed.push({ from: plugin.id, to: matches[0].id, folder: plugin.folder });
		movedIds.add(plugin.id);
		movedIds.add(matches[0].id);
	}
	renamed.sort((a, b) => a.from.localeCompare(b.from));

	const changed = [];
	for (const [id, pinPlugin] of pinById) {
		const masterPlugin = masterById.get(id);
		if (!masterPlugin) continue;
		const changes = {};
		for (const field of PLUGIN_FIELDS) {
			if (pinPlugin[field] !== masterPlugin[field]) {
				changes[field] = { pin: pinPlugin[field], master: masterPlugin[field] };
			}
		}
		if (Object.keys(changes).length > 0) changed.push({ id, changes });
	}
	changed.sort((a, b) => a.id.localeCompare(b.id));

	const manifestById = new Map(manifest.map((plugin) => [plugin.id, plugin]));
	const missing = [...pinById.keys()].filter((id) => !manifestById.has(id)).sort();
	const extra = [...manifestById.keys()].filter((id) => !pinById.has(id)).sort();
	const divergent = [...pinById.keys()]
		.filter((id) => {
			const pinPlugin = pinById.get(id);
			const manifestPlugin = manifestById.get(id);
			if (!manifestPlugin) return false;
			return PLUGIN_FIELDS.some((field) => manifestPlugin[field] !== pinPlugin[field]);
		})
		.sort();

	return {
		pinned: pinned.length,
		master: master.length,
		added: added.filter((plugin) => !movedIds.has(plugin.id)),
		removed: removed.filter((plugin) => !movedIds.has(plugin.id)),
		renamed,
		changed,
		manifest: {
			count: manifest.length,
			missing,
			extra,
			divergent,
			inSync: missing.length === 0 && extra.length === 0 && divergent.length === 0
		}
	};
}

/* ----------------------------------------------------------------- fichiers */

/**
 * @param {{ status: string, path: string, from?: string }[]} entries
 * @returns {object}
 */
export function diffFiles(entries) {
	const classified = entries.map((entry) => {
		const destination = classifyFile(entry.path);
		const origin = entry.from ? classifyFile(entry.from) : destination;
		const priority = strongestPriority(destination.priority, origin.priority);
		const area =
			destination.priority === 'screen'
				? destination.area
				: origin.priority === 'screen'
					? origin.area
					: destination.area;
		return { ...entry, priority, area };
	});
	classified.sort(
		(a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || a.path.localeCompare(b.path)
	);

	const byStatus = { A: 0, M: 0, D: 0, R: 0, C: 0, T: 0, U: 0 };
	for (const entry of classified) byStatus[entry.status] = (byStatus[entry.status] ?? 0) + 1;

	const byPriority = { screen: 0, code: 0, noise: 0 };
	for (const entry of classified) byPriority[entry.priority] += 1;

	return {
		total: classified.length,
		byStatus,
		byPriority,
		entries: classified
	};
}

/**
 * Parse la sortie de `git diff --name-status -z`.
 *
 * @param {string} output
 * @returns {{ status: string, path: string, from?: string }[]}
 */
export function parseNameStatus(output) {
	const parts = output.split('\0');
	const entries = [];
	for (let index = 0; index < parts.length;) {
		const status = parts[index];
		index += 1;
		if (!status) continue;
		const letter = status[0];
		if (letter === 'R' || letter === 'C') {
			const from = parts[index];
			const path = parts[index + 1];
			index += 2;
			entries.push({ status: letter, from, path });
		} else {
			entries.push({ status: letter, path: parts[index] });
			index += 1;
		}
	}
	return entries;
}

/* ------------------------------------------------------------- assemblage */

/**
 * @param {object} params
 * @param {object} params.reference métadonnées du couple de commits
 * @param {object} params.pinned inventaire de la référence au pin
 * @param {object} params.master inventaire de la référence à master
 * @param {object} params.manifests nos manifestes (routes, api, locales, plugins)
 * @param {Record<string, number>} [params.usage] références API trouvées chez nous
 * @param {object[]} params.files entrées `git diff`
 * @param {{ commit: string, short: string, subject: string }[]} params.commits
 * @returns {object}
 */
export function buildDrift({ reference, pinned, master, manifests, usage = {}, files, commits }) {
	return {
		schema: 1,
		reference: { ...reference, commits: commits.length },
		categories: {
			routes: diffRoutes(pinned.routes, master.routes, manifests.routes),
			api: diffApi(pinned.api, master.api, manifests.api, usage),
			locales: diffLocales(pinned.i18n.locales, master.i18n.locales, manifests.locales),
			plugins: diffPlugins(pinned.plugins, master.plugins, manifests.plugins),
			files: diffFiles(files)
		},
		commits
	};
}

/* ----------------------------------------------------------------- rendu MD */

/**
 * @param {unknown} value
 * @returns {string}
 */
function cell(value) {
	return String(value ?? '')
		.replace(/\|/g, '\\|')
		.replace(/\n+/g, ' ')
		.trim();
}

/**
 * @param {string} value
 * @returns {string}
 */
function code(value) {
	return value ? `\`${cell(value)}\`` : '—';
}

/**
 * @param {string[]} headers
 * @param {string[][]} rows
 * @returns {string[]}
 */
function table(headers, rows) {
	const lines = [`| ${headers.join(' | ')} |`, `| ${headers.map(() => '---').join(' | ')} |`];
	for (const row of rows) lines.push(`| ${row.map(cell).join(' | ')} |`);
	return lines;
}

/**
 * @param {string[]} values
 * @returns {string}
 */
function inlineList(values) {
	return values.length === 0 ? 'aucun' : values.map(code).join(', ');
}

/**
 * Accord singulier/pluriel français (0 reste au singulier).
 *
 * @param {number} count
 * @param {string} singular
 * @param {string} [plural]
 * @returns {string}
 */
function plural(count, singular, pluralForm = `${singular}s`) {
	return `${count} ${count > 1 ? pluralForm : singular}`;
}

/**
 * @param {string[]} lines
 * @param {string} title
 * @param {string[]} headers
 * @param {string[][]} rows
 */
function sectionTable(lines, title, headers, rows) {
	lines.push(`### ${title} (${rows.length})`, '');
	if (rows.length === 0) {
		lines.push('Aucun.', '');
		return;
	}
	lines.push(...table(headers, rows), '');
}

/**
 * @param {object} manifest
 * @param {'pin'|'master'} side
 * @returns {number}
 */
function manifestGap(manifest) {
	const coverages = ['pin', 'master'].map((side) => manifest[side]).filter(Boolean);
	if (coverages.length === 0) coverages.push(manifest);
	return coverages.reduce(
		(total, coverage) =>
			total +
			(coverage.missing?.length ?? 0) +
			(coverage.extra?.length ?? 0) +
			(coverage.divergent?.length ?? 0) +
			(coverage.changed?.length ?? 0),
		0
	);
}

/**
 * @param {object} manifest
 * @returns {string}
 */
function manifestStatus(manifest) {
	const gap = manifestGap(manifest);
	return gap === 0 ? 'à jour' : `écart (${gap})`;
}

/**
 * @param {object[]} entries
 * @returns {string}
 */
function areaSummary(entries) {
	const counts = new Map();
	for (const entry of entries) counts.set(entry.area, (counts.get(entry.area) ?? 0) + 1);
	return [...counts.entries()]
		.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
		.map(([area, count]) => `${area} ${count}`)
		.join(', ');
}

/**
 * @param {object[]} entries
 * @returns {number}
 */
function appsComponentsCount(entries) {
	return entries.filter(
		(entry) => entry.path.startsWith('src/apps/') || entry.path.startsWith('src/components/')
	).length;
}

/**
 * @param {object} drift
 * @returns {string}
 */
export function renderDriftReport(drift) {
	const { reference, categories, commits } = drift;
	const { routes, api, locales, plugins, files } = categories;
	const lines = [];

	lines.push(
		'# Dérive de la référence',
		'',
		'- Référence : `jellyfin/jellyfin-web`',
		`- Pin : \`${reference.pin.short}\` (${reference.pin.date}, version amont \`${reference.pin.version ?? '?'}\`)`,
		`- Cible : \`${reference.master.ref ?? 'origin/master'}\` → \`${reference.master.short}\` (${reference.master.date}, version amont \`${reference.master.version ?? '?'}\`)`,
		reference.master.release
			? `- Cible publiée : oui (\`${reference.master.tag}\`) — un bump automatique vers cette cible est permis.`
			: `- Cible publiée : **non** — ${describeUnpublishedTarget(reference.master)} ; aucun bump automatique ne peut épingler ce commit.`,
		`- Commits entre les deux : ${commits.length}`,
		...(reference.diverged
			? [
					`- Pin non ancêtre de master (tag de release sur une branche) : le delta est mesuré par ` +
						'comparaison à deux points (`git diff pin master`).',
					reference.mergeBase ? `- Base commune : \`${reference.mergeBase.slice(0, 7)}\`` : null
				].filter(Boolean)
			: []),
		'- Généré par `node scripts/parity-drift.mjs` ; ne pas éditer à la main.',
		'- Contrôle : `node scripts/parity-drift.mjs --check` (échoue si le rapport est périmé).',
		''
	);

	lines.push('## Synthèse', '');
	lines.push(
		...table(
			['Catégorie', 'Pin', 'Cible', 'Ajouts', 'Retraits', 'Renommés', 'Modifiés', 'Manifeste'],
			[
				[
					'Routes',
					String(routes.pinned),
					String(routes.master),
					String(routes.added.length),
					String(routes.removed.length),
					String(routes.renamed.length),
					String(routes.changed.length),
					manifestStatus(routes.manifest)
				],
				[
					'Membres API',
					String(api.pinned),
					String(api.master),
					String(api.added.length),
					String(api.removed.length),
					'0',
					String(api.changed.length),
					manifestStatus(api.manifest)
				],
				[
					'Locales',
					String(locales.pinned),
					String(locales.master),
					String(locales.added.length),
					String(locales.removed.length),
					'0',
					'0',
					manifestStatus(locales.manifest)
				],
				[
					'Plugins client',
					String(plugins.pinned),
					String(plugins.master),
					String(plugins.added.length),
					String(plugins.removed.length),
					String(plugins.renamed.length),
					String(plugins.changed.length),
					manifestStatus(plugins.manifest)
				],
				[
					'Fichiers',
					'—',
					String(files.total),
					String(files.byStatus.A ?? 0),
					String(files.byStatus.D ?? 0),
					String(files.byStatus.R ?? 0),
					String(files.byStatus.M ?? 0),
					'—'
				]
			]
		),
		''
	);

	const screenFiles = files.entries.filter((entry) => entry.priority === 'screen');
	const apps = appsComponentsCount(files.entries);
	lines.push(
		`**Périmètre** : ${plural(files.total, 'fichier')} touché${files.total > 1 ? 's' : ''}, dont ${apps} dans \`src/apps\`/\`src/components\`.`,
		''
	);
	if (screenFiles.length > 0) {
		lines.push(
			`**Impact écran** : ${plural(screenFiles.length, 'fichier')} touche${
				screenFiles.length > 1 ? 'nt' : ''
			} un écran que nous implémentons (${areaSummary(screenFiles)}). C'est la dérive qui coûte.`,
			''
		);
	} else {
		lines.push('**Impact écran** : aucun fichier ne touche un écran implémenté.', '');
	}

	lines.push('## Commits', '');
	if (commits.length === 0) {
		lines.push('Aucun : master est au niveau du pin.', '');
	} else {
		lines.push('<details>', `<summary>${plural(commits.length, 'commit')}</summary>`, '');
		lines.push(
			...table(
				['Commit', 'Sujet'],
				commits.map((commit) => [code(commit.short), commit.subject])
			),
			''
		);
		lines.push('</details>', '');
	}

	lines.push(
		'## Routes',
		'',
		'Mesure : `src/apps/*/routes/**` et `routes.ts` de la référence à chaque commit, contre `src/lib/router/routes.manifest.json`.',
		''
	);
	sectionTable(
		lines,
		'Ajoutées à la référence',
		['Chemin', 'Catégorie', 'Variantes', 'Source'],
		routes.added.map((route) => [
			code(route.path),
			route.category,
			routeVariants(route).join(', '),
			code(route.variants[0]?.source)
		])
	);
	sectionTable(
		lines,
		'Retirées de la référence',
		['Chemin', 'Catégorie', 'Variantes', 'Source'],
		routes.removed.map((route) => [
			code(route.path),
			route.category,
			routeVariants(route).join(', '),
			code(route.variants[0]?.source)
		])
	);
	sectionTable(
		lines,
		'Renommées',
		['Ancien chemin', 'Nouveau chemin', 'Clés communes'],
		routes.renamed.map((rename) => [code(rename.from), code(rename.to), rename.keys.join(', ')])
	);
	sectionTable(
		lines,
		'Modifiées (même chemin)',
		['Chemin', 'Pin', 'Cible'],
		routes.changed.map((change) => [
			code(change.path),
			change.pin.join(', '),
			change.master.join(', ')
		])
	);

	lines.push('### Manifeste `src/lib/router/routes.manifest.json`', '');
	lines.push(
		`- Référence déclarée : ${code(routes.manifest.reference)}`,
		`- ${plural(routes.manifest.count, 'route')} au manifeste.`,
		`- Contre le pin : ${plural(routes.manifest.pin.missing.length, 'manquante')}, ${plural(routes.manifest.pin.extra.length, 'en trop')}.`,
		`- Contre master : ${plural(routes.manifest.master.missing.length, 'manquante')}, ${plural(routes.manifest.master.extra.length, 'en trop')}.`,
		''
	);
	if (routes.manifest.master.missing.length > 0) {
		lines.push(
			`- À implémenter (présentes chez master, absentes du manifeste) : ${inlineList(routes.manifest.master.missing)}`,
			''
		);
	}
	if (routes.manifest.master.extra.length > 0) {
		lines.push(
			`- À retirer (au manifeste, absentes de master) : ${inlineList(routes.manifest.master.extra)}`,
			''
		);
	}

	lines.push(
		'## Membres API',
		'',
		'Mesure : `apiClient.*` régénéré depuis `src/` de la référence à chaque commit, contre `parity/api.json`.',
		'',
		'Les « références chez nous » comptent les occurrences de `.<membre>` dans notre `src/`.',
		''
	);
	sectionTable(
		lines,
		'Ajoutés à la référence',
		['Membre', 'Type', 'Fichiers appelants'],
		api.added.map((member) => [code(member.name), member.kind, String(member.files.length)])
	);
	sectionTable(
		lines,
		'Retirés de la référence',
		['Membre', 'Type', 'Fichiers appelants', 'Références chez nous'],
		api.removed.map((member) => [
			code(member.name),
			member.kind,
			String(member.files.length),
			String(api.usedByUs.find((entry) => entry.name === member.name)?.references ?? 0)
		])
	);
	sectionTable(
		lines,
		'Type modifié',
		['Membre', 'Pin', 'Cible'],
		api.changed.map((change) => [code(change.name), change.pin, change.master])
	);

	lines.push('### Manifeste `parity/api.json`', '');
	lines.push(
		`- ${api.manifest.count} membres au manifeste, ${api.pinned} au pin mesuré.`,
		`- Manquants au manifeste : ${inlineList(api.manifest.missing)}.`,
		`- En trop : ${inlineList(api.manifest.extra)}.`,
		`- Divergents (type ou fichiers) : ${inlineList(api.manifest.divergent)}.`,
		'',
		'Un membre retiré de la référence sort du périmètre que la référence appelle ; il n’est pas retiré du serveur Jellyfin pour autant.',
		''
	);

	lines.push(
		'## Locales',
		'',
		'Mesure : `src/strings/*.json` de la référence à chaque commit, contre notre `src/strings`.',
		''
	);
	sectionTable(
		lines,
		'Ajoutées à la référence',
		['Locale'],
		locales.added.map((locale) => [code(locale)])
	);
	sectionTable(
		lines,
		'Retirées de la référence',
		['Locale'],
		locales.removed.map((locale) => [code(locale)])
	);
	lines.push('### Locales livrées (`src/strings`)', '');
	lines.push(
		`- ${plural(locales.manifest.count, 'locale')} livrée${locales.manifest.count > 1 ? 's' : ''}.`,
		`- Contre le pin : ${plural(locales.manifest.pin.missing.length, 'manquante')}, ${plural(locales.manifest.pin.extra.length, 'en trop')}.`,
		`- Contre master : ${plural(locales.manifest.master.missing.length, 'manquante')}, ${plural(locales.manifest.master.extra.length, 'en trop')}.`,
		''
	);
	if (locales.manifest.master.missing.length > 0) {
		lines.push(
			`- À copier depuis la référence (master) : ${inlineList(locales.manifest.master.missing)}`,
			''
		);
	}
	if (locales.manifest.master.extra.length > 0) {
		lines.push(
			`- Livrées chez nous mais absentes de master : ${inlineList(locales.manifest.master.extra)}`,
			''
		);
	}

	lines.push(
		'## Plugins client',
		'',
		'Mesure : `config.json.plugins` de la référence à chaque commit, contre `parity/plugins.json`.',
		''
	);
	sectionTable(
		lines,
		'Ajoutés à la référence',
		['Plugin', 'Type', 'Dossier', 'Source'],
		plugins.added.map((plugin) => [
			code(plugin.id),
			plugin.type,
			code(plugin.folder),
			code(plugin.source)
		])
	);
	sectionTable(
		lines,
		'Retirés de la référence',
		['Plugin', 'Type', 'Dossier', 'Source'],
		plugins.removed.map((plugin) => [
			code(plugin.id),
			plugin.type,
			code(plugin.folder),
			code(plugin.source)
		])
	);
	sectionTable(
		lines,
		'Renommés',
		['Ancien id', 'Nouvel id', 'Dossier'],
		plugins.renamed.map((rename) => [code(rename.from), code(rename.to), code(rename.folder)])
	);
	sectionTable(
		lines,
		'Modifiés',
		['Plugin', 'Champs', 'Pin → master'],
		plugins.changed.map((change) => [
			code(change.id),
			Object.keys(change.changes).join(', '),
			Object.entries(change.changes)
				.map(([field, values]) => `${field}: ${values.pin} → ${values.master}`)
				.join(' ; ')
		])
	);
	lines.push('### Manifeste `parity/plugins.json`', '');
	lines.push(
		`- ${plugins.manifest.count} plugins au manifeste, ${plugins.pinned} au pin mesuré.`,
		`- Manquants : ${inlineList(plugins.manifest.missing)}.`,
		`- En trop : ${inlineList(plugins.manifest.extra)}.`,
		`- Divergents : ${inlineList(plugins.manifest.divergent)}.`,
		''
	);

	lines.push(
		'## Fichiers',
		'',
		`${plural(files.total, 'fichier')} : ` +
			`${plural(files.byStatus.A ?? 0, 'ajouté')}, ` +
			`${plural(files.byStatus.M ?? 0, 'modifié')}, ` +
			`${plural(files.byStatus.D ?? 0, 'supprimé')}, ` +
			`${plural(files.byStatus.R ?? 0, 'renommé')}.`,
		'',
		`- Écrans implémentés : ${files.byPriority.screen}`,
		`- Autre code : ${files.byPriority.code}`,
		`- Bruit (docs, traductions, CI, tests, dépendances) : ${files.byPriority.noise}`,
		'',
		'Légende des statuts : A = ajouté, M = modifié, D = supprimé, R = renommé.',
		''
	);

	for (const priority of ['screen', 'code', 'noise']) {
		const entries = files.entries.filter((entry) => entry.priority === priority);
		const title =
			priority === 'screen'
				? 'Écrans implémentés'
				: priority === 'code'
					? 'Autre code'
					: 'Bruit (docs, traductions, CI)';
		sectionTable(
			lines,
			title,
			['Statut', 'Fichier', 'Zone'],
			entries.map((entry) => [
				entry.status,
				entry.from ? `${code(entry.from)} → ${code(entry.path)}` : code(entry.path),
				entry.area
			])
		);
	}

	lines.push(
		'## Limites',
		'',
		'- La mesure lit les sources à deux commits sans les compiler : un membre API fourni par le SDK mais jamais appelé dans `src/` n’apparaît pas.',
		'- Le classement des fichiers est une heuristique de chemin. Un utilitaire partagé (`src/scripts/*`, `src/elements/*`) peut impacter un écran sans être classé « écran ».',
		'- `parity/api.json` décrit ce que la référence appelle, pas la surface du serveur : un membre retiré ici peut rester disponible côté Jellyfin.',
		'- Le rapport est lié au couple de commits : il est périmé dès que `master` avance. `--check` échoue alors volontairement.',
		'- Hors ligne, `--offline` mesure sur les refs locales ; si le cache est superficiel, le script tente de l’approfondir au lieu de mentir sur le nombre de commits.',
		'- Depuis la politique « on épingle les releases », le pin est souvent un tag de branche `release-x.y` : il n’est pas un ancêtre de master. Le delta est alors une comparaison à deux points, pas une liste de commits « en avance ».',
		''
	);

	return lines.join('\n');
}

/**
 * Sérialisation stable de `drift.json`.
 *
 * @param {object} drift
 * @returns {string}
 */
export function serializeDrift(drift) {
	return `${JSON.stringify(drift, null, 2)}\n`;
}

/**
 * Compare le rapport committé à la mesure courante.
 *
 * @param {object} params
 * @param {string} params.expectedJson
 * @param {string} params.expectedReport
 * @param {string|null} params.committedJson
 * @param {string|null} params.committedReport
 * @param {object} params.expected
 * @returns {string[]}
 */
export function compareDrift({
	expected,
	expectedJson,
	expectedReport,
	committedJson,
	committedReport
}) {
	const errors = [];
	if (committedJson === null) {
		errors.push('parity/drift.json absent : lancer `node scripts/parity-drift.mjs`');
	}
	if (committedReport === null) {
		errors.push('parity/drift-report.md absent : lancer `node scripts/parity-drift.mjs`');
	}
	if (committedJson === null || committedReport === null) return errors;

	let committed = null;
	try {
		committed = JSON.parse(committedJson);
	} catch (error) {
		errors.push(`parity/drift.json illisible (${error.message})`);
	}
	if (committed) {
		const pair = (data) =>
			`${data?.reference?.pin?.short ?? '?'} → ${data?.reference?.master?.short ?? '?'}`;
		if (pair(committed) !== pair(expected)) {
			errors.push(
				`couple de commits différent : rapport ${pair(committed)}, courant ${pair(expected)}`
			);
		}
	}
	if (committedJson !== expectedJson) {
		errors.push('parity/drift.json obsolète : lancer `node scripts/parity-drift.mjs`');
	}
	if (committedReport !== expectedReport) {
		errors.push('parity/drift-report.md obsolète : lancer `node scripts/parity-drift.mjs`');
	}
	return errors;
}

/* ---------------------------------------------------------------------- git */

/**
 * @param {string} cacheDir
 * @param {string[]} args
 * @returns {string}
 */
function git(cacheDir, args) {
	return execFileSync('git', ['-C', cacheDir, ...args], {
		encoding: 'utf8',
		stdio: ['ignore', 'pipe', 'pipe']
	});
}

/**
 * @param {string} cacheDir
 * @param {string[]} args
 * @returns {string|null} message d'échec, ou null si le fetch a réussi
 */
function tryFetch(cacheDir, args) {
	try {
		git(cacheDir, ['fetch', '-q', '--no-tags', ...args]);
		return null;
	} catch (error) {
		return firstLine(error.stderr) || error.message;
	}
}

/**
 * @param {string} cacheDir
 * @param {string} ref
 * @returns {string|null} SHA complet, ou null
 */
export function resolveCommit(cacheDir, ref) {
	try {
		return git(cacheDir, ['rev-parse', '--verify', `${ref}^{commit}`]).trim();
	} catch {
		return null;
	}
}

/**
 * @param {string} cacheDir
 * @param {string} ancestor
 * @param {string} descendant
 * @returns {boolean}
 */
function isAncestor(cacheDir, ancestor, descendant) {
	try {
		git(cacheDir, ['merge-base', '--is-ancestor', ancestor, descendant]);
		return true;
	} catch {
		return false;
	}
}

/** Le clone est-il superficiel ? Décide si un fetch peut utiliser `--depth`. */
function isShallow(cacheDir) {
	try {
		return git(cacheDir, ['rev-parse', '--is-shallow-repository']).trim() === 'true';
	} catch {
		return false;
	}
}

/**
 * Branche distante à passer à `git fetch` pour une ref de comparaison.
 *
 * @param {string} ref
 * @returns {string}
 */
function remoteBranch(ref) {
	if (/^[0-9a-f]{7,40}$/i.test(ref)) return ref;
	return ref
		.replace(/^refs\/heads\//, '')
		.replace(/^refs\/remotes\/origin\//, '')
		.replace(/^origin\//, '');
}

/** Pourquoi la cible n'est pas une release — le diagnostic, pas juste le verdict. */
function describeUnpublishedTarget(master) {
	const ref = String(master?.ref ?? 'origin/master');
	if (/^v?\d/.test(ref)) {
		return `\`${ref}\` n'est pas un tag connu du clone (récupérer les tags : \`git -C <cache> fetch origin '+refs/tags/*:refs/tags/*'\`)`;
	}
	return 'master est un canal de veille, pas une version publiée';
}

/**
 * Tags de release pointant sur un commit donné, du plus récent au plus ancien.
 *
 * Depuis la politique « on épingle les releases », savoir si la cible est un tag
 * n'est pas cosmétique : c'est ce qui autorise (ou interdit) un bump automatique.
 * Les tags doivent être présents dans le clone ; `resolveReference` tente de les
 * récupérer avant d'appeler cette fonction.
 *
 * @param {string} cacheDir
 * @param {string} commit
 * @returns {string[]}
 */
export function releaseTagsAt(cacheDir, commit) {
	try {
		return git(cacheDir, ['tag', '--list', 'v*', '--points-at', commit])
			.split('\n')
			.map((tag) => tag.trim())
			.filter(Boolean)
			.sort(compareTagDesc);
	} catch {
		return [];
	}
}

/** Tri décroissant tolérant aux tags non stricts (`v12.10` > `v12.9`). */
export function compareTagDesc(a, b) {
	const parts = (tag) => tag.replace(/^v/i, '').split(/[.+-]/);
	const pa = parts(a);
	const pb = parts(b);
	for (let index = 0; index < Math.max(pa.length, pb.length); index += 1) {
		const na = Number.parseInt(pa[index] ?? '0', 10);
		const nb = Number.parseInt(pb[index] ?? '0', 10);
		if (Number.isNaN(na) || Number.isNaN(nb)) {
			const diff = (pb[index] ?? '').localeCompare(pa[index] ?? '');
			if (diff !== 0) return diff;
			continue;
		}
		if (nb !== na) return nb - na;
	}
	return b.localeCompare(a);
}

/**
 * Résout le clone de référence, le pin et master. Toute impossibilité lève une
 * erreur explicite : jamais de rapport vide.
 *
 * @param {object} params
 * @param {string} params.cacheDir
 * @param {string} params.pin
 * @param {string} [params.masterRef]
 * @param {boolean} [params.offline]
 * @param {(message: string) => void} [params.warn]
 * @returns {{ cacheDir: string, pin: string, master: string, count: number, commits: object[] }}
 */
export function resolveReference({
	cacheDir,
	pin,
	masterRef = DEFAULT_MASTER,
	offline = false,
	warn = () => {}
}) {
	if (!existsSync(join(cacheDir, '.git'))) {
		throw new Error(
			`clone de référence absent : ${displayPath(cacheDir)}\n` +
				'Marche à suivre :\n' +
				'  node scripts/parity-inventory.mjs   # amorce le clone épinglé\n' +
				`  git clone ${REFERENCE_URL} ${displayPath(cacheDir)}   # ou clone complet`
		);
	}

	let remote = '';
	try {
		remote = git(cacheDir, ['remote', 'get-url', 'origin']).trim();
	} catch {
		// pas de remote : on l'ajoute si on n'est pas hors ligne
	}
	if (!remote) {
		if (offline) {
			throw new Error(
				`le dépôt ${displayPath(cacheDir)} n'a pas de remote « origin » et --offline interdit de l'ajouter.\n` +
					`Lancer : git -C ${displayPath(cacheDir)} remote add origin ${REFERENCE_URL}`
			);
		}
		git(cacheDir, ['remote', 'add', 'origin', REFERENCE_URL]);
	}

	let masterCommit = resolveCommit(cacheDir, masterRef);
	if (!offline) {
		// `--depth 1` seulement sur un clone déjà superficiel : sur un clone complet
		// (celui de `drift.yml`, filté blobs), il le rendrait superficiel et le
		// compte de commits sauterait d'une exécution à l'autre (mesuré : 595 puis
		// 3283 sur la même paire de commits). Un clone complet se met à jour par un
		// fetch normal, moins coûteux qu'il n'y paraît.
		const failure = tryFetch(
			cacheDir,
			isShallow(cacheDir)
				? ['--depth', '1', 'origin', remoteBranch(masterRef)]
				: ['origin', remoteBranch(masterRef)]
		);
		if (failure) {
			if (!masterCommit) {
				throw new Error(
					`master introuvable : ${masterRef}\n` +
						`Le fetch a échoué (${failure}).\n` +
						'Marche à suivre :\n' +
						`  git -C ${displayPath(cacheDir)} fetch --depth 1 origin ${remoteBranch(masterRef)}\n` +
						'  ou relancer avec une ref locale valide (--master <ref>).'
				);
			}
			warn(`fetch de ${masterRef} impossible (${failure}) ; mesure sur la ref locale.`);
		} else {
			masterCommit = resolveCommit(cacheDir, masterRef) ?? masterCommit;
		}
	}
	if (!masterCommit) {
		throw new Error(
			`master introuvable : ${masterRef}\n` +
				'Marche à suivre :\n' +
				`  git -C ${displayPath(cacheDir)} fetch --depth 1 origin ${remoteBranch(masterRef)}\n` +
				'  (ou relancer sans --offline).'
		);
	}

	// Les tags disent si la cible est une **release publiée** : sans eux, un bump
	// automatique pourrait épingler un commit de master jamais sorti (le cas qui
	// nous a fait déclarer 13.0.0 alors que la dernière release était v12.4).
	// Facultatif et hors ligne toléré : l'absence de tags rend la cible « non
	// identifiée comme release », donc le bump est refusé (échec fermé).
	//
	// Pas de `--depth` ici : sur un clone complet (celui de `drift.yml`, filté
	// blobs) il rendrait le dépôt superficiel et casserait `git diff`/`merge-base`
	// entre deux commits non frères. On ne demande que les refs de tags.
	if (!offline) {
		try {
			git(cacheDir, ['fetch', '-q', 'origin', '+refs/tags/*:refs/tags/*']);
		} catch {
			// pas de réseau ou de tags : releaseTagsAt répondra [] et le rapport le dira
		}
	}
	const masterTags = releaseTagsAt(cacheDir, masterCommit);

	let pinCommit = resolveCommit(cacheDir, pin);
	if (!pinCommit && !offline) {
		const failure = tryFetch(
			cacheDir,
			isShallow(cacheDir) ? ['--depth', '1', 'origin', pin] : ['origin', pin]
		);
		pinCommit = resolveCommit(cacheDir, pin);
		if (!pinCommit) {
			throw new Error(
				`commit épinglé injoignable : ${pin}\n` +
					`Le fetch a échoué (${failure || 'commit inconnu'}).\n` +
					'Marche à suivre :\n' +
					`  git -C ${displayPath(cacheDir)} fetch --depth 1 origin ${pin}\n` +
					'  ou corriger version.json.reference.commit.'
			);
		}
	}
	if (!pinCommit) {
		throw new Error(
			`commit épinglé introuvable dans le cache : ${pin}\n` +
				'Le clone local ne contient pas ce commit (ou --offline empêche de le récupérer).\n' +
				'Marche à suivre :\n' +
				`  git -C ${displayPath(cacheDir)} fetch --depth 1 origin ${pin}\n` +
				'  puis relancer sans --offline.'
		);
	}

	// Depuis la politique « on épingle les releases », le pin est un **tag de
	// release** : il vit souvent sur une branche `release-x.y` non fusionnée dans
	// master, donc il n'en est pas un ancêtre. Ce n'est pas une erreur de cache :
	// le delta « ce que master a et que la release n'a pas » reste mesurable par
	// comparaison à deux points (`git diff pin master`, sources lues par commit).
	let diverged = false;
	let mergeBase = null;
	if (!isAncestor(cacheDir, pinCommit, masterCommit)) {
		const shallow = git(cacheDir, ['rev-parse', '--is-shallow-repository']).trim() === 'true';
		if (!offline && shallow) {
			const branch = remoteBranch(masterRef);
			for (const step of [64, 128, 256, 512, 1024, 2048]) {
				const failure = tryFetch(cacheDir, [`--deepen=${step}`, 'origin', branch]);
				if (failure) break;
				if (isAncestor(cacheDir, pinCommit, masterCommit)) break;
			}
		}
		if (!isAncestor(cacheDir, pinCommit, masterCommit)) {
			diverged = true;
			try {
				mergeBase = git(cacheDir, ['merge-base', pinCommit, masterCommit]).trim() || null;
			} catch {
				mergeBase = null;
			}
			warn(
				`pin ${pinCommit.slice(0, 7)} non ancêtre de ${masterRef} : ` +
					'tag de release, delta mesuré par comparaison à deux points'
			);
		}
	}

	const count = Number(
		git(cacheDir, ['rev-list', '--count', `${pinCommit}..${masterCommit}`]).trim()
	);
	const raw = git(cacheDir, [
		'log',
		'--format=%H%x09%s',
		'--no-decorate',
		`${pinCommit}..${masterCommit}`
	]);
	const commits = raw
		.split('\n')
		.filter(Boolean)
		.map((line) => {
			const separator = line.indexOf('\t');
			const commit = separator === -1 ? line : line.slice(0, separator);
			return {
				commit,
				short: commit.slice(0, 7),
				subject: separator === -1 ? '' : line.slice(separator + 1)
			};
		});
	if (commits.length !== count) {
		throw new Error(
			`historique incohérent : ${count} commits comptés, ${commits.length} listés. ` +
				`Relancer \`git -C ${displayPath(cacheDir)} fetch --unshallow origin\`.`
		);
	}

	return {
		cacheDir,
		pin: pinCommit,
		master: masterCommit,
		masterRef,
		masterTags,
		count,
		commits,
		diverged,
		mergeBase
	};
}

/**
 * Métadonnées d'un commit : date committer, sujet, version amont.
 *
 * @param {string} cacheDir
 * @param {string} commit
 * @returns {{ commit: string, short: string, date: string, subject: string, version: string|null }}
 */
export function commitInfo(cacheDir, commit) {
	const raw = git(cacheDir, ['show', '-s', '--format=%H%x00%cs%x00%s', commit]);
	const [full, date, subject] = raw.split('\0');
	let version = null;
	try {
		version = JSON.parse(git(cacheDir, ['show', `${commit}:package.json`])).version ?? null;
	} catch {
		// package.json absent ou blob non récupérable hors ligne : la version est optionnelle
	}
	return {
		commit: full.trim(),
		short: full.trim().slice(0, 7),
		date: date.trim(),
		subject: subject.trim(),
		version
	};
}

/**
 * Extrait `src/` d'un commit dans un dossier temporaire, sans toucher au
 * working tree du clone.
 *
 * @param {string} cacheDir
 * @param {string} commit
 * @returns {string} dossier contenant `src/`
 */
export function extractSource(cacheDir, commit) {
	const directory = mkdtempSync(join(tmpdir(), 'sveltefin-drift-'));
	const tarPath = join(directory, 'src.tar');
	try {
		execFileSync(
			'git',
			['-C', cacheDir, 'archive', '--format=tar', `--output=${tarPath}`, commit, 'src'],
			{ stdio: ['ignore', 'pipe', 'pipe'] }
		);
		execFileSync('tar', ['-xf', tarPath, '-C', directory], {
			stdio: ['ignore', 'pipe', 'pipe']
		});
	} catch (error) {
		rmSync(directory, { recursive: true, force: true });
		const detail = firstLine(error.stderr) || error.message;
		throw new Error(
			`arbre src indisponible pour ${commit.slice(0, 7)} dans ${displayPath(cacheDir)} (${detail})\n` +
				'Marche à suivre :\n' +
				`  git -C ${displayPath(cacheDir)} fetch --depth 1 origin ${commit}\n` +
				'  (un clone partiel/--filter=blob:none peut nécessiter le réseau).',
			{ cause: error }
		);
	}
	rmSync(tarPath, { force: true });
	if (!existsSync(join(directory, 'src'))) {
		rmSync(directory, { recursive: true, force: true });
		throw new Error(
			`arbre src introuvable pour ${commit.slice(0, 7)} : le commit ne contient pas src/.`
		);
	}
	return directory;
}

/**
 * Valide qu'un inventaire n'est pas vide (sinon le rapport serait trompeur).
 *
 * @param {object} inventory
 * @param {string} commit
 * @param {string} cacheDir
 */
function assertInventory(inventory, commit, cacheDir) {
	const counts = {
		routes: inventory.routes.length,
		api: inventory.api.length,
		plugins: inventory.plugins.length,
		locales: inventory.i18n.locales.length
	};
	const empty = Object.entries(counts).filter(([, count]) => count === 0);
	if (empty.length > 0) {
		throw new Error(
			`inventaire incomplet pour ${commit.slice(0, 7)} : ${empty
				.map(([name]) => name)
				.join(', ')} vide(s).\n` +
				'Le cache ne contient probablement pas les fichiers de ce commit. ' +
				`Relancer : git -C ${displayPath(cacheDir)} fetch --depth 1 origin ${commit}`
		);
	}
}

/**
 * Lit nos manifestes de parité. Un fichier manquant est une erreur explicite.
 *
 * @param {string} [repoRoot]
 * @returns {object}
 */
export function readOurManifests(repoRoot = REPO_ROOT) {
	const routesManifest = readJson(
		join(repoRoot, 'src/lib/router/routes.manifest.json'),
		'src/lib/router/routes.manifest.json'
	);
	if (!Array.isArray(routesManifest.screens) || !Array.isArray(routesManifest.auxiliary)) {
		throw new Error(
			'src/lib/router/routes.manifest.json invalide : screens et auxiliary doivent être des tableaux.'
		);
	}
	const paths = [...routesManifest.screens, ...routesManifest.auxiliary]
		.map((route) => `/${route.path}`)
		.sort();
	const api = readJson(join(repoRoot, 'parity/api.json'), 'parity/api.json');
	const plugins = readJson(join(repoRoot, 'parity/plugins.json'), 'parity/plugins.json');
	for (const [label, value] of [
		['parity/api.json', api],
		['parity/plugins.json', plugins]
	]) {
		if (!Array.isArray(value)) {
			throw new Error(`${label} invalide : un tableau était attendu.`);
		}
	}

	// Locales : la liste réellement livrée dans notre `src/strings`. À défaut,
	// on retombe sur le manifeste de parité (clone sans strings extraites).
	const stringsDirectory = join(repoRoot, 'src/strings');
	let locales;
	if (existsSync(stringsDirectory)) {
		locales = readdirSync(stringsDirectory)
			.filter((file) => file.endsWith('.json'))
			.map((file) => file.slice(0, -'.json'.length))
			.sort();
	} else {
		const i18n = readJson(join(repoRoot, 'parity/i18n.json'), 'parity/i18n.json');
		if (!Array.isArray(i18n.locales)) {
			throw new Error('parity/i18n.json.locales invalide : un tableau était attendu.');
		}
		locales = i18n.locales;
	}

	return {
		routes: { reference: routesManifest.reference ?? null, paths },
		api,
		plugins,
		locales
	};
}

/**
 * Compte les références `.<membre>` dans notre `src/`, pour dire si un membre
 * qui bouge chez la référence nous concerne directement.
 *
 * @param {string} [repoRoot]
 * @param {string[]} [names]
 * @returns {Record<string, number>}
 */
export function findApiUsage(repoRoot = REPO_ROOT, names = []) {
	const wanted = [...new Set(names)].sort();
	const usage = Object.fromEntries(wanted.map((name) => [name, 0]));
	if (wanted.length === 0) return usage;
	const patterns = wanted.map((name) => [name, new RegExp(`\\.${escapeRegExp(name)}\\b`, 'g')]);
	for (const file of listFiles(repoRoot, 'src')) {
		if (!API_EXTENSIONS.some((extension) => file.endsWith(extension))) continue;
		const text = readFileSync(join(repoRoot, file), 'utf8');
		for (const [name, pattern] of patterns) {
			const matches = text.match(pattern);
			if (matches) usage[name] += matches.length;
		}
	}
	return usage;
}

/**
 * Diff des fichiers entre deux commits, avec détection de renommages.
 *
 * @param {string} cacheDir
 * @param {string} pin
 * @param {string} master
 * @returns {object[]}
 */
export function collectGitFiles(cacheDir, pin, master) {
	const output = git(cacheDir, ['diff', '--name-status', '--find-renames=50%', '-z', pin, master]);
	return parseNameStatus(output);
}

/**
 * Construit la dérive complète à partir du clone.
 *
 * @param {object} params
 * @param {string} params.cacheDir
 * @param {string} params.pin
 * @param {string} [params.masterRef]
 * @param {boolean} [params.offline]
 * @param {object} params.versionInfo contenu de version.json
 * @param {string} [params.repoRoot]
 * @param {(message: string) => void} [params.warn]
 * @returns {object}
 */
export function collectDrift({
	cacheDir,
	pin,
	masterRef = DEFAULT_MASTER,
	offline = false,
	versionInfo,
	repoRoot = REPO_ROOT,
	warn = () => {}
}) {
	const resolved = resolveReference({ cacheDir, pin, masterRef, offline, warn });
	const pinDirectory = extractSource(cacheDir, resolved.pin);
	const masterDirectory = extractSource(cacheDir, resolved.master);
	let pinned;
	let master;
	try {
		pinned = buildInventory(pinDirectory);
		master = buildInventory(masterDirectory);
	} finally {
		rmSync(pinDirectory, { recursive: true, force: true });
		rmSync(masterDirectory, { recursive: true, force: true });
	}
	assertInventory(pinned, resolved.pin, cacheDir);
	assertInventory(master, resolved.master, cacheDir);

	const pinInfo = commitInfo(cacheDir, resolved.pin);
	const masterInfo = commitInfo(cacheDir, resolved.master);
	const declared = versionInfo.reference ?? {};
	const samePin = resolved.pin === declared.commit;
	const reference = {
		repository: declared.project ?? 'jellyfin/jellyfin-web',
		url: `https://github.com/${declared.project ?? 'jellyfin/jellyfin-web'}.git`,
		diverged: resolved.diverged,
		mergeBase: resolved.mergeBase,
		pin: {
			commit: pinInfo.commit,
			short: pinInfo.short,
			version: samePin ? (declared.version ?? pinInfo.version) : pinInfo.version,
			date: samePin ? (declared.date ?? pinInfo.date) : pinInfo.date
		},
		master: {
			commit: masterInfo.commit,
			short: masterInfo.short,
			version: masterInfo.version,
			date: masterInfo.date,
			// Ref demandée (`origin/master`, un tag, un sha) et statut de release :
			// seule une cible taguée peut être épinglée automatiquement.
			ref: resolved.masterRef,
			release: resolved.masterTags.length > 0,
			tag: resolved.masterTags[0] ?? null
		}
	};

	const manifests = readOurManifests(repoRoot);
	const pinNames = new Set(pinned.api.map((member) => member.name));
	const masterNames = new Set(master.api.map((member) => member.name));
	const movingNames = [
		...[...pinNames].filter((name) => !masterNames.has(name)),
		...[...masterNames].filter((name) => !pinNames.has(name))
	];
	const usage = findApiUsage(repoRoot, movingNames);
	const files = collectGitFiles(cacheDir, resolved.pin, resolved.master);

	return buildDrift({
		reference,
		pinned,
		master,
		manifests,
		usage,
		files,
		commits: resolved.commits
	});
}

/* ------------------------------------------------------------------------ CLI */

/**
 * @param {string[]} argv
 * @returns {Record<string, string | boolean>}
 */
export function parseArgs(argv) {
	const args = { check: false, offline: false, help: false };
	for (let index = 0; index < argv.length; index += 1) {
		const arg = argv[index];
		if (arg === '--check') args.check = true;
		else if (arg === '--offline') args.offline = true;
		else if (arg === '--help' || arg === '-h') args.help = true;
		else if (['--cache', '--pin', '--master', '--out', '--report', '--json'].includes(arg)) {
			const value = argv[index + 1];
			if (!value) throw new Error(`${arg} attend une valeur`);
			args[arg.slice(2)] = value;
			index += 1;
		} else {
			throw new Error(`option inconnue : ${arg}`);
		}
	}
	return args;
}

function usage() {
	console.log(`Usage: node scripts/parity-drift.mjs [options]

  --check           échoue si parity/drift-report.md ou drift.json est périmé
  --offline         n'appelle pas git fetch (mesure sur les refs locales)
  --cache <dir>     clone de référence (défaut : .cache/jellyfin-web)
  --pin <commit>    commit épinglé (défaut : version.json.reference.commit)
  --master <ref>    ref de comparaison (défaut : origin/master)
  --out <dir>       dossier de sortie (défaut : parity)
  --report <file>   chemin du rapport (défaut : <out>/drift-report.md)
  --json <file>     chemin des données (défaut : <out>/drift.json)
  -h, --help        affiche cette aide`);
}

/**
 * @param {string[]} [argv]
 * @returns {number} code de sortie
 */
export function main(argv = process.argv.slice(2)) {
	const args = parseArgs(argv);
	if (args.help) {
		usage();
		return 0;
	}

	const versionInfo = readVersion(REPO_ROOT);
	const declared = versionInfo.reference ?? {};
	if (typeof declared.commit !== 'string' || !/^[0-9a-f]{7,40}$/i.test(declared.commit)) {
		throw new Error(
			'version.json.reference.commit invalide : un SHA de commit est attendu.\n' +
				'Corriger version.json avant de mesurer la dérive.'
		);
	}

	const cacheDir = args.cache ? resolve(REPO_ROOT, String(args.cache)) : DEFAULT_CACHE;
	const outDir = args.out ? resolve(REPO_ROOT, String(args.out)) : DEFAULT_OUT;
	const reportPath = args.report
		? resolve(REPO_ROOT, String(args.report))
		: join(outDir, 'drift-report.md');
	const jsonPath = args.json ? resolve(REPO_ROOT, String(args.json)) : join(outDir, 'drift.json');
	const pin = typeof args.pin === 'string' ? args.pin : declared.commit;
	const masterRef = typeof args.master === 'string' ? args.master : DEFAULT_MASTER;

	const drift = collectDrift({
		cacheDir,
		pin,
		masterRef,
		offline: args.offline === true,
		versionInfo,
		warn: (message) => console.error(`parity-drift: attention : ${message}`)
	});
	const expectedJson = serializeDrift(drift);
	const expectedReport = renderDriftReport(drift);

	if (args.check) {
		const committedJson = existsSync(jsonPath) ? readFileSync(jsonPath, 'utf8') : null;
		const committedReport = existsSync(reportPath) ? readFileSync(reportPath, 'utf8') : null;
		const errors = compareDrift({
			expected: drift,
			expectedJson,
			expectedReport,
			committedJson,
			committedReport
		});
		if (errors.length > 0) {
			for (const error of errors) console.error(`parity-drift --check: ${error}`);
			process.exitCode = 1;
			return 1;
		}
		console.log(
			`parity-drift --check: à jour (pin ${drift.reference.pin.short} → master ${
				drift.reference.master.short
			}, ${plural(drift.commits.length, 'commit')}, ${plural(
				drift.categories.files.total,
				'fichier'
			)})`
		);
		return 0;
	}

	mkdirSync(dirname(jsonPath), { recursive: true });
	mkdirSync(dirname(reportPath), { recursive: true });
	writeFileSync(jsonPath, expectedJson);
	writeFileSync(reportPath, expectedReport);
	const { routes, api, locales, plugins, files } = drift.categories;
	console.log(
		`parity-drift: pin ${drift.reference.pin.short} → master ${drift.reference.master.short}, ` +
			`${plural(drift.commits.length, 'commit')}, ${plural(files.total, 'fichier')} ; ` +
			`routes +${routes.added.length}/-${routes.removed.length}, ` +
			`API +${api.added.length}/-${api.removed.length}, ` +
			`locales +${locales.added.length}/-${locales.removed.length}, ` +
			`plugins +${plugins.added.length}/-${plugins.removed.length} → ` +
			`${displayPath(reportPath)}, ${displayPath(jsonPath)}`
	);
	return 0;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
	try {
		process.exitCode = main();
	} catch (error) {
		console.error(`parity-drift: ${error instanceof Error ? error.message : String(error)}`);
		process.exitCode = 1;
	}
}

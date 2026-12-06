#!/usr/bin/env node
// Veille des releases jellyfin-web (issue #225).
//
// Le job `drift` surveille les commits de `master` : il mesure une dérive de
// *contenu* et décide PR (bump mécanique) ou issue (revue). Il ne voit pas les
// **releases publiées**, qui sont pourtant la cible du projet : `master` avance
// en 13.0.0-dev alors que la dernière version livrée est `v12.4`.
//
// Ce script comble ce trou :
//
//   lit `version.json` (pin + version de référence déclarée) ;
//   interroge l'API GitHub Releases de `jellyfin/jellyfin-web` ;
//   retient la release la plus récente au sens **sémantique** (12.10 > 12.9,
//   une pré-release ou un draft ne compte pas) ;
//   produit un corps d'issue utile : version, date, notes, delta mesuré ;
//   déduplique par titre stable `[release] jellyfin-web vX.Y`.
//
// Choix d'implémentation : `fetch` natif de Node, **aucune dépendance** et pas
// d'appel à `gh` dans le script (le workflow déclenche `gh workflow run`, mais le
// corps et la publication restent testables hors GitHub Actions).
//
// Le delta est mesuré de deux façons, dans cet ordre :
//   1. clone de référence présent (`.cache/jellyfin-web`) et pin ancêtre du tag
//      → `collectDrift()` de `scripts/parity-drift.mjs` : commits, fichiers,
//      routes, API, locales, plugins, plus la classification `decide()`
//      (bump mécanique possible ou revue requise) ;
//   2. sinon → API Compare GitHub : commits, fichiers classés par priorité.
//      Un delta indisponible est **écrit noir sur blanc** dans le corps, jamais
//      passé sous silence.
//
// Ce qui échoue visiblement (code 1, étape rouge) : API Releases injoignable,
// pin illisible ou `reference.version` non semver, écriture d'issue refusée.
// Ce qui n'échoue pas : le delta (best-effort, dit explicitement) et l'absence
// de nouvelle release (code 0, rien n'est écrit).
//
// Usage :
//   node scripts/release-watch.mjs                 # lit GitHub, ouvre/met à jour l'issue
//   node scripts/release-watch.mjs --dry-run       # affiche, n'écrit rien
//   node scripts/release-watch.mjs --simulate-release v12.5 --pin-version 12.4.0 --dry-run
//   node scripts/release-watch.mjs --out .release  # artefacts (corps, résumé, décision)
//   node scripts/release-watch.mjs --help
//
// Codes de sortie : 0 = aucune release à signaler (ou déjà traitée),
// 10 = issue créée ou mise à jour, 1 = erreur.

import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { collectDrift, diffFiles, REPO_ROOT } from './parity-drift.mjs';
import { readVersion } from './version.mjs';

export const DEFAULT_REPO = 'jellyfin/jellyfin-web';
export const DEFAULT_API = 'https://api.github.com';
export const DEFAULT_OUT = join(REPO_ROOT, '.release');

export const EXIT = { none: 0, published: 10, error: 1 };

/** Label posé sur l'issue (créé au besoin côté dépôt). */
export const ISSUE_LABEL = 'area/parity';

const SEMVER_RE = /^v?(\d+)\.(\d+)(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

const COMPARE_STATUS = { added: 'A', removed: 'D', modified: 'M', renamed: 'R', changed: 'M' };

/* ------------------------------------------------------------------ semver */

/**
 * Analyse un tag ou une version : `v12.4` et `12.4.0` sont équivalents, une
 * pré-release est reconnue (`v12.4-rc1` < `v12.4`).
 *
 * @param {unknown} input
 * @returns {{ major: number, minor: number, patch: number, prerelease: string[] } | null}
 */
export function parseSemver(input) {
	if (typeof input !== 'string') return null;
	const match = SEMVER_RE.exec(input.trim());
	if (!match) return null;
	return {
		major: Number(match[1]),
		minor: Number(match[2]),
		patch: match[3] ? Number(match[3]) : 0,
		prerelease: match[4] ? match[4].split('.') : []
	};
}

/**
 * @param {{ major: number, minor: number, patch: number, prerelease: string[] }} version
 * @returns {string}
 */
export function formatSemver(version) {
	const base = `${version.major}.${version.minor}.${version.patch}`;
	return version.prerelease.length > 0 ? `${base}-${version.prerelease.join('.')}` : base;
}

/**
 * @param {string[]} a
 * @param {string[]} b
 * @returns {number}
 */
function comparePrerelease(a, b) {
	// Une version finale est plus récente que n'importe quelle pré-release.
	if (a.length === 0 && b.length === 0) return 0;
	if (a.length === 0) return 1;
	if (b.length === 0) return -1;
	for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
		if (index >= a.length) return -1;
		if (index >= b.length) return 1;
		const left = a[index];
		const right = b[index];
		if (left === right) continue;
		const leftNumeric = /^\d+$/.test(left);
		const rightNumeric = /^\d+$/.test(right);
		if (leftNumeric && rightNumeric) return Number(left) < Number(right) ? -1 : 1;
		if (leftNumeric) return -1;
		if (rightNumeric) return 1;
		return left < right ? -1 : 1;
	}
	return 0;
}

/**
 * Comparaison sémantique : négatif si `a` < `b`, 0 si égales, positif sinon.
 * Lève une erreur explicite sur une entrée illisible — un pin non semver est un
 * défaut de configuration, pas un silence.
 *
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
export function compareSemver(a, b) {
	const left = parseSemver(a);
	const right = parseSemver(b);
	if (!left) throw new Error(`version illisible (semver attendu) : ${a}`);
	if (!right) throw new Error(`version illisible (semver attendu) : ${b}`);
	if (left.major !== right.major) return left.major < right.major ? -1 : 1;
	if (left.minor !== right.minor) return left.minor < right.minor ? -1 : 1;
	if (left.patch !== right.patch) return left.patch < right.patch ? -1 : 1;
	return comparePrerelease(left.prerelease, right.prerelease);
}

/* ---------------------------------------------------------------- releases */

/**
 * Normalise une release GitHub (payload REST) en objet stable et testable.
 *
 * @param {object} raw
 * @returns {{ tag: string, version: string, name: string, date: string, notesUrl: string, body: string }}
 */
export function normalizeRelease(raw) {
	const tag = String(raw?.tag_name ?? '').trim();
	const parsed = parseSemver(tag);
	return {
		tag,
		version: parsed ? formatSemver(parsed) : null,
		name: String(raw?.name ?? tag),
		date: String(raw?.published_at ?? '').slice(0, 10),
		notesUrl: String(raw?.html_url ?? ''),
		body: String(raw?.body ?? '')
	};
}

/**
 * Titre stable : une issue par version, quel que soit le nombre de runs.
 *
 * @param {{ tag: string }} release
 * @returns {string}
 */
export function issueTitle(release) {
	const tag = /^v/i.test(release.tag) ? release.tag : `v${release.tag}`;
	return `[release] jellyfin-web ${tag}`;
}

/**
 * Retient la release la plus récente **strictement plus récente** que le pin :
 * publiées seulement (ni draft ni pré-release), semver strict.
 *
 * @param {object[]} releases payload REST (ou objets normalisés)
 * @param {string} pinVersion version de référence déclarée (`version.json.reference.version`)
 * @returns {{ release: object | null, newest: object | null, considered: number }}
 */
export function pickNewerRelease(releases, pinVersion) {
	if (!parseSemver(pinVersion)) {
		throw new Error(`version.json.reference.version non semver : ${pinVersion}`);
	}
	const published = publishedReleases(releases);

	if (published.length === 0) return { release: null, newest: null, considered: 0 };

	const sorted = [...published].sort((a, b) => compareSemver(b.version, a.version));
	const newer = sorted.filter((release) => compareSemver(release.version, pinVersion) > 0);
	return { release: newer[0] ?? null, newest: sorted[0], considered: published.length };
}

/**
 * Releases publiées, normalisées et triables : ni brouillon ni pré-release, tag
 * semver strict. Une seule définition, partagée par la veille et par la cible du
 * job de dérive (`--latest-tag`) — deux listes divergeraient.
 *
 * @param {object[]} releases payload REST ou objets normalisés
 * @returns {object[]}
 */
export function publishedReleases(releases) {
	return (Array.isArray(releases) ? releases : [])
		.filter((release) => release && !release.draft && !release.prerelease)
		.map((release) => {
			const tag = release.tag ?? release.tag_name;
			const normalized = normalizeRelease({ ...release, tag_name: tag });
			if (!normalized.version) return null;
			return { ...normalized, version: normalized.version };
		})
		.filter(Boolean);
}

/**
 * Dernière release publiée, toutes versions confondues — la cible légitime d'un
 * pin : `master` n'en est pas une (canal de veille).
 *
 * @param {object[]} releases
 * @returns {object | null}
 */
export function latestRelease(releases) {
	const published = publishedReleases(releases);
	if (published.length === 0) return null;
	return [...published].sort((a, b) => compareSemver(b.version, a.version))[0];
}

/**
 * @param {string[]} argv
 * @returns {Record<string, string | boolean>}
 */
export function parseArgs(argv) {
	const args = { 'dry-run': false, help: false, 'latest-tag': false };
	for (let index = 0; index < argv.length; index += 1) {
		const arg = argv[index];
		if (arg === '--dry-run') args['dry-run'] = true;
		else if (arg === '--latest-tag') args['latest-tag'] = true;
		else if (arg === '--help' || arg === '-h') args.help = true;
		else if (
			['--repo', '--api', '--out', '--root', '--simulate-release', '--pin-version'].includes(arg)
		) {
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
	console.log(`Usage: node scripts/release-watch.mjs [options]

  --dry-run                     affiche ce qui serait fait, n'écrit rien
  --latest-tag                  imprime le tag de la dernière release publiée
                                (stdout = tag seul, logs sur stderr) et sort
  --simulate-release <tag>      simule une release publiée (ex. v12.5), sans réseau
  --pin-version <x.y.z>         version de référence à comparer (défaut : version.json)
  --repo <owner/name>           dépôt amont (défaut : jellyfin/jellyfin-web)
  --api <url>                   API GitHub (défaut : https://api.github.com)
  --out <dir>                   dossier des artefacts (défaut : .release)
  --root <dir>                  racine du dépôt (défaut : ce fichier)
  -h, --help                    affiche cette aide

Codes de sortie : 0 rien à signaler, 10 issue créée/mise à jour, 1 erreur.
Token : GITHUB_TOKEN ou GH_TOKEN (lecture publique possible sans token, écriture non).`);
}

/* --------------------------------------------------------------- transport */

/**
 * @param {object} params
 * @param {string} params.api
 * @param {string} params.token
 * @param {(input: string, init?: object) => Promise<object>} [params.fetchImpl]
 * @returns {(path: string, init?: object) => Promise<object>}
 */
export function createClient({ api, token, fetchImpl = globalThis.fetch }) {
	if (typeof fetchImpl !== 'function') {
		throw new Error('fetch indisponible : Node 18+ est requis');
	}
	return async function request(path, init = {}) {
		const headers = {
			accept: 'application/vnd.github+json',
			'user-agent': 'sveltefin-web-release-watch',
			'x-github-api-version': '2022-11-28',
			...(init.headers ?? {})
		};
		if (token) headers.authorization = `Bearer ${token}`;
		let response;
		try {
			response = await fetchImpl(`${api}${path}`, { ...init, headers });
		} catch (error) {
			throw new Error(`GitHub injoignable (${path}) : ${error?.message ?? error}`, {
				cause: error
			});
		}
		const text = await response.text();
		let payload = null;
		if (text) {
			try {
				payload = JSON.parse(text);
			} catch {
				payload = text;
			}
		}
		if (!response.ok) {
			const detail =
				typeof payload === 'object' && payload?.message ? payload.message : String(payload ?? '');
			throw new Error(`GitHub ${response.status} sur ${path} : ${detail}`);
		}
		return payload;
	};
}

/**
 * Liste les releases publiées (les 50 plus récentes suffisent largement).
 *
 * @param {{ request: Function, repo: string }} params
 * @returns {Promise<object[]>}
 */
export async function collectReleases({ request, repo }) {
	const payload = await request(`/repos/${repo}/releases?per_page=50`);
	if (!Array.isArray(payload)) {
		throw new Error(`réponse inattendue de /repos/${repo}/releases (tableau attendu)`);
	}
	return payload;
}

/* ------------------------------------------------------------------- delta */

/**
 * Delta minimal depuis l'API Compare : commits, fichiers classés par priorité.
 * Honnête sur ses limites (au plus 300 fichiers renvoyés par GitHub).
 *
 * @param {object} compare payload de `/compare/{base}...{head}`
 * @returns {object}
 */
export function compareDelta(compare) {
	const files = Array.isArray(compare?.files) ? compare.files : [];
	const entries = files.map((file) => ({
		status: COMPARE_STATUS[file.status] ?? 'M',
		path: String(file.filename ?? '')
	}));
	const classified = diffFiles(entries);
	return {
		kind: 'compare',
		commits: Number(compare?.total_commits ?? compare?.ahead_by ?? 0),
		aheadBy: Number(compare?.ahead_by ?? 0),
		behindBy: Number(compare?.behind_by ?? 0),
		status: compare?.status ?? null,
		files: {
			total: classified.total,
			byStatus: classified.byStatus,
			byPriority: classified.byPriority,
			truncated: files.length >= 300
		},
		categories: null,
		classification: null
	};
}

/**
 * Delta complet via le clone de référence, avec les catégories de parité et la
 * classification de la politique. `collectDrift` exige que le pin soit un
 * ancêtre du tag ; sinon on laisse l'appelant basculer sur l'API Compare.
 *
 * @param {object} params
 * @param {string} params.cacheDir
 * @param {string} params.pin
 * @param {string} params.tag
 * @param {object} params.versionInfo
 * @param {string} [params.root]
 * @returns {object}
 */
export function cloneDelta({ cacheDir, pin, tag, versionInfo, root = REPO_ROOT }) {
	const drift = collectDrift({ cacheDir, pin, masterRef: tag, versionInfo, repoRoot: root });
	const summary = summarize(drift);
	return {
		kind: 'clone',
		commits: summary.commits,
		aheadBy: summary.commits,
		behindBy: 0,
		status: 'ahead',
		files: {
			total: summary.files.total,
			byStatus: summary.files.byStatus,
			byPriority: summary.files.byPriority,
			truncated: false
		},
		categories: summary,
		classification: classify(summary)
	};
}

/**
 * Résumé minimal d'une dérive produite par `parity-drift` (mêmes champs que
 * `drift-decide.summarizeDrift`, sans dépendre de son export interne).
 *
 * @param {object} drift
 * @returns {object}
 */
function summarize(drift) {
	const reference = drift?.reference ?? {};
	const categories = drift?.categories ?? {};
	const routes = categories.routes ?? {};
	const api = categories.api ?? {};
	const locales = categories.locales ?? {};
	const plugins = categories.plugins ?? {};
	const files = categories.files ?? {};
	const entries = Array.isArray(files.entries) ? files.entries : [];
	return {
		pin: reference.pin ?? {},
		master: reference.master ?? {},
		commits: Number(reference.commits ?? 0),
		routes: {
			added: routes.added ?? [],
			removed: routes.removed ?? [],
			renamed: routes.renamed ?? [],
			changed: routes.changed ?? []
		},
		api: {
			added: api.added ?? [],
			removed: api.removed ?? [],
			changed: api.changed ?? [],
			usedByUs: api.usedByUs ?? []
		},
		locales: { added: locales.added ?? [], removed: locales.removed ?? [] },
		plugins: {
			added: plugins.added ?? [],
			removed: plugins.removed ?? [],
			renamed: plugins.renamed ?? [],
			changed: plugins.changed ?? []
		},
		files: {
			total: Number(files.total ?? entries.length),
			byStatus: files.byStatus ?? {},
			byPriority: files.byPriority ?? {},
			screens: entries.filter((entry) => entry.priority === 'screen'),
			code: entries.filter((entry) => entry.priority === 'code'),
			noise: entries.filter((entry) => entry.priority === 'noise')
		}
	};
}

/**
 * Classification indicative selon `docs/COMPATIBILITY.md` : reproduction fidèle
 * de la règle de `drift-decide.decide()` (routes, API, plugins, fichiers
 * d'écran = revue ; sinon bump automatique). La décision opposable reste celle
 * du job `drift` au moment du bump.
 *
 * @param {object} summary
 * @returns {{ decision: 'mechanical' | 'decision', reasons: string[], blockers: string[] }}
 */
function classify(summary) {
	const blockers = [];
	const { routes, api, plugins, files } = summary;
	if (
		routes.added.length + routes.removed.length + routes.renamed.length + routes.changed.length >
		0
	) {
		blockers.push('Routes ajoutées, retirées, renommées ou modifiées');
	}
	if (api.added.length + api.removed.length + api.changed.length > 0) {
		blockers.push('Membres API ajoutés, retirés ou modifiés');
	}
	if (
		plugins.added.length +
			plugins.removed.length +
			plugins.renamed.length +
			plugins.changed.length >
		0
	) {
		blockers.push('Plugins client modifiés');
	}
	if (files.screens.length > 0) {
		blockers.push(`${files.screens.length} fichier(s) d’écran implémenté touché(s)`);
	}
	return {
		decision: blockers.length > 0 ? 'decision' : 'mechanical',
		reasons:
			blockers.length > 0
				? blockers
				: [
						'Aucune route, aucun membre API, aucun plugin client et aucun fichier d’écran implémenté n’a bougé : bump automatique possible.'
					],
		blockers
	};
}

/* ------------------------------------------------------------------ issue */

/**
 * Corps de l'issue : lisible sans ouvrir le dépôt, avec le delta et la suite.
 *
 * @param {object} params
 * @param {object} params.release
 * @param {object} params.pin `version.json.reference`
 * @param {string} params.pinVersion version de référence effectivement comparée
 * @param {object} params.delta
 * @param {boolean} [params.simulated]
 * @returns {string}
 */
export function buildIssueBody({ release, pin, pinVersion, delta, simulated = false }) {
	const declared = pin.version ?? '?';
	const compared = pinVersion ?? declared;
	const lines = [];
	lines.push(
		'## Nouvelle release `jellyfin-web`',
		'',
		`- Version publiée : \`${release.tag}\` (${release.version})`,
		`- Date de publication : ${release.date || 'inconnue'}`,
		`- Notes de release : ${release.notesUrl || release.tag}`,
		`- Notre pin : \`${String(pin.commit ?? '').slice(0, 7)}\`` +
			` — référence ${compared === declared ? 'déclarée' : 'comparée (simulée)'} \`${compared}\`` +
			`${compared === declared ? '' : ` (version.json dit \`${declared}\`)`} (${pin.date ?? '?'})`,
		''
	);
	if (simulated) {
		lines.push(
			'> Mode simulation : aucune release de ce nom n’est vérifiée sur GitHub. Le tag n’existe pas,',
			'> donc le delta n’est pas mesurable — cette issue sert à prouver la détection.',
			''
		);
	}

	lines.push('### Delta mesuré (pin → release)', '');
	if (delta?.kind === 'unavailable') {
		lines.push(`- **Delta non mesurable** : ${delta.reason}`, '');
	} else {
		lines.push(`- Commits : ${delta.commits}`);
		lines.push(
			`- Fichiers : ${delta.files.total}` +
				` (écrans ${delta.files.byPriority?.screen ?? 0}, autre code ${delta.files.byPriority?.code ?? 0},` +
				` bruit ${delta.files.byPriority?.noise ?? 0})` +
				(delta.files.truncated ? ' — liste tronquée à 300 fichiers par GitHub' : '')
		);
		lines.push(
			`- Statuts : ${
				Object.entries(delta.files.byStatus ?? {})
					.filter(([, count]) => count > 0)
					.map(([status, count]) => `${status} ${count}`)
					.join(', ') || 'aucun'
			}`
		);
		if (delta.categories) {
			const { routes, api, locales, plugins } = delta.categories;
			lines.push(
				`- Routes : ${routes.added.length} ajoutée(s), ${routes.removed.length} retirée(s),` +
					` ${routes.renamed.length} renommée(s), ${routes.changed.length} modifiée(s)`
			);
			lines.push(
				`- API : ${api.added.length} membre(s) ajouté(s), ${api.removed.length} retiré(s),` +
					` ${api.changed.length} modifié(s)`
			);
			lines.push(
				`- Locales : ${locales.added.length} ajoutée(s), ${locales.removed.length} retirée(s)`
			);
			lines.push(
				`- Plugins : ${plugins.added.length + plugins.removed.length + plugins.renamed.length + plugins.changed.length} changement(s)`
			);
		} else {
			lines.push(
				'- Routes, API, locales et plugins : non mesurés (delta depuis l’API Compare) ;',
				'  le rapport complet est produit par le job `drift` (`parity/drift-report.md`).'
			);
		}
		if (delta.status === 'diverged') {
			lines.push(
				'',
				`_Le pin et la release ont divergé (\`ahead_by ${delta.aheadBy}\`, \`behind_by ${delta.behindBy}\`) :` +
					' le delta ci-dessus décrit les commits que porte la release et que le pin n’a pas,' +
					' il ne dit rien de ce que le pin a en plus — la mesure complète vient du job `drift`._'
			);
		}
		lines.push('');
	}

	lines.push('### Ce que dit la politique', '');
	if (delta?.classification) {
		lines.push(
			`- Classification indicative (\`docs/COMPATIBILITY.md\`) : **${
				delta.classification.decision === 'mechanical'
					? 'bump automatique possible'
					: 'revue obligatoire'
			}**`
		);
		for (const reason of delta.classification.reasons) lines.push(`  - ${reason}`);
	} else {
		lines.push(
			'- Classification non calculée : le job `drift` la produira quand il mesurera le pin contre cette release.'
		);
	}
	lines.push(
		'- Le pin ne bouge jamais sans les portes (`parity`, `routes`, `api`, `drop-in`).',
		''
	);

	lines.push('### Boucle complète', '');
	lines.push(
		'1. **Release détectée** (ce job) → cette issue, une par version, mise à jour à chaque run.',
		'2. **Bump** : le job `drift` mesure pin → release et ouvre une PR `chore(parity): bump reference …`',
		'   si la dérive est mécanique, sinon une issue `[drift]` de décision.',
		'3. **Portes** : `bun run test`, `bun run check`, `bun run build`, `parity-freshness`,',
		'   `compatibility.mjs --check`, puis la matrice (`qa/parity`, contrat API, drop-in).',
		'4. **Tag** `v<notre_version>` sur `main` après merge, cohérent avec `version.json`.',
		'5. **Release** de `sveltefin-web` ; la matrice de `docs/COMPATIBILITY.md` est régénérée.',
		''
	);

	lines.push(
		'### Pour clore cette issue',
		'',
		'- Soit le pin a été avancé sur cette release (PR de bump mergée) : la fermer en citant la PR.',
		'- Soit la release est volontairement ignorée : le dire ici et la fermer (un run ultérieur ne la',
		'  rouvrira pas — la déduplication cherche les issues ouvertes **et** fermées de ce titre).',
		'',
		`_Ouverte par \`scripts/release-watch.mjs\`, titre stable \`${issueTitle(release)}\`._`
	);
	return lines.join('\n');
}

/**
 * Cherche l'issue existante pour ce titre (toutes états, PR exclues).
 *
 * @param {object} params
 * @param {Function} params.request
 * @param {string} params.repo
 * @param {string} params.title
 * @returns {Promise<{ number: number, state: string, url: string } | null>}
 */
export async function findExistingIssue({ request, repo, title }) {
	const issues = await request(`/repos/${repo}/issues?state=all&per_page=100`);
	if (!Array.isArray(issues)) return null;
	const match = issues.find((issue) => issue && !issue.pull_request && issue.title === title);
	if (!match) return null;
	return { number: match.number, state: match.state, url: match.html_url ?? '' };
}

/* --------------------------------------------------------------------- CLI */

/**
 * @param {object} deps
 * @param {(input: string, init?: object) => Promise<object>} [deps.fetchImpl]
 * @param {string} [deps.token]
 * @param {(line: string) => void} [deps.log]
 * @param {(line: string) => void} [deps.warn]
 * @returns {Promise<number>}
 */
export async function main(argv = process.argv.slice(2), deps = {}) {
	const args = parseArgs(argv);
	if (args.help) {
		usage();
		return EXIT.none;
	}
	const log = deps.log ?? ((line) => console.log(line));
	const warn = deps.warn ?? ((line) => console.warn(line));
	const root = args.root ? resolve(String(args.root)) : REPO_ROOT;
	const outDir = args.out ? resolve(root, String(args.out)) : join(root, DEFAULT_OUT);
	const api = String(args.api ?? process.env.GITHUB_API_URL ?? DEFAULT_API).replace(/\/$/, '');
	const repo = String(args.repo ?? DEFAULT_REPO);
	const token = deps.token ?? process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN ?? '';
	const dryRun = args['dry-run'] === true;
	const simulatedTag =
		typeof args['simulate-release'] === 'string' ? args['simulate-release'] : null;

	const versionInfo = readVersion(root);
	const pin = versionInfo.reference ?? {};
	if (args['pin-version'] && !parseSemver(String(args['pin-version']))) {
		throw new Error(`--pin-version non semver : ${args['pin-version']}`);
	}
	const pinVersion = String(args['pin-version'] ?? pin.version ?? '');
	const request = createClient({ api, token, fetchImpl: deps.fetchImpl });

	// Mode « cible de la dérive » : le job `drift` a besoin du tag de la dernière
	// release publiée comme ref de comparaison (`--master <tag>`). Sortie
	// machine-lisible — le tag seul sur stdout, tout le reste sur stderr.
	if (args['latest-tag']) {
		if (simulatedTag) {
			throw new Error('--latest-tag et --simulate-release sont exclusifs');
		}
		const releases = await collectReleases({ request, repo });
		const latest = latestRelease(releases);
		if (!latest) {
			warn(`release-watch: aucune release publiée sur ${repo}`);
			return EXIT.error;
		}
		process.stdout.write(`${latest.tag}\n`);
		return EXIT.none;
	}

	log(
		`release-watch: pin ${String(pin.commit ?? '').slice(0, 7)} (référence ${pinVersion}, ${pin.date ?? '?'})`
	);

	let releases;
	let simulated = false;
	if (simulatedTag) {
		simulated = true;
		const parsed = parseSemver(simulatedTag);
		if (!parsed) throw new Error(`--simulate-release non semver : ${simulatedTag}`);
		const tag = /^v/i.test(simulatedTag) ? simulatedTag : `v${simulatedTag}`;
		releases = [
			{
				tag_name: tag,
				name: `Simulation ${tag}`,
				published_at: new Date().toISOString(),
				html_url: `https://github.com/${repo}/releases/tag/${tag}`,
				body: '',
				draft: false,
				prerelease: false
			}
		];
		log(`release-watch: simulation — release ${tag} injectée, aucune requête Releases`);
	} else {
		releases = await collectReleases({ request, repo });
		log(`release-watch: ${releases.length} release(s) lues sur ${repo}`);
	}

	const { release, newest, considered } = pickNewerRelease(releases, pinVersion);
	if (!release) {
		if (simulated) {
			log(
				`release-watch: simulate ${simulatedTag} — pas de détection : ${formatSemver(parseSemver(simulatedTag))} ` +
					`n’est pas plus récent que la référence ${pinVersion}.`
			);
			log(
				'  Pour exercer la détection sur l’état visé (pin réaligné sur v12.4), relancer avec --pin-version 12.4.0.'
			);
		} else {
			log(
				`release-watch: pin à jour — dernière release ${newest ? `${newest.tag} (${newest.version})` : 'aucune'}, ` +
					`référence ${pinVersion} (${considered} release(s) publiée(s) comparée(s)).`
			);
		}
		mkdirSync(outDir, { recursive: true });
		writeJson(join(outDir, 'decision.json'), {
			action: 'none',
			pin,
			pinVersion,
			newest: newest?.tag ?? null,
			considered,
			simulated
		});
		writeFileSync(
			join(outDir, 'summary.md'),
			[
				'### release-watch : aucune action',
				'',
				`- Pin \`${String(pin.commit ?? '').slice(0, 7)}\`, référence \`${pinVersion}\` (${pin.date ?? '?'})`,
				`- Dernière release publiée : ${newest ? `\`${newest.tag}\` (${newest.date})` : 'aucune'}`,
				`- ${considered} release(s) publiée(s) comparée(s), aucune plus récente que le pin.`,
				''
			].join('\n')
		);
		return EXIT.none;
	}

	const title = issueTitle(release);
	const delta = simulated
		? {
				kind: 'unavailable',
				reason: 'release simulée : le tag n’existe pas sur GitHub, aucun commit à comparer'
			}
		: await measureDelta({ request, repo, pin, release, root, log, warn });
	const body = buildIssueBody({ release, pin, pinVersion, delta, simulated });
	const decision = { action: 'issue', title, release, pin, pinVersion, delta, simulated };
	mkdirSync(outDir, { recursive: true });
	writeFileSync(join(outDir, 'issue-body.md'), `${body}\n`);

	log(
		`release-watch: release ${release.tag} (${release.version}, ${release.date}) > référence ${pinVersion}`
	);
	log(
		`  delta : ${
			delta.kind === 'unavailable'
				? `non mesurable (${delta.reason})`
				: `${delta.commits} commit(s), ${delta.files.total} fichier(s), source ${delta.kind}`
		}`
	);
	if (delta.classification) {
		log(
			`  politique : ${delta.classification.decision === 'mechanical' ? 'bump automatique possible' : 'revue obligatoire'}`
		);
	}
	if (dryRun) {
		// Le corps ci-dessous est exactement ce que le run réel publierait.
		log('');
		log(body);
		log('');
	}

	const existing = await findExistingIssue({ request, repo, title });
	let exitCode = EXIT.published;

	if (existing && existing.state !== 'open') {
		log(
			`  issue #${existing.number} déjà fermée pour cette version : rien à rouvrir (${existing.url})`
		);
		decision.action = 'none';
		decision.existing = existing;
		exitCode = EXIT.none;
	} else if (dryRun) {
		if (existing) log(`  dry-run : mettrait à jour l’issue #${existing.number} « ${title} »`);
		else log(`  dry-run : créerait l’issue « ${title} » (label ${ISSUE_LABEL})`);
		log('  dry-run : aucune écriture GitHub, aucun fichier modifié hors artefacts');
		decision.action = existing ? 'would-update' : 'would-create';
		decision.existing = existing ?? null;
		exitCode = EXIT.none;
	} else {
		if (!token) {
			throw new Error(
				'écriture refusée : GITHUB_TOKEN (ou GH_TOKEN) requis pour créer/mettre à jour l’issue'
			);
		}
		if (existing) {
			const updated = await request(`/repos/${repo}/issues/${existing.number}`, {
				method: 'PATCH',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ title, body })
			});
			log(`  issue #${existing.number} mise à jour : ${updated?.html_url ?? existing.url}`);
			decision.action = 'updated';
			decision.existing = existing;
		} else {
			const created = await request(`/repos/${repo}/issues`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ title, body, labels: [ISSUE_LABEL] })
			});
			log(`  issue créée : ${created?.html_url ?? `#${created?.number ?? '?'}`}`);
			decision.action = 'created';
			decision.issue = { number: created?.number ?? null, url: created?.html_url ?? '' };
		}
	}

	writeJson(join(outDir, 'decision.json'), decision);
	writeFileSync(join(outDir, 'summary.md'), renderSummary(decision, delta));
	return exitCode;
}

/**
 * @param {object} params
 * @param {Function} params.request
 * @param {string} params.repo
 * @param {object} params.pin
 * @param {object} params.release
 * @param {string} params.root
 * @param {(line: string) => void} params.log
 * @param {(line: string) => void} params.warn
 * @returns {Promise<object>}
 */
async function measureDelta({ request, repo, pin, release, root, log, warn }) {
	const cacheDir = join(root, '.cache/jellyfin-web');
	const versionInfo = readVersion(root);
	if (existsSync(join(cacheDir, '.git'))) {
		try {
			const delta = cloneDelta({
				cacheDir,
				pin: pin.commit,
				tag: release.tag,
				versionInfo,
				root
			});
			log(`  delta mesuré sur le clone de référence (${release.tag})`);
			return delta;
		} catch (error) {
			warn(
				`clone de référence inutilisable pour ${release.tag} (${firstLine(error)}) ; ` +
					'repli sur l’API Compare'
			);
		}
	}

	try {
		const compare = await request(
			`/repos/${repo}/compare/${pin.commit}...${encodeURIComponent(release.tag)}`
		);
		return compareDelta(compare);
	} catch (error) {
		const reason = firstLine(error);
		warn(`delta non mesurable : ${reason}`);
		return { kind: 'unavailable', reason };
	}
}

/**
 * Résumé Markdown pour `$GITHUB_STEP_SUMMARY`.
 *
 * @param {object} decision
 * @param {object} delta
 * @returns {string}
 */
export function renderSummary(decision, delta) {
	const { release, pin, pinVersion } = decision;
	const action = {
		created: 'issue créée',
		updated: 'issue mise à jour',
		'would-create': 'issue à créer (dry-run)',
		'would-update': 'issue à mettre à jour (dry-run)',
		none: 'aucune action'
	}[decision.action ?? 'none'];
	const lines = [
		`### release-watch : ${action}`,
		'',
		`- Release : \`${release.tag}\` (${release.version}, ${release.date}) — ${release.notesUrl}`,
		`- Pin : \`${String(pin.commit ?? '').slice(0, 7)}\`, référence \`${pinVersion}\` (${pin.date ?? '?'})`,
		`- Titre : \`${decision.title}\``,
		`- Delta : ${
			delta?.kind === 'unavailable'
				? `non mesurable (${delta.reason})`
				: `${delta.commits} commit(s), ${delta.files.total} fichier(s), source ${delta.kind}`
		}`,
		...(decision.issue?.url ? [`- Issue : ${decision.issue.url}`] : []),
		...(decision.existing?.url ? [`- Issue existante : ${decision.existing.url}`] : []),
		''
	];
	return lines.join('\n');
}

/**
 * @param {string} file
 * @param {object} value
 */
function writeJson(file, value) {
	writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

/**
 * @param {unknown} value
 * @returns {string}
 */
function firstLine(value) {
	const text = String(value?.message ?? value ?? '');
	return text.trim().split('\n').find(Boolean) ?? text;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
	main()
		.then((code) => {
			process.exitCode = code;
		})
		.catch((error) => {
			console.error(`release-watch: ${firstLine(error)}`);
			process.exitCode = EXIT.error;
		});
}

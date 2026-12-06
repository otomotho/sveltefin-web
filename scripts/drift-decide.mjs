#!/usr/bin/env node
// Décision de bump de la référence (issue #198).
//
// Lit `parity/drift.json` (produit par `scripts/parity-drift.mjs`) et applique la
// politique éditoriale de `docs/COMPATIBILITY.md`. Trois issues possibles :
//
//   none        master est au niveau du pin : ne rien faire ;
//   mechanical  aucune route, aucun membre API, aucun plugin ni fichier d'écran
//               que nous implémentons n'a bougé → bump automatique ;
//   decision    au moins un de ces éléments a bougé → issue de revue, jamais de PR.
//
// Le script ne publie rien lui-même : il écrit les corps de PR/issue, le titre et
// la décision dans un dossier (`.drift/` par défaut), puis sort avec un code
// distinct. Le workflow `drift.yml` se contente de dispatcher sur ce code.
//
// Usage :
//   node scripts/drift-decide.mjs                     # mesure + décision
//   node scripts/drift-decide.mjs --apply             # mécanique : bump + artefacts
//   node scripts/drift-decide.mjs --out .drift        # dossier des corps/titres
//   node --test scripts/drift-decide.test.mjs
//
// Codes de sortie : 0 = rien à faire, 10 = bump mécanique, 20 = décision requise,
// 1 = erreur (aucune issue ne doit être publiée sur un code 1).

import {
	copyFileSync,
	existsSync,
	mkdirSync,
	readFileSync,
	rmSync,
	writeFileSync
} from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { readLocaleFiles } from './generate-i18n.mjs';
import { ensureReference, REPO_ROOT } from './parity-inventory.mjs';
import { formatVersionJson, readVersion } from './version.mjs';

export const DECISION = { none: 'none', mechanical: 'mechanical', decision: 'decision' };

export const EXIT = {
	[DECISION.none]: 0,
	[DECISION.mechanical]: 10,
	[DECISION.decision]: 20,
	error: 1
};

/** Branche stable : la déduplication d'une PR passe par ce nom. */
export const PR_BRANCH = 'chore/parity-drift';

/**
 * Titre stable de l'issue de décision. La déduplication compare ce titre exact
 * (`drift` y figure explicitement, comme demandé par #198).
 */
export const ISSUE_TITLE = '[drift] Décision requise : la référence jellyfin-web a bougé';

/** Titre de PR stable en préfixe (`chore(parity): bump reference …`). */
export function prTitle(pin = {}, master = {}) {
	const from = pin.short ?? '?';
	const to = master.short ?? '?';
	return `chore(parity): bump reference jellyfin-web@${from} → ${to}`;
}

/* ------------------------------------------------------------- décision pure */

/**
 * @param {unknown} value
 * @returns {unknown[]}
 */
function list(value) {
	return Array.isArray(value) ? value : [];
}

/**
 * @param {number} count
 * @param {string} singular
 * @param {string} [pluralForm]
 * @returns {string}
 */
function plural(count, singular, pluralForm = `${singular}s`) {
	return `${count} ${count > 1 ? pluralForm : singular}`;
}

/**
 * Accorde un participe/qualificatif selon le compte (`touché` / `touchés`).
 *
 * @param {number} count
 * @param {string} singular
 * @param {string} [pluralForm]
 * @returns {string}
 */
function agreed(count, singular, pluralForm = `${singular}s`) {
	return count > 1 ? pluralForm : singular;
}

/**
 * Résume une dérive mesurée, sans décider.
 *
 * @param {object} drift contenu de `parity/drift.json`
 * @returns {object}
 */
export function summarizeDrift(drift) {
	const reference = drift?.reference ?? {};
	const categories = drift?.categories ?? {};
	const routes = categories.routes ?? {};
	const api = categories.api ?? {};
	const locales = categories.locales ?? {};
	const plugins = categories.plugins ?? {};
	const files = categories.files ?? {};
	const entries = list(files.entries);
	const screens = entries.filter((entry) => entry.priority === 'screen');
	const code = entries.filter((entry) => entry.priority === 'code');
	const noise = entries.filter((entry) => entry.priority === 'noise');

	return {
		pin: reference.pin ?? {},
		master: reference.master ?? {},
		commits: Number(reference.commits ?? list(drift?.commits).length ?? 0),
		routes: {
			added: list(routes.added),
			removed: list(routes.removed),
			renamed: list(routes.renamed),
			changed: list(routes.changed),
			pinned: Number(routes.pinned ?? 0),
			master: Number(routes.master ?? 0)
		},
		api: {
			added: list(api.added),
			removed: list(api.removed),
			changed: list(api.changed),
			usedByUs: list(api.usedByUs),
			pinned: Number(api.pinned ?? 0),
			master: Number(api.master ?? 0)
		},
		plugins: {
			added: list(plugins.added),
			removed: list(plugins.removed),
			renamed: list(plugins.renamed),
			changed: list(plugins.changed),
			pinned: Number(plugins.pinned ?? 0),
			master: Number(plugins.master ?? 0)
		},
		locales: {
			added: list(locales.added),
			removed: list(locales.removed),
			pinned: Number(locales.pinned ?? 0),
			master: Number(locales.master ?? 0)
		},
		files: {
			total: Number(files.total ?? entries.length),
			byStatus: files.byStatus ?? {},
			byPriority: files.byPriority ?? { screen: screens.length, code: code.length, noise: noise.length },
			screens,
			code,
			noise
		}
	};
}

/**
 * Applique la politique de `docs/COMPATIBILITY.md`.
 *
 * Lecture retenue (celle de #198, volontairement conservatrice) : un changement
 * de **plugin client** demande une revue au même titre qu'une route ou un membre
 * API. La ligne « changements de plugins client → bump automatique » du tableau
 * parle d'un accord de *inventaire* (la parité se mesure) ; un plugin ajouté,
 * retiré, renommé ou modifié change ce que le client charge, donc la décision
 * revient à un humain. En cas de doute, on ne bumpe pas.
 *
 * @param {object} drift contenu de `parity/drift.json`
 * @returns {{ decision: string, reasons: string[], blockers: object[], notes: string[], summary: object }}
 */
export function decide(drift) {
	const summary = summarizeDrift(drift);
	const { pin, master, commits } = summary;

	if (commits === 0 || (pin.commit && pin.commit === master.commit)) {
		return {
			decision: DECISION.none,
			reasons: ['master est au niveau du pin : rien n’a bougé.'],
			blockers: [],
			notes: [],
			summary
		};
	}

	const blockers = [];
	const notes = [];

	const { routes } = summary;
	if (routes.added.length > 0 || routes.removed.length > 0 || routes.renamed.length > 0) {
		const entries = [
			...routes.added.map((route) => `ajoutée : \`${route.path}\``),
			...routes.removed.map((route) => `retirée : \`${route.path}\``),
			...routes.renamed.map((rename) => `renommée : \`${rename.from}\` → \`${rename.to}\``)
		];
		blockers.push({
			category: 'routes',
			title: 'Routes',
			summary: `${plural(entries.length, 'route')} ${agreed(
				entries.length,
				'ajoutée ou retirée',
				'ajoutées ou retirées'
			)}`,
			entries,
			action:
				'Mettre à jour `src/lib/router/routes.manifest.json` et `src/lib/router/routes.ts` (`node scripts/generate-routes.mjs`), implémenter ou retirer l’écran, puis rejouer la matrice (`qa/parity/routes.mjs`).'
		});
	}
	if (routes.changed.length > 0) {
		blockers.push({
			category: 'routes',
			title: 'Routes',
			summary: `${plural(routes.changed.length, 'route')} dont la page ou le contrôleur change`,
			entries: routes.changed.map(
				(route) => `\`${route.path}\` : ${route.pin.join(', ')} → ${route.master.join(', ')}`
			),
			action:
				'Vérifier que l’écran servi correspond toujours (même page, même contrôleur) avant de toucher au manifeste.'
		});
	}

	if (summary.api.added.length > 0 || summary.api.removed.length > 0) {
		const usage = new Map(summary.api.usedByUs.map((entry) => [entry.name, entry.references ?? 0]));
		const entries = [
			...summary.api.added.map((member) => `ajouté : \`${member.name}\` (${member.kind})`),
			...summary.api.removed.map(
				(member) =>
					`retiré : \`${member.name}\` (${member.kind}) — ${plural(
						usage.get(member.name) ?? 0,
						'référence'
					)} chez nous`
			)
		];
		blockers.push({
			category: 'api',
			title: 'Membres API',
			summary: `${plural(entries.length, 'membre')} ${agreed(
				entries.length,
				'ajouté ou retiré',
				'ajoutés ou retirés'
			)}`,
			entries,
			action:
				'Remplacer les appels aux membres retirés, mettre à jour `parity/api.json` et `parity/api-catalog.json`, puis `node scripts/api-report.mjs`. Un membre ajouté n’entre au contrat que s’il est consommé.'
		});
	}
	if (summary.api.changed.length > 0) {
		blockers.push({
			category: 'api',
			title: 'Membres API',
			summary: `${plural(summary.api.changed.length, 'membre')} dont la forme change`,
			entries: summary.api.changed.map(
				(member) => `\`${member.name}\` : ${member.pin} → ${member.master}`
			),
			action: 'Adapter le contrat et le code appelant à la nouvelle forme, puis régénérer `parity/api-report.md`.'
		});
	}

	const { plugins } = summary;
	if (
		plugins.added.length > 0 ||
		plugins.removed.length > 0 ||
		plugins.renamed.length > 0 ||
		plugins.changed.length > 0
	) {
		blockers.push({
			category: 'plugins',
			title: 'Plugins client',
			summary: `${plural(
				plugins.added.length + plugins.removed.length + plugins.renamed.length + plugins.changed.length,
				'changement'
			)} dans \`config.json.plugins\``,
			entries: [
				...plugins.added.map((plugin) => `ajouté : \`${plugin.id}\` (${plugin.type}, \`${plugin.folder}\`)`),
				...plugins.removed.map((plugin) => `retiré : \`${plugin.id}\` (${plugin.type}, \`${plugin.folder}\`)`),
				...plugins.renamed.map((rename) => `renommé : \`${rename.from}\` → \`${rename.to}\``),
				...plugins.changed.map(
					(change) =>
						`modifié : \`${change.id}\` (${Object.keys(change.changes ?? {}).join(', ')})`
				)
			],
			action:
				'Vérifier le chargement client du plugin (dossier, type, source) et le compte affiché dans `PARITY.md`, puis `node scripts/parity-inventory.mjs`.'
		});
	}

	const { screens } = summary.files;
	if (screens.length > 0) {
		blockers.push({
			category: 'screens',
			title: 'Fichiers d’écrans implémentés',
			summary: `${plural(screens.length, 'fichier')} ${agreed(
				screens.length,
				'touché',
				'touchés'
			)} (${areaSummary(screens)})`,
			entries: screens.map(
				(entry) => `\`${entry.status}\` \`${entry.path}\` (${entry.area})`
			),
			action:
				'Reproduire le changement sur l’écran correspondant, comparer à la référence, et ne mettre à jour la baseline visuelle que si le changement est intentionnel.'
		});
	}

	if (summary.locales.added.length > 0 || summary.locales.removed.length > 0) {
		notes.push(
			`Locales : ${[
				...summary.locales.added.map((locale) => `+${locale}`),
				...summary.locales.removed.map((locale) => `-${locale}`)
			].join(', ')} — regénérées par le bump (traductions, pas de décision).`
		);
	}
	if (summary.files.code.length > 0) {
		notes.push(
			`${plural(summary.files.code.length, 'fichier')} de code hors écran (utilisé comme indicateur, pas comme blocage).`
		);
	}
	if (summary.files.noise.length > 0) {
		notes.push(
			`${plural(summary.files.noise.length, 'fichier')} de bruit (docs, CI, tests, dépendances).`
		);
	}

	if (blockers.length > 0) {
		return {
			decision: DECISION.decision,
			reasons: blockers.map((blocker) => `${blocker.title} : ${blocker.summary}`),
			blockers,
			notes,
			summary
		};
	}

	// Politique « on épingle les releases » (docs/COMPATIBILITY.md) : un bump
	// automatique n'a le droit d'épingler qu'une release **publiée**. Un commit de
	// master jamais tagué n'est pas une version : l'épingler annoncerait une
	// version qui n'existe pas chez l'amont (c'est arrivé avec 13.0.0 face à la
	// dernière release v12.4). Échec fermé : `release` absent ou faux ⇒ pas de bump.
	if (summary.master.release !== true) {
		return {
			decision: DECISION.none,
			reasons: [
				`Cible \`${master.ref ?? master.short ?? '?'}\` non publiée : aucune release ne la tague. ` +
					'Master est un canal de veille ; seul un tag de release peut être épinglé automatiquement.',
				'La veille des releases ouvre une issue dès qu’une version est publiée : c’est là que le bump se décide.'
			],
			blockers: [],
			notes,
			summary
		};
	}

	return {
		decision: DECISION.mechanical,
		reasons: [
			'Aucune route, aucun membre API, aucun plugin client et aucun fichier d’écran implémenté n’a bougé : le pin peut avancer sans revue.'
		],
		blockers: [],
		notes,
		summary
	};
}

/**
 * @param {{ path: string, area: string }[]} entries
 * @returns {string}
 */
function areaSummary(entries) {
	const areas = [...new Set(entries.map((entry) => entry.area))].sort();
	return areas.join(', ');
}

/* ------------------------------------------------------------------- rendus */

/**
 * @param {object} params
 * @param {ReturnType<typeof decide>} params.decision
 * @param {string} params.report rapport de dérive (Markdown) mesuré avant le bump
 * @returns {string}
 */
export function renderPrBody({ decision, report }) {
	const { summary } = decision;
	const { pin, master, files } = summary;
	const lines = [];

	lines.push(
		'## Décision : bump mécanique',
		'',
		`\`docs/COMPATIBILITY.md\` : ${decision.reasons[0]}`,
		'',
		`- Pin : \`${pin.short}\` (${pin.date}, amont \`${pin.version ?? '?'}\`)`,
		`- Cible : \`${master.ref ?? 'origin/master'}\` → \`${master.short}\` (${master.date}, amont \`${master.version ?? '?'}\`)`,
		`- Commits entre les deux : ${summary.commits}`,
		`- Fichiers : ${files.total} (écrans ${files.screens.length}, autre code ${files.code.length}, bruit ${files.noise.length})`,
		''
	);

	lines.push(
		'### Pourquoi aucune revue n’est nécessaire',
		'',
		'- Routes : aucun ajout, retrait, renommage ni changement de page/contrôleur',
		'- Membres API : aucune entrée ajoutée, retirée ou modifiée',
		'- Plugins client : aucun changement de `config.json.plugins`',
		'- Écrans que nous implémentons : aucun fichier touché',
		''
	);

	for (const note of decision.notes) lines.push(`- ${note}`);
	if (decision.notes.length > 0) lines.push('');

	lines.push(
		'### Ce que fait cette PR',
		'',
		`- \`version.json\` : \`reference\` → \`${master.commit}\` (amont \`${master.version ?? '?'}\`, date \`${master.date}\`)`,
		'- `src/lib/router/routes.manifest.json` : champ `reference` aligné sur le nouveau pin',
		'- artefacts régénérés : `PARITY.md`, `parity/*.json`, catalogues `src/strings/*.json`,',
		'  `src/lib/i18n/locales.generated.ts`, `src/lib/router/routes.ts`, `parity/drift.{json,md}`,',
		'  matrice de compatibilité',
		'',
		'Le rapport ci-dessous est celui mesuré **avant** le bump : après le bump, `parity/drift.json`',
		'redevient vide (pin = master), ce qui est le résultat attendu.',
		'',
		'### Portes',
		'',
		'- `bun run test`, `bun run check`, `bun run build`',
		'- `node scripts/parity-freshness.mjs` (avant **et** après le bump)',
		'- `node scripts/compatibility.mjs --check`',
		'',
		'---',
		'',
		'### Rapport de dérive (avant bump)',
		'',
		'<details>',
		'<summary>parity/drift-report.md</summary>',
		'',
		report.trim(),
		'',
		'</details>',
		'',
		`_Mesuré par \`node scripts/parity-drift.mjs\`, décidé par \`node scripts/drift-decide.mjs\` (` +
			'politique : `docs/COMPATIBILITY.md`)._'
	);

	return lines.join('\n');
}

/**
 * @param {object} params
 * @param {ReturnType<typeof decide>} params.decision
 * @param {string} params.report
 * @returns {string}
 */
export function renderIssueBody({ decision, report }) {
	const { summary } = decision;
	const { pin, master, files } = summary;
	const lines = [];

	lines.push(
		'## Décision requise',
		'',
		'La politique de `docs/COMPATIBILITY.md` interdit le bump automatique sur un changement',
		'fonctionnel : ce job a mesuré la dérive et n’ouvre **pas** de PR. La décision revient à un humain.',
		'',
		`- Pin : \`${pin.short}\` (${pin.date}, amont \`${pin.version ?? '?'}\`)`,
		`- Cible : \`${master.ref ?? 'origin/master'}\` → \`${master.short}\` (${master.date}, amont \`${master.version ?? '?'}\`)`,
		`- Commits entre les deux : ${summary.commits}`,
		`- Fichiers : ${files.total} (écrans ${files.screens.length}, autre code ${files.code.length}, bruit ${files.noise.length})`,
		''
	);

	lines.push('### Ce qui bloque le bump automatique', '');
	for (const blocker of decision.blockers) {
		lines.push(`#### ${blocker.title} — ${blocker.summary}`, '');
		for (const entry of blocker.entries.slice(0, 50)) lines.push(`- ${entry}`);
		if (blocker.entries.length > 50) {
			lines.push(`- … ${blocker.entries.length - 50} entrée(s) de plus dans le rapport`);
		}
		lines.push('');
	}

	lines.push('### Proposition d’action', '');
	decision.blockers.forEach((blocker, index) => {
		lines.push(`${index + 1}. **${blocker.title}** : ${blocker.action}`);
	});
	lines.push(
		`${decision.blockers.length + 1}. Une fois la dérive traitée (ou assumée dans un ADR), mettre à jour`,
		'   `version.json.reference` et régénérer les artefacts, ou relancer le job `drift` quand la',
		'   dérive redevenue purement mécanique.',
		'',
		'### Comment on en sort',
		'',
		'- Si le changement doit être suivi : l’implémenter, puis avancer le pin (PR manuelle ou prochain run mécanique).',
		'- Si la divergence est assumée : la documenter dans un ADR et dans `parity/routes-report.md` ou `parity/api-report.md`.',
		'- Le pin ne bouge **jamais** sans que les portes (`parity`, `routes`, `api`, `drop-in`) passent.',
		''
	);

	if (decision.notes.length > 0) {
		lines.push('### Autres changements (non bloquants)', '');
		for (const note of decision.notes) lines.push(`- ${note}`);
		lines.push('');
	}

	lines.push(
		'---',
		'',
		'### Rapport de dérive',
		'',
		'<details>',
		'<summary>parity/drift-report.md</summary>',
		'',
		report.trim(),
		'',
		'</details>',
		'',
		`_Mesuré par \`node scripts/parity-drift.mjs\` puis décidé par \`node scripts/drift-decide.mjs\`._`
	);

	return lines.join('\n');
}

/* ------------------------------------------------------------ bump mécanique */

/**
 * Nouveau `version.json` : seule la référence change (la version du projet est
 * décidée par la release, jamais par un bump de parité).
 *
 * @param {import('./version.mjs').VersionInfo} info
 * @param {{ commit: string, version: string, date: string }} master
 * @returns {import('./version.mjs').VersionInfo}
 */
export function bumpVersion(info, master) {
	if (!master?.commit || !master?.version || !master?.date) {
		throw new Error('référence master incomplète : commit, version et date sont requis');
	}
	return {
		...info,
		reference: {
			...info.reference,
			version: master.version,
			commit: master.commit,
			date: master.date
		}
	};
}

/**
 * Aligne les catalogues `src/strings/*.json` sur la référence : ajoute les
 * locales nouvelles, remplace celles qui ont changé, retire celles qui ont
 * disparu. C'est ce que la porte `parity-freshness` exige après un bump.
 *
 * @param {{ root?: string, referenceDir: string }} params
 * @returns {{ written: number, removed: string[] }}
 */
export function syncLocaleCatalogs({ root = REPO_ROOT, referenceDir }) {
	const referenceStrings = join(referenceDir, 'src/strings');
	const localStrings = join(root, 'src/strings');
	const referenceFiles = readLocaleFiles(referenceStrings);
	mkdirSync(localStrings, { recursive: true });
	const localFiles = readLocaleFiles(localStrings);

	let written = 0;
	for (const file of referenceFiles) {
		const source = join(referenceStrings, `${file}.json`);
		const destination = join(localStrings, `${file}.json`);
		const current = existsSync(destination) ? readFileSync(destination, 'utf8') : null;
		if (current === readFileSync(source, 'utf8')) continue;
		copyFileSync(source, destination);
		written += 1;
	}

	const removed = localFiles.filter((file) => !referenceFiles.includes(file));
	for (const file of removed) rmSync(join(localStrings, `${file}.json`), { force: true });

	return { written, removed };
}

/**
 * Applique le bump mécanique : clone de référence au nouveau commit, puis
 * `version.json`, pin du manifeste de routes et catalogues de locales.
 *
 * @param {object} params
 * @param {object} params.drift
 * @param {string} [params.root]
 * @param {string} [params.referenceDir]
 * @param {(cacheDir: string, reference: { url: string, commit: string }) => void} [params.ensure]
 * @returns {{ version: import('./version.mjs').VersionInfo, strings: { written: number, removed: string[] } }}
 */
export function applyBump({
	drift,
	root = REPO_ROOT,
	referenceDir = join(root, '.cache/jellyfin-web'),
	ensure = ensureReference
}) {
	const reference = drift.reference ?? {};
	const master = reference.master;
	if (!master) throw new Error('parity/drift.json : reference.master absent');

	// Le clone d'abord : si le fetch échoue, rien n'est écrit dans le dépôt.
	ensure(referenceDir, {
		url: reference.url ?? `https://github.com/${reference.repository}.git`,
		commit: master.commit
	});

	const versionFile = join(root, 'version.json');
	const next = bumpVersion(readVersion(root), master);
	writeFileSync(versionFile, formatVersionJson(next));

	const manifestPath = join(root, 'src/lib/router/routes.manifest.json');
	const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
	const pin = `${reference.repository}@${master.short}`;
	if (manifest.reference !== pin) {
		manifest.reference = pin;
		writeFileSync(manifestPath, `${JSON.stringify(manifest, null, '\t')}\n`);
	}

	const strings = syncLocaleCatalogs({ root, referenceDir });
	return { version: next, strings };
}

/* ---------------------------------------------------------------------- CLI */

/**
 * @param {string[]} argv
 * @returns {Record<string, string | boolean>}
 */
export function parseArgs(argv) {
	const args = { apply: false, help: false };
	for (let index = 0; index < argv.length; index += 1) {
		const arg = argv[index];
		if (arg === '--apply') args.apply = true;
		else if (arg === '--help' || arg === '-h') args.help = true;
		else if (['--drift', '--report', '--out', '--root', '--reference'].includes(arg)) {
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

function usage() {
	console.log(`Usage: node scripts/drift-decide.mjs [options]

  --apply            applique le bump mécanique (version.json, manifeste, locales)
  --drift <file>     données de dérive (défaut : parity/drift.json)
  --report <file>    rapport de dérive (défaut : parity/drift-report.md)
  --out <dir>        dossier décision/corps (défaut : .drift)
  --root <dir>       racine du dépôt (défaut : racine de ce fichier)
  --reference <dir>  clone de référence (défaut : <root>/.cache/jellyfin-web)
  -h, --help         affiche cette aide

Codes de sortie : 0 rien à faire, 10 bump mécanique, 20 décision requise, 1 erreur.`);
}

function readJsonFile(file) {
	return JSON.parse(readFileSync(file, 'utf8'));
}

/**
 * @param {string} [argv]
 * @returns {number} code de sortie
 */
export function main(argv = process.argv.slice(2)) {
	const args = parseArgs(argv);
	if (args.help) {
		usage();
		return EXIT[DECISION.none];
	}

	const root = args.root ? resolve(String(args.root)) : REPO_ROOT;
	const driftPath = args.drift ? resolve(root, String(args.drift)) : join(root, 'parity/drift.json');
	const reportPath = args.report
		? resolve(root, String(args.report))
		: join(root, 'parity/drift-report.md');
	const outDir = args.out ? resolve(root, String(args.out)) : join(root, '.drift');
	const referenceDir = args.reference
		? resolve(String(args.reference))
		: join(root, '.cache/jellyfin-web');

	const drift = readJsonFile(driftPath);
	const report = readFileSync(reportPath, 'utf8');
	const decision = decide(drift);
	const { pin, master } = decision.summary;

	mkdirSync(outDir, { recursive: true });
	const prBodyPath = join(outDir, 'pr-body.md');
	const issueBodyPath = join(outDir, 'issue-body.md');
	writeFileSync(prBodyPath, `${renderPrBody({ decision, report })}\n`);
	writeFileSync(issueBodyPath, `${renderIssueBody({ decision, report })}\n`);
	const result = {
		decision: decision.decision,
		exitCode: EXIT[decision.decision],
		reasons: decision.reasons,
		notes: decision.notes,
		pin,
		master,
		commits: decision.summary.commits,
		branch: PR_BRANCH,
		prTitle: prTitle(pin, master),
		issueTitle: ISSUE_TITLE,
		bodies: { pr: relative(root, prBodyPath), issue: relative(root, issueBodyPath) }
	};
	writeFileSync(join(outDir, 'decision.json'), `${JSON.stringify(result, null, 2)}\n`);

	const summaryLines = [
		`### drift-decide : ${decision.decision} (code ${EXIT[decision.decision]})`,
		'',
		`- Pin \`${pin.short}\` (${pin.date}) → cible \`${master.short}\` (${master.date}), ${decision.summary.commits} commit(s)`,
		`- ${decision.summary.files.total} fichier(s) touché(s), dont ${decision.summary.files.screens.length} d’écran`,
		'',
		'**Pourquoi :**',
		'',
		...decision.reasons.map((reason) => `- ${reason}`),
		...(decision.notes.length > 0 ? ['', '**Notes :**', '', ...decision.notes.map((note) => `- ${note}`)] : []),
		...(decision.decision === DECISION.mechanical
			? ['', `PR : \`${result.prTitle}\` (branche \`${PR_BRANCH}\`)`]
			: []),
		...(decision.decision === DECISION.decision ? ['', `Issue : \`${ISSUE_TITLE}\``] : []),
		''
	];
	writeFileSync(join(outDir, 'summary.md'), summaryLines.join('\n'));

	console.log(`drift-decide: décision = ${decision.decision} (code ${EXIT[decision.decision]})`);
	console.log(
		`  pin ${pin.short} (${pin.date}) → cible ${master.short} (${master.date}), ` +
			`${plural(decision.summary.commits, 'commit')}, ${plural(decision.summary.files.total, 'fichier')}`
	);
	for (const reason of decision.reasons) console.log(`  ${reason}`);
	for (const note of decision.notes) console.log(`  · ${note}`);
	console.log(`  corps : ${relative('.', prBodyPath)}, ${relative('.', issueBodyPath)}`);

	if (args.apply) {
		if (decision.decision !== DECISION.mechanical) {
			console.error(
				`drift-decide: --apply refusé (décision ${decision.decision}) : seul un bump mécanique s’applique.`
			);
			return EXIT.error;
		}
		const applied = applyBump({ drift, root, referenceDir });
		console.log(
			`drift-decide: bump appliqué → ${applied.version.reference.commit.slice(0, 7)} ` +
				`(${applied.version.reference.version}, ${applied.version.reference.date}), ` +
				`${plural(applied.strings.written, 'catalogue')} de locales réécrit(s)` +
				`${applied.strings.removed.length > 0 ? `, ${applied.strings.removed.length} retiré(s)` : ''}`
		);
		// `--apply` est une action, pas un verdict : sortir 0 pour que l'étape du
		// workflow continue (la décision a déjà été dispatchée à l'appel sans --apply).
		return EXIT[DECISION.none];
	}

	return EXIT[decision.decision];
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
	try {
		process.exitCode = main();
	} catch (error) {
		console.error(`drift-decide: ${error instanceof Error ? error.message : String(error)}`);
		process.exitCode = EXIT.error;
	}
}

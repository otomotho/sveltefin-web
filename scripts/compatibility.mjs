#!/usr/bin/env node
// Matrice de compatibilité (issue #199).
//
// Lit `version.json` à chaque tag `v*` et produit le bloc généré de
// `docs/COMPATIBILITY.md` : quelle version de sveltefin correspond à quel commit de
// jellyfin-web, pour quel serveur, et quand elle est sortie.
//
// La politique de bump vit hors du bloc généré : le script ne réécrit que la partie
// entre les marqueurs, le reste du document est éditorial et jamais touché.
//
// Usage :
//   node scripts/compatibility.mjs            # réécrit le bloc
//   node scripts/compatibility.mjs --check    # échoue si le bloc est périmé
//   node --test scripts/compatibility.test.mjs
//
// Hors ligne : tout vient de `git show <tag>:version.json` et `git log -1`.

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(SCRIPT_DIR, '..');
export const DOC_PATH = resolve(REPO_ROOT, 'docs/COMPATIBILITY.md');
export const START = '<!-- compatibility:start -->';
export const END = '<!-- compatibility:end -->';

/** Version courte d'un commit, comme dans la documentation. */
export function shortCommit(commit) {
	return typeof commit === 'string' && commit.length >= 7 ? commit.slice(0, 7) : '';
}

/**
 * Ligne du tableau pour une entrée de version.json.
 *
 * `entry` est le contenu de `version.json` tel qu'il existait au tag : c'est la
 * seule source de vérité historique (pas de CHANGELOG à parser, pas d'heuristique).
 */
export function row({ version, reference, compatibility, date }) {
	const ref = reference ?? {};
	const cmp = compatibility ?? {};
	const commit = shortCommit(ref.commit);
	const cells = [
		`\`${version ?? '?'}\``,
		commit ? `\`${commit}\`` : '?',
		ref.version ? `\`${ref.version}\`` : '?',
		cmp.jellyfinServer ? `\`${cmp.jellyfinServer}\`` : '?',
		date ?? '?'
	];
	return `| ${cells.join(' | ')} |`;
}

/** Bloc complet, marqueurs compris, prêt à être inséré dans le document. */
export function renderBlock(entries) {
	const header = [
		'| Version | Référence `jellyfin-web` | Version amont | Serveur Jellyfin | Sortie |',
		'|---|---|---|---|---|'
	];
	const rows = entries.map(row);
	return [START, '', ...header, ...rows, '', END].join('\n');
}

/** Remplace le bloc existant, ou l'ajoute s'il n'y a pas encore de marqueurs. */
export function replaceBlock(document, block) {
	const start = document.indexOf(START);
	const end = document.indexOf(END);
	if (start === -1 || end === -1 || end < start) {
		const trimmed = document.replace(/\s*$/, '');
		return `${trimmed}\n\n${block}\n`;
	}
	return `${document.slice(0, start)}${block}${document.slice(end + END.length)}`;
}

/** Toutes les releases, de la plus récente à la plus ancienne. */
export function releaseTags() {
	return execFileSync('git', ['tag', '--list', 'v*'], { cwd: REPO_ROOT, encoding: 'utf8' })
		.split('\n')
		.map((tag) => tag.trim())
		.filter(Boolean)
		.sort(compareVersionsDesc);
}

function releaseEntries() {
	const tags = releaseTags();

	return tags.map((tag) => {
		const raw = execFileSync('git', ['show', `${tag}:version.json`], {
			cwd: REPO_ROOT,
			encoding: 'utf8'
		});
		const version = JSON.parse(raw);
		const date = execFileSync('git', ['log', '-1', '--format=%cs', tag], {
			cwd: REPO_ROOT,
			encoding: 'utf8'
		}).trim();
		return {
			version: version.version ?? tag.replace(/^v/, ''),
			reference: version.reference,
			compatibility: version.compatibility,
			date
		};
	});
}

/** Tri sémantique décroissant, sans dépendance. */
export function compareVersionsDesc(a, b) {
	const pa = a.replace(/^v/, '').split(/[.+-]/).map((part) => Number.parseInt(part, 10));
	const pb = b.replace(/^v/, '').split(/[.+-]/).map((part) => Number.parseInt(part, 10));
	for (let index = 0; index < Math.max(pa.length, pb.length); index += 1) {
		const diff = (pb[index] ?? 0) - (pa[index] ?? 0);
		if (diff !== 0) return diff;
	}
	return 0;
}

export function currentBlock() {
	return renderBlock(releaseEntries());
}

function main() {
	const check = process.argv.includes('--check');
	const document = readFileSync(DOC_PATH, 'utf8');
	const block = currentBlock();
	const next = replaceBlock(document, block);

	if (!check) {
		writeFileSync(DOC_PATH, next);
		console.log('docs/COMPATIBILITY.md : bloc régénéré');
		return;
	}

	if (next !== document) {
		console.error('docs/COMPATIBILITY.md : bloc périmé.');
		console.error('Régénère-le : node scripts/compatibility.mjs');
		process.exit(1);
	}
	console.log('docs/COMPATIBILITY.md : à jour');
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
	main();
}

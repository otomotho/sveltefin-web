#!/usr/bin/env node
/**
 * Génère `CHANGELOG.md` depuis les PR fusionnées (titres en conventional commits).
 *
 * Aucune saisie manuelle : le titre de la PR squash-mergée est le sujet du commit,
 * donc la source est déjà celle du dépôt. La sortie est stable : PR triées par date
 * de fusion, aucune horloge locale, date de version = `--date` ou date du commit HEAD.
 *
 * Usage :
 *   node scripts/changelog.mjs --version 13.0.0 --output CHANGELOG.md
 *   node scripts/changelog.mjs --version 13.0.1 --from v13.0.0 --date 2026-12-20
 *
 * Nécessite `gh` authentifié (`GH_TOKEN` en CI) pour lister les PR de ce dépôt.
 */
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

import { readVersion } from './version.mjs';

const SECTIONS = [
	['breaking', 'Changements incompatibles'],
	['feat', 'Ajouts'],
	['fix', 'Corrections'],
	['perf', 'Performance'],
	['docs', 'Documentation'],
	['build', 'Construction et CI'],
	['ci', 'Construction et CI'],
	['chore', 'Maintenance'],
	['refactor', 'Maintenance'],
	['test', 'Maintenance'],
	['style', 'Maintenance'],
	['revert', 'Retours arrière']
];

const CONVENTIONAL = /^([a-z]+)(?:\(([^)]+)\))?(!)?:\s*(.+)$/i;

/**
 * Classe un titre de PR : type conventional, portée et section du journal.
 * @param {string} title
 * @returns {{ type: string, scope: string | null, breaking: boolean, subject: string, section: string }}
 */
export function parseConventional(title) {
	const match = CONVENTIONAL.exec(title.trim());
	if (!match) {
		return {
			type: 'other',
			scope: null,
			breaking: false,
			subject: title.trim(),
			section: 'Autres'
		};
	}
	const [, type, scope, bang, subject] = match;
	const key = bang ? 'breaking' : type.toLowerCase();
	const section = SECTIONS.find(([candidate]) => candidate === key)?.[1] ?? 'Autres';
	return {
		type: type.toLowerCase(),
		scope: scope ?? null,
		breaking: Boolean(bang),
		// Les sujets squash portent souvent le numéro de PR en suffixe.
		subject: subject.replace(/\s*\(#\d+\)\s*$/, ''),
		section
	};
}

/**
 * Rend le journal pour une liste de PR (déjà filtrée/triée par l'appelant).
 * @param {{ version: string, date: string, reference: { short: string, date: string }, pullRequests: Array<{ number: number, title: string, url: string, mergedAt: string }> }} input
 * @returns {string}
 */
export function renderChangelog({ version, date, reference, pullRequests }) {
	const labels = [...new Set(SECTIONS.map(([, label]) => label))];
	const groups = new Map(labels.map((label) => [label, []]));
	groups.set('Autres', []);

	for (const pullRequest of pullRequests) {
		const parsed = parseConventional(pullRequest.title);
		const line = `- ${parsed.subject}${parsed.scope ? ` (${parsed.scope})` : ''} — [#${pullRequest.number}](${pullRequest.url})`;
		groups.get(parsed.section)?.push(line);
	}

	const lines = [
		'# Journal des modifications',
		'',
		'Généré par `node scripts/changelog.mjs` depuis les PR fusionnées (conventional commits).',
		'Ne pas éditer à la main : la prochaine release régénère ce fichier.',
		'',
		`## ${version} — ${date}`,
		'',
		`Référence de parité : \`jellyfin/jellyfin-web@${reference.short}\` (${reference.date}).`,
		''
	];

	let rendered = 0;
	for (const label of labels) {
		const entries = groups.get(label) ?? [];
		if (entries.length === 0) continue;
		lines.push(`### ${label}`, '', ...entries, '');
		rendered += entries.length;
	}
	const others = groups.get('Autres') ?? [];
	if (others.length > 0) {
		lines.push('### Autres', '', ...others, '');
		rendered += others.length;
	}
	if (rendered === 0) lines.push('_Aucune PR fusionnée dans cette version._', '');

	return lines.join('\n');
}

/** @returns {Array<{ number: number, title: string, url: string, mergedAt: string }>} */
export function listMergedPullRequests({ repo, limit, token }) {
	const env = { ...process.env };
	if (token) env.GH_TOKEN = token;
	const raw = execFileSync(
		'gh',
		[
			'pr',
			'list',
			'--repo',
			repo,
			'--state',
			'merged',
			'--limit',
			String(limit),
			'--json',
			'number,title,url,mergedAt'
		],
		{ encoding: 'utf8', env }
	);
	return JSON.parse(raw).sort(
		(a, b) => a.mergedAt.localeCompare(b.mergedAt) || a.number - b.number
	);
}

function option(args, name, fallback = null) {
	const index = args.indexOf(name);
	return index === -1 ? fallback : (args[index + 1] ?? fallback);
}

function isMain() {
	return Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href;
}

if (isMain()) {
	const args = process.argv.slice(2);
	const info = readVersion();
	const version = option(args, '--version', info.version);
	const output = option(args, '--output', 'CHANGELOG.md');
	const repo = option(args, '--repo', process.env.GITHUB_REPOSITORY ?? 'otomotho/sveltefin-web');
	const from = option(args, '--from');
	const date =
		option(args, '--date') ??
		execFileSync('git', ['log', '-1', '--format=%cs'], { encoding: 'utf8' }).trim();
	const limit = Number(option(args, '--limit', '1000'));

	let pullRequests = listMergedPullRequests({ repo, limit, token: process.env.GH_TOKEN });
	if (from) {
		const fromDate = execFileSync('git', ['log', '-1', '--format=%cI', from], {
			encoding: 'utf8'
		}).trim();
		pullRequests = pullRequests.filter((pullRequest) => pullRequest.mergedAt > fromDate);
	}

	const changelog = renderChangelog({
		version,
		date,
		reference: { short: info.reference.commit.slice(0, 7), date: info.reference.date },
		pullRequests
	});
	writeFileSync(output, changelog);
	console.log(
		`changelog : ${output} — ${version}, ${pullRequests.length} PR fusionnée(s)` +
			(from ? ` depuis ${from}` : '')
	);
}

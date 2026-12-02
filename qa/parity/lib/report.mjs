// Artifacts: report.md (human), report.json (machine), screenshots, logs.
//
// The report never contains credentials, tokens or request bodies — the trace
// layer only stores method/path/query/status.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describeApiMismatch, describeDomMismatch } from './compare.mjs';

function cell(value) {
	return String(value ?? '—').replaceAll('|', '\\|');
}

function apiTable(title, entries) {
	if (!entries.length) return `### ${title}\n\n_(aucun appel comparable)_\n`;
	return (
		`### ${title}\n\n| # | Appel |\n|---|---|\n` +
		entries.map((entry, index) => `| ${index} | \`${cell(entry)}\` |`).join('\n') +
		'\n'
	);
}

export function writeReport({ run, scenario, results, comparison, server, environment, residue }) {
	const dir = run.artifactDir;
	mkdirSync(join(dir, 'screenshots'), { recursive: true });
	mkdirSync(join(dir, 'logs'), { recursive: true });

	const status = comparison.every(
		(entry) => entry.api.status === 'pass' && entry.dom.status === 'pass'
	)
		? 'pass'
		: 'fail';

	const lines = [];
	lines.push(`# Parité dual-run — scénario \`${scenario.id}\``);
	lines.push('');
	lines.push(`- **Verdict** : ${status === 'pass' ? 'PASS' : 'FAIL'}`);
	lines.push(`- **Run** : \`${run.id}\``);
	lines.push(`- **Date** : ${run.startedAt}`);
	lines.push(`- **Durée totale** : ${(run.durationMs / 1000).toFixed(1)} s`);
	lines.push(`- **Mode Docker** : ${environment.mode}`);
	lines.push(
		`- **Référence** : \`jellyfin-web@${environment.referenceCommit}\` (image \`${environment.referenceImage}\`)`
	);
	lines.push(
		`- **Serveur** : \`${server.name}\` ${server.version} (id \`${server.id}\`) — un seul conteneur pour les deux clients`
	);
	lines.push('');
	lines.push('## Séquences API comparées');
	lines.push('');
	lines.push(
		`Séquence : ${(comparison[0]?.api.sequence ?? []).map((item) => `\`${item}\``).join(' → ') || '_(tout)_'}. ` +
			`Tolérances : ordre ${comparison[0]?.api.tolerances.ordered ? 'strict' : 'libre'}, ` +
			`doublons ${comparison[0]?.api.tolerances.dedupe ? 'fusionnés' : 'conservés'}, ` +
			`query \`${comparison[0]?.api.tolerances.query}\`, ` +
			`statut ${comparison[0]?.api.tolerances.status ? 'comparé' : 'ignoré'}, ` +
			`masques ${comparison[0]?.api.tolerances.masks.length ? comparison[0].api.tolerances.masks.map((m) => `\`${m}\``).join(', ') : 'aucun'}.`
	);
	lines.push('');
	if (scenario.api?.note) {
		lines.push(`> ${scenario.api.note}`);
		lines.push('');
	}

	for (const entry of comparison) {
		lines.push(`### ${entry.viewport}`);
		lines.push('');
		lines.push(`- API : **${entry.api.status.toUpperCase()}**`);
		lines.push(`- DOM : **${entry.dom.status.toUpperCase()}**`);
		if (entry.api.mismatches.length) {
			lines.push('');
			lines.push('```text');
			lines.push(...entry.api.mismatches.map(describeApiMismatch));
			lines.push('```');
		}
		if (entry.dom.mismatches.length) {
			lines.push('');
			lines.push('```text');
			lines.push(...entry.dom.mismatches.map(describeDomMismatch));
			lines.push('```');
		}
		lines.push('');
		lines.push(apiTable('jellyfin-web (référence)', entry.api.reference));
		lines.push(apiTable('Sveltefin (build)', entry.api.sveltefin));
		lines.push('### État DOM stable');
		lines.push('');
		lines.push('| Phase | Sonde | Référence | Sveltefin |');
		lines.push('|---|---|---|---|');
		for (const row of entry.dom.rows) {
			lines.push(`| ${row.phase} | ${row.id} | ${cell(row.reference)} | ${cell(row.sveltefin)} |`);
		}
		lines.push('');
	}

	lines.push('## Captures');
	lines.push('');
	for (const entry of results) {
		for (const [phase, path] of Object.entries(entry.screenshots)) {
			lines.push(`- \`${entry.client}\` ${entry.viewport} ${phase} : \`${path}\``);
		}
	}
	lines.push('');
	lines.push('## Durées');
	lines.push('');
	lines.push('| Étape | Durée |');
	lines.push('|---|---|');
	for (const [name, ms] of Object.entries(run.timingsMs)) {
		lines.push(`| ${name} | ${(ms / 1000).toFixed(1)} s |`);
	}
	lines.push('');
	lines.push('## Réseau et nettoyage');
	lines.push('');
	const external = results.flatMap((entry) => entry.external);
	lines.push(
		`- Requêtes hors origine client : ${external.length === 0 ? '**aucune**' : `**${external.length} bloquée(s)** (aucune sortie réseau)`}`
	);
	for (const request of external.slice(0, 20))
		lines.push(`  - \`${request.method} ${request.url}\``);
	lines.push(
		`- Résidus après nettoyage : ${residue.clean ? '**aucun**' : `**${residue.details.join(', ')}**`}`
	);
	lines.push('');
	lines.push('## Limites connues');
	lines.push('');
	lines.push(
		'- Les captures sont des **artefacts de preuve**, pas une comparaison pixel par pixel : les écrans Sveltefin'
	);
	lines.push(
		'  n’ont pas encore le rendu de la référence (M1/M2). Le comparateur porte sur la trace API et le DOM stable.'
	);
	lines.push(
		'- Le parcours pour atteindre le formulaire diffère (la référence affiche d’abord les utilisateurs publics) :'
	);
	lines.push(
		'  seule cette navigation est spécifique au client, la saisie et la soumission sont communes.'
	);
	lines.push('');

	writeFileSync(join(dir, 'report.md'), `${lines.join('\n')}\n`, 'utf8');
	writeFileSync(
		join(dir, 'report.json'),
		`${JSON.stringify({ run: { ...run, artifactDir: undefined }, scenario: scenario.id, server, environment, results, comparison, residue }, null, 2)}\n`,
		'utf8'
	);

	return { status, reportPath: join(dir, 'report.md') };
}

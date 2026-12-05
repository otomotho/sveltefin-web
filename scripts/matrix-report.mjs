#!/usr/bin/env node
/**
 * Résumé lisible de la matrice navigateurs (#79).
 *
 * Lit le rapport JSON produit par `playwright.matrix.config.ts`
 * (`matrix-report/results.json`) et imprime un tableau Markdown : moteur,
 * layout, parcours, statut. Les tests annotés `limitation` sont marqués comme
 * limites connues — jamais comme de simples succès.
 *
 * Usage :
 *   node scripts/matrix-report.mjs                       # stdout
 *   node scripts/matrix-report.mjs --summary "$GITHUB_STEP_SUMMARY"
 */
import { readFileSync, appendFileSync } from 'node:fs';

const DEFAULT_REPORT = 'matrix-report/results.json';

function parseArgs(argv) {
	const args = { file: DEFAULT_REPORT, summary: null };
	for (let index = 0; index < argv.length; index += 1) {
		const arg = argv[index];
		if (arg === '--file') args.file = argv[++index] ?? DEFAULT_REPORT;
		else if (arg === '--summary') args.summary = argv[++index] ?? null;
		else if (!arg.startsWith('--')) args.file = arg;
	}
	return args;
}

function walk(suite, ancestors, rows) {
	const path = [...ancestors, suite.title].filter(Boolean);
	for (const spec of suite.specs ?? []) {
		for (const test of spec.tests ?? []) {
			const status =
				test.status === 'expected'
					? 'passed'
					: test.status === 'unexpected'
						? 'failed'
						: test.status;
			const limitations = (test.annotations ?? [])
				.filter((annotation) => annotation.type === 'limitation')
				.map((annotation) => annotation.description);
			rows.push({
				project: test.projectName,
				ancestors: path,
				title: spec.title,
				status,
				limitations,
				duration: (test.results ?? []).reduce(
					(total, result) => total + (result.duration ?? 0),
					0
				)
			});
		}
	}
	for (const child of suite.suites ?? []) walk(child, path, rows);
}

function layoutOf(row) {
	const match = row.ancestors.find((title) => /^(desktop|mobile|tv) \(/.test(title));
	return match ? match.split(' ')[0] : '—';
}

function label(status, limitations) {
	if (status === 'passed') return limitations.length > 0 ? '⚠️ limite connue' : '✅';
	if (status === 'failed') return '❌';
	return `• ${status}`;
}

function main() {
	const args = parseArgs(process.argv.slice(2));
	let report;
	try {
		report = JSON.parse(readFileSync(args.file, 'utf8'));
	} catch (error) {
		// Un lancement de navigateur qui échoue avant les tests ne produit pas
		// toujours de rapport : le résumé ne doit pas masquer l'échec du job.
		const message = `Rapport de matrice introuvable (${args.file}) : ${error.message}\n`;
		process.stdout.write(message);
		if (args.summary) appendFileSync(args.summary, `\n${message}`);
		return;
	}
	const rows = [];
	for (const suite of report.suites ?? []) walk(suite, [], rows);

	rows.sort((a, b) =>
		`${a.project}/${layoutOf(a)}/${a.title}`.localeCompare(
			`${b.project}/${layoutOf(b)}/${b.title}`
		)
	);

	const passed = rows.filter((row) => row.status === 'passed').length;
	const failed = rows.filter((row) => row.status === 'failed').length;
	const limited = rows.filter(
		(row) => row.status === 'passed' && row.limitations.length > 0
	).length;

	const lines = [
		'## Matrice navigateurs (#79)',
		'',
		`${rows.length} couples testés — **${passed} réussis** (dont ${limited} avec limite connue), **${failed} échecs**.`,
		'',
		'| Moteur | Layout | Parcours | Statut | Durée | Note |',
		'|---|---|---|---|---|---|'
	];

	for (const row of rows) {
		const note = row.limitations.join(' ; ') || '';
		lines.push(
			`| ${row.project} | ${layoutOf(row)} | ${row.title} | ${label(row.status, row.limitations)} | ${Math.round(row.duration)} ms | ${note} |`
		);
	}

	const markdown = `${lines.join('\n')}\n`;
	process.stdout.write(markdown);
	if (args.summary) appendFileSync(args.summary, `\n${markdown}`);
}

main();

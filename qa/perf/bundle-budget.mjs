#!/usr/bin/env node
// Budget de bundle initial (issue #75) : JS et CSS référencés par
// `build/index.html`, gzip niveau 9. Même règle et mêmes chiffres que le job
// `build` de la CI ; ce script les relit depuis `perf/budgets.json` pour que le
// fichier committé soit la source de vérité vérifiée.
//
// Usage : node qa/perf/bundle-budget.mjs

import { readFileSync } from 'node:fs';
import { normalize } from 'node:path';
import { gzipSync } from 'node:zlib';

const budgets = JSON.parse(readFileSync('perf/budgets.json', 'utf8'));
const html = readFileSync('build/index.html', 'utf8');

const refs = new Set();
for (const match of html.matchAll(/(?:href|src)="([^"]+)"/g)) refs.add(match[1]);
for (const match of html.matchAll(/import\("([^"]+)"\)/g)) refs.add(match[1]);

const normalizeRef = (ref) => normalize(ref.replace(/^\.\//, ''));
const size = (ref) => gzipSync(readFileSync(`build/${normalizeRef(ref)}`), { level: 9 }).length;
const byKind = {
	js: [...new Set([...refs].filter((ref) => ref.endsWith('.js')).map(normalizeRef))],
	css: [...new Set([...refs].filter((ref) => ref.endsWith('.css')).map(normalizeRef))]
};

let failed = false;
for (const [kind, label, budget] of [
	['js', 'JS initial', budgets.bundle.initialJsGzip],
	['css', 'CSS initial', budgets.bundle.initialCssGzip]
]) {
	const measured = byKind[kind].reduce((total, ref) => total + size(ref), 0);
	const verdict = measured <= budget.budget ? 'OK' : 'DÉPASSÉ';
	console.log(
		`${label} : ${measured} / ${budget.budget} o gzip (base ${budget.base}) — ${verdict}`
	);
	if (measured > budget.budget) failed = true;
}

process.exit(failed ? 1 : 0);

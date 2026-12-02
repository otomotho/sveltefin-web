#!/usr/bin/env node
// Sync backlog/*.yaml → GitHub milestones + issues (idempotent).
//
// The backlog format is a deliberately small YAML subset (milestone + issues with
// scalar fields, inline arrays and block scalars). No dependency on a YAML parser.
//
// Usage:
//   node scripts/sync-backlog.mjs --dry-run
//   node scripts/sync-backlog.mjs
//   node scripts/sync-backlog.mjs --only m0

import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const BACKLOG_DIR = join(ROOT, 'backlog');
const args = process.argv.slice(2);
const DRY = args.includes('--dry-run');
const PARSE_ONLY = args.includes('--parse-only');
const ONLY = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;

/* ------------------------------------------------------------------ parsing */

const indentOf = (line) => line.length - line.trimStart().length;
const unquote = (s) => {
	const t = s.trim();
	if (t.startsWith('"') && t.endsWith('"')) return t.slice(1, -1).replace(/\\"/g, '"');
	if (t.startsWith("'") && t.endsWith("'")) return t.slice(1, -1).replace(/''/g, "'");
	return t;
};
const parseInlineArray = (s) => {
	const t = s.trim();
	if (!t.startsWith('[') || !t.endsWith(']')) throw new Error(`not an inline array: ${s}`);
	return t
		.slice(1, -1)
		.split(',')
		.map((x) => unquote(x))
		.filter(Boolean);
};

function parseFile(text, file) {
	const lines = text.split('\n');
	const milestone = { title: '', description: '' };
	const issues = [];
	let i = 0;

	const readBlock = (baseIndent) => {
		const block = [];
		while (i < lines.length) {
			const line = lines[i];
			if (line.trim() === '') {
				block.push('');
				i++;
				continue;
			}
			if (indentOf(line) <= baseIndent) break;
			block.push(line.slice(Math.min(indentOf(line), baseIndent + 2)).replace(/\s+$/, ''));
			i++;
		}
		while (block.length && block[block.length - 1] === '') block.pop();
		return block.join('\n');
	};

	while (i < lines.length) {
		const line = lines[i];
		if (line.trim() === '' || line.trim().startsWith('#')) {
			i++;
			continue;
		}
		if (line.startsWith('milestone:')) {
			i++;
			while (i < lines.length && (indentOf(lines[i]) > 0 || lines[i].trim() === '')) {
				const l = lines[i];
				if (l.trim() === '') {
					i++;
					continue;
				}
				const ind = indentOf(l);
				const m = l.trim().match(/^(\w+):\s*(.*)$/);
				if (!m) throw new Error(`${file}:${i + 1}: unexpected line in milestone: ${l}`);
				const [, key, rest] = m;
				if (rest === '|') {
					i++;
					milestone[key] = readBlock(ind) + '\n';
				} else {
					milestone[key] = unquote(rest);
					i++;
				}
			}
			continue;
		}
		if (line.startsWith('issues:')) {
			i++;
			let cur = null;
			while (i < lines.length) {
				const l = lines[i];
				if (l.trim() === '' || l.trim().startsWith('#')) {
					i++;
					continue;
				}
				const ind = indentOf(l);
				if (ind === 0) break;
				if (l.trim().startsWith('- ')) {
					cur = {};
					issues.push(cur);
					const m = l.trim().slice(2).match(/^(\w+):\s*(.*)$/);
					if (!m) throw new Error(`${file}:${i + 1}: cannot parse issue start: ${l}`);
					cur[m[1]] = unquote(m[2]);
					i++;
					continue;
				}
				const m = l.trim().match(/^(\w+):\s*(.*)$/);
				if (!m) throw new Error(`${file}:${i + 1}: unexpected line in issue: ${l}`);
				if (!cur) throw new Error(`${file}:${i + 1}: field outside an issue`);
				const [, key, rest] = m;
				if (rest === '|') {
					i++;
					cur[key] = readBlock(ind) + '\n';
				} else if (rest.startsWith('[')) {
					cur[key] = parseInlineArray(rest);
					i++;
				} else {
					cur[key] = unquote(rest);
					i++;
				}
			}
			continue;
		}
		throw new Error(`${file}:${i + 1}: unrecognised top-level line: ${line}`);
	}
	return { milestone, issues };
}

/* ------------------------------------------------------------------ github */

const gh = (argsIn, input) =>
	execFileSync('gh', argsIn, { cwd: ROOT, encoding: 'utf8', input }).trim();
const ghJson = (argsIn) => JSON.parse(gh(argsIn));

function ensureLabels(labels) {
	const existing = new Set(
		ghJson(['label', 'list', '--limit', '200', '--json', 'name']).map((l) => l.name)
	);
	const palette = ['0e8a16', '1d76db', '5319e7', 'b60205', 'd93f0b', 'fbca04', '006b75', 'c2e0c6'];
	for (const [n, name] of labels.entries()) {
		if (existing.has(name)) continue;
		if (DRY) {
			console.log(`[dry] label create ${name}`);
			continue;
		}
		gh([
			'label',
			'create',
			name,
			'--color',
			palette[n % palette.length],
			'--description',
			'backlog'
		]);
		console.log(`label created: ${name}`);
	}
}

function ensureMilestone(milestone) {
	const all = ghJson(['api', '--paginate', 'repos/{owner}/{repo}/milestones?state=all&per_page=100']);
	const found = all.find((m) => m.title === milestone.title);
	if (found) return found.number;
	if (DRY) {
		console.log(`[dry] milestone create ${milestone.title}`);
		return -1;
	}
	const created = JSON.parse(
		gh([
			'api',
			'-X',
			'POST',
			'repos/{owner}/{repo}/milestones',
			'-f',
			`title=${milestone.title}`,
			'-f',
			`description=${milestone.description.trim()}`
		])
	);
	console.log(`milestone created: ${milestone.title} (#${created.number})`);
	return created.number;
}

function existingIssues() {
	const list = ghJson([
		'issue',
		'list',
		'--state',
		'all',
		'--limit',
		'1000',
		'--json',
		'number,title,body'
	]);
	return new Map(list.map((i) => [i.title, i]));
}

function createIssue(issue, milestoneNumber) {
	if (DRY) {
		console.log(`[dry] issue create ${issue.title}`);
		return -1;
	}
	const bodyFile = join(ROOT, '.git', 'backlog-body.md');
	writeFileSync(bodyFile, issue.body);
	const out = gh([
		'issue',
		'create',
		'--title',
		issue.title,
		'--body-file',
		bodyFile,
		'--milestone',
		String(milestoneNumber),
		...issue.labels.flatMap((l) => ['--label', l])
	]);
	const number = Number(out.match(/\/issues\/(\d+)/)[1]);
	console.log(`issue created: #${number} ${issue.title}`);
	return number;
}

function appendDependencies(number, deps, map) {
	const resolved = deps.map((d) => (map.has(d) ? `#${map.get(d)}` : `\`${d}\` (manquant)`));
	const issue = ghJson(['issue', 'view', String(number), '--json', 'body']);
	const marker = '\n\n---\n**Bloquée par :** ';
	const body = issue.body.split(marker)[0].trimEnd() + marker + resolved.join(', ') + '\n';
	if (DRY) {
		console.log(`[dry] issue edit #${number} deps ${resolved.join(', ')}`);
		return;
	}
	const bodyFile = join(ROOT, '.git', 'backlog-body.md');
	writeFileSync(bodyFile, body);
	gh(['issue', 'edit', String(number), '--body-file', bodyFile]);
}

/* -------------------------------------------------------------------- main */

const files = readdirSync(BACKLOG_DIR)
	.filter((f) => f.endsWith('.yaml'))
	.sort();
const parsed = files
	.filter((f) => !ONLY || f.startsWith(ONLY))
	.map((f) => ({ file: f, ...parseFile(readFileSync(join(BACKLOG_DIR, f), 'utf8'), f) }));

if (!parsed.length) {
	console.error(`no backlog file matched (only=${ONLY})`);
	process.exit(1);
}

const allIssues = parsed.flatMap((p) => p.issues);
const titles = new Set();
for (const issue of allIssues) {
	if (!issue.key || !issue.title || !issue.body) {
		console.error(`invalid issue entry: ${JSON.stringify(issue).slice(0, 120)}`);
		process.exit(1);
	}
	if (titles.has(issue.title)) {
		console.error(`duplicate issue title: ${issue.title}`);
		process.exit(1);
	}
	titles.add(issue.title);
	if (!Array.isArray(issue.labels) || !Array.isArray(issue.depends_on ?? [])) {
		console.error(`invalid labels/depends_on on ${issue.key}`);
		process.exit(1);
	}
}
console.log(`${parsed.length} milestones, ${allIssues.length} issues parsed`);
for (const { milestone, issues } of parsed) {
	console.log(`  ${milestone.title}: ${issues.length} issues`);
}
if (PARSE_ONLY) process.exit(0);

ensureLabels([
	...new Set([
		...allIssues.flatMap((i) => i.labels ?? []),
		'area/docs',
		'type/chore',
		'parity/api',
		'parity/route',
		'parity/visual'
	])
]);

const existing = existingIssues();
const map = new Map();

for (const { milestone, issues } of parsed) {
	const msNumber = ensureMilestone(milestone);
	for (const issue of issues) {
		const found = existing.get(issue.title);
		if (found) {
			map.set(issue.key, found.number);
			continue;
		}
		map.set(issue.key, createIssue(issue, msNumber));
	}
}

for (const { issues } of parsed) {
	for (const issue of issues) {
		const deps = issue.depends_on ?? [];
		if (!deps.length || map.get(issue.key) === -1) continue;
		appendDependencies(map.get(issue.key), deps, map);
	}
}

mkdirSync(join(ROOT, 'parity'), { recursive: true });
writeFileSync(
	join(ROOT, 'parity', 'issues.json'),
	JSON.stringify(Object.fromEntries([...map].sort()), null, 2) + '\n'
);
console.log(`mapping written to parity/issues.json (${map.size} entries)`);
if (DRY) console.log('dry run: nothing was created');

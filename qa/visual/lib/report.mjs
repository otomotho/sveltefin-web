// Human-readable visual report: one card per view with the three images side
// by side (baseline / current / diff), the verdict, the diff ratio, the
// html-validate messages and the console errors.

import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { DIFF, PATHS } from '../config.mjs';
import { RULES } from './rules.mjs';

function escapeHtml(value) {
	return String(value ?? '')
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;');
}

function percent(ratio) {
	return `${(ratio * 100).toFixed(3)} %`;
}

function verdictOf(view) {
	if (view.error) return { ok: false, label: 'ERREUR DE RENDU' };
	if (view.comparison?.status === 'missing') return { ok: false, label: 'BASELINE ABSENTE' };
	if (view.comparison?.status === 'error') return { ok: false, label: 'ERREUR DE COMPARAISON' };
	if (view.comparison?.status === 'fail') return { ok: false, label: 'DIFF HORS SEUIL' };
	if (!view.html?.valid) return { ok: false, label: 'HTML INVALIDE' };
	if (view.rules?.failures?.length) return { ok: false, label: 'RÈGLES VISUELLES' };
	if (view.unexpectedConsoleErrors?.length || view.pageErrors?.length)
		return { ok: false, label: 'ERREURS CONSOLE' };
	return { ok: true, label: 'PASS' };
}

function copyAsset(source, target) {
	if (!existsSync(source)) return false;
	mkdirSync(dirname(target), { recursive: true });
	copyFileSync(source, target);
	return true;
}

function assetsFor(view, runId) {
	const base = join(PATHS.report, 'assets', runId);
	const relative = (name) => `assets/${runId}/${view.screen}/${view.view}-${name}.png`;
	const target = (name) => join(base, view.screen, `${view.view}-${name}.png`);
	const baselineSource = join(PATHS.baselines, view.screen, `${view.view}.png`);
	const currentSource = join(PATHS.artifacts, runId, view.screenshot);

	const hasBaseline = copyAsset(baselineSource, target('baseline'));
	const hasCurrent = copyAsset(currentSource, target('current'));
	const hasDiff = view.comparison?.diff
		? copyAsset(join(PATHS.artifacts, runId, view.comparison.diff), target('diff'))
		: false;

	return {
		baseline: hasBaseline ? relative('baseline') : null,
		current: hasCurrent ? relative('current') : null,
		diff: hasDiff ? relative('diff') : null
	};
}

function imageCell(src, label) {
	if (!src) return `<figure class="shot empty"><figcaption>${escapeHtml(label)}</figcaption><p>absent</p></figure>`;
	return `<figure class="shot"><a href="${escapeHtml(src)}"><img loading="lazy" src="${escapeHtml(src)}" alt="${escapeHtml(label)}"></a><figcaption>${escapeHtml(label)}</figcaption></figure>`;
}

function rulesBlock(view) {
	const checks = view.rules?.checks ?? [];
	const failures = view.rules?.failures ?? [];
	if (!checks.length && !failures.length) {
		return '<p class="clean">règles mécaniques : non exécutées</p>';
	}
	const byRule = new Map(checks.map((check) => [check.rule, check]));
	const failingRules = new Set(failures.map((failure) => failure.rule)).size;
	const items = RULES.map((rule) => {
		const check = byRule.get(rule.id);
		const failed = failures.filter((failure) => failure.rule === rule.id);
		const status = failed.length ? 'fail' : (check?.status ?? 'pass');
		const detail = failed.length
			? failed.map((failure) => `<code>${escapeHtml(failure.message)}</code>`).join('<br>')
			: check?.checked
				? `${check.checked} élément(s) vérifié(s)`
				: 'non applicable (aucune cible)';
		return `<li class="${status}"><strong>${escapeHtml(rule.label)}</strong> — attendu : ${escapeHtml(rule.expected)} — ${detail}</li>`;
	}).join('');
	return `
		<details ${failures.length ? 'open' : ''}><summary>règles mécaniques (#123) : ${RULES.length - failingRules}/${RULES.length}</summary>
			<ul class="rules">${items}</ul>
		</details>`;
}

function viewCard(view, runId) {
	const verdict = verdictOf(view);
	const images = assetsFor(view, runId);
	const comparison = view.comparison ?? {};
	const htmlMessages = view.html?.messages ?? [];
	const consoleErrors = [
		...(view.unexpectedConsoleErrors ?? []).map((text) => `console : ${text}`),
		...(view.pageErrors ?? []).map((text) => `pageerror : ${text}`)
	];

	return `
	<section class="card ${verdict.ok ? 'ok' : 'fail'}">
		<header>
			<div>
				<h3>${escapeHtml(view.view)}</h3>
				<p class="meta">${view.viewport.width}×${view.viewport.height} · état <code>${escapeHtml(view.state)}</code></p>
			</div>
			<span class="badge">${escapeHtml(verdict.label)}</span>
		</header>
		<p class="numbers">
			Diff : <strong>${percent(comparison.ratio ?? 0)}</strong>
			(${comparison.changed ?? 0} pixels sur ${comparison.total ?? 0},
			tolérance ${comparison.allowed ?? '—'})
			${comparison.status === 'created' ? ' · baseline créée' : ''}
			${comparison.status === 'updated' ? ' · baseline mise à jour' : ''}
		</p>
		<div class="shots">
			${imageCell(images.baseline, 'baseline')}
			${imageCell(images.current, 'actuel')}
			${imageCell(images.diff, 'diff')}
		</div>
		${rulesBlock(view)}
		${htmlMessages.length ? `<details><summary>html-validate (${htmlMessages.length})</summary><ul>${htmlMessages.map((message) => `<li><code>${escapeHtml(message)}</code></li>`).join('')}</ul></details>` : '<p class="clean">html-validate : 0 erreur</p>'}
		${consoleErrors.length ? `<details open><summary>Erreurs console (${consoleErrors.length})</summary><ul>${consoleErrors.map((message) => `<li><code>${escapeHtml(message)}</code></li>`).join('')}</ul></details>` : '<p class="clean">console : 0 erreur inattendue</p>'}
		${view.error ? `<pre class="error">${escapeHtml(view.error)}</pre>` : ''}
	</section>`;
}

const STYLES = `
:root { color-scheme: dark; --bg:#0f1115; --surface:#171a21; --border:#2a2f3a; --text:#e6e9ef; --muted:#9aa4b2; --ok:#2fbf71; --fail:#e5484d; }
* { box-sizing: border-box; }
body { margin:0; padding:32px; background:var(--bg); color:var(--text); font:15px/1.5 system-ui, sans-serif; }
h1 { margin:0 0 8px; font-size:28px; }
h2 { margin:32px 0 12px; font-size:20px; }
p { margin:0 0 8px; }
code { font-family: ui-monospace, monospace; font-size:0.9em; }
.meta, .numbers { color:var(--muted); }
.summary { padding:16px 20px; background:var(--surface); border:1px solid var(--border); border-radius:12px; }
.summary.pass { border-color:var(--ok); }
.summary.fail { border-color:var(--fail); }
.badge { align-self:flex-start; padding:2px 10px; border-radius:999px; font-size:12px; font-weight:700; letter-spacing:0.04em; }
.card.ok .badge { background:rgba(47,191,113,0.15); color:var(--ok); }
.card.fail .badge { background:rgba(229,72,77,0.18); color:var(--fail); }
.card { margin:0 0 20px; padding:16px; background:var(--surface); border:1px solid var(--border); border-radius:12px; }
.card.fail { border-color:var(--fail); }
.card header { display:flex; justify-content:space-between; gap:16px; margin-bottom:8px; }
.card h3 { margin:0; font-size:18px; }
.shots { display:grid; grid-template-columns:repeat(3, minmax(0,1fr)); gap:12px; margin-top:12px; }
.shot { margin:0; padding:8px; background:var(--bg); border:1px solid var(--border); border-radius:8px; }
.shot img { display:block; width:100%; height:auto; border-radius:4px; }
.shot figcaption { margin-top:6px; color:var(--muted); font-size:12px; text-transform:uppercase; letter-spacing:0.06em; }
.shot.empty p { color:var(--fail); }
.clean { color:var(--ok); }
.rules { margin:8px 0 0; padding-left:20px; }
.rules li.fail { color:var(--fail); }
.rules li.fail code { color:var(--fail); }
details { margin-top:10px; color:var(--muted); }
ul { margin:8px 0 0; padding-left:20px; }
pre.error { padding:12px; overflow:auto; background:#241417; border:1px solid var(--fail); border-radius:8px; color:#ffb4b4; white-space:pre-wrap; }
table { width:100%; border-collapse:collapse; margin-top:12px; }
th, td { padding:8px 10px; border-bottom:1px solid var(--border); text-align:left; }
th { color:var(--muted); font-size:12px; text-transform:uppercase; letter-spacing:0.06em; }
`;

export function writeReport({ runId, payload, environment, reason, selftest = [] }) {
	const views = payload.screens.flatMap((screen) => screen.views);
	const verdicts = views.map((view) => ({ view, verdict: verdictOf(view) }));
	const failed = verdicts.filter((entry) => !entry.verdict.ok);
	const passed = failed.length === 0;

	mkdirSync(PATHS.report, { recursive: true });
	const rows = views
		.map((view) => {
			const verdict = verdictOf(view);
			return `<tr><td>${escapeHtml(view.screen)}</td><td>${escapeHtml(view.view)}</td><td>${escapeHtml(verdict.label)}</td><td>${percent(view.comparison?.ratio ?? 0)}</td><td>${(view.html?.messages ?? []).length}</td></tr>`;
		})
		.join('\n');

	const html = `<!DOCTYPE html>
<html lang="fr">
<head>
	<meta charset="utf-8">
	<meta name="viewport" content="width=device-width, initial-scale=1">
	<title>Porte visuelle — ${escapeHtml(runId)}</title>
	<style>${STYLES}</style>
</head>
<body>
	<h1>Porte visuelle — ${passed ? 'PASS' : 'FAIL'}</h1>
	<div class="summary ${passed ? 'pass' : 'fail'}">
		<p><strong>Run</strong> : <code>${escapeHtml(runId)}</code></p>
		<p><strong>Environnement</strong> : ${escapeHtml(environment)}</p>
		<p><strong>Seuils</strong> : delta canal ≤ ${DIFF.channelThreshold}/255, pixels modifiés ≤ ${percent(DIFF.maxDiffRatio)} (plancher ${DIFF.maxDiffPixels})</p>
		${reason ? `<p><strong>Justification de baseline</strong> : ${escapeHtml(reason)}</p>` : ''}
		${selftest.length ? `<p><strong>Preuve négative</strong> : mutation temporaire <code>${escapeHtml(selftest.join(', '))}</code> (appliquée après la capture, diff à 0)</p>` : ''}
		<p>${views.length} vue(s) · ${failed.length} échec(s) · ${RULES.length} règles mécaniques par vue</p>
	</div>
	<h2>Verdicts</h2>
	<table>
		<thead><tr><th>Écran</th><th>Vue</th><th>Verdict</th><th>Diff</th><th>html-validate</th></tr></thead>
		<tbody>${rows}</tbody>
	</table>
	${payload.screens
		.map(
			(screen) => `<h2>${escapeHtml(screen.title)} <code>${escapeHtml(screen.id)}</code></h2>${screen.views
				.map((view) => viewCard(view, runId))
				.join('\n')}`
		)
		.join('\n')}
</body>
</html>
`;

	writeFileSync(join(PATHS.report, 'index.html'), html, 'utf8');
	writeFileSync(
		join(PATHS.report, 'report.json'),
		`${JSON.stringify({ runId, environment, reason, thresholds: DIFF, passed, views }, null, 2)}\n`,
		'utf8'
	);

	return {
		passed,
		failed: failed.length,
		views: views.length,
		// One plain-object entry per failing view, so the orchestrator can print
		// an actionable line on stdout without opening the HTML artifact.
		failures: failed.map(({ view, verdict }) => ({
			screen: view.screen,
			view: view.view,
			label: verdict.label,
			changed: view.comparison?.changed ?? 0,
			total: view.comparison?.total ?? 0,
			ratio: view.comparison?.ratio ?? 0,
			diff: view.comparison?.diff ?? null,
			htmlErrors: (view.html?.messages ?? []).length,
			message: view.comparison?.message ?? null
		}))
	};
}

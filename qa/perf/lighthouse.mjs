#!/usr/bin/env node
// Lighthouse CI local (issue #75).
//
// Démarre `qa/perf/server.mjs` (build + API simulée, gzip comme en production),
// puis joue `lhci autorun` une fois par écran et par profil : accueil, détail,
// lecture en desktop puis en mobile (Slow 4G + CPU ×4).
//
// Pourquoi une invocation par écran : le routage est en hash et la page de seed
// redirige vers `/web/`. Lighthouse ne voit donc qu'une seule URL finale et
// `assertMatrix` ne peut pas distinguer les trois écrans. Une invocation par
// écran permet une assertion globale `categories:performance` avec le seuil de
// cet écran (`perf/budgets.json` → `lighthouse`).
//
// Usage :
//   node qa/perf/lighthouse.mjs
//   CHROME_PATH=/chemin/chrome node qa/perf/lighthouse.mjs   # sinon Chromium Playwright
//
// Le serveur est arrêté même en cas d'échec ; aucun processus ne survit.

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const PORT = 8099;
const REPORT = join(process.cwd(), 'perf/report');
const BUN = process.env.BUN ?? 'bun';
const budgets = JSON.parse(readFileSync('perf/budgets.json', 'utf8'));
const ROUTES = ['home', 'details', 'video'];
const PROFILES = {
	desktop: { settings: { preset: 'desktop' } },
	mobile: { settings: {} }
};

function chromePath() {
	if (process.env.CHROME_PATH) return process.env.CHROME_PATH;

	const root = process.env.PLAYWRIGHT_BROWSERS_PATH ?? '';
	if (root && existsSync(root)) {
		const candidates = readdirSync(root)
			.filter((entry) => entry.startsWith('chromium-'))
			.sort()
			.reverse();
		for (const entry of candidates) {
			for (const relative of [
				'chrome-linux64/chrome',
				'chrome-linux/chrome',
				'chrome-mac/Chromium.app/Contents/MacOS/Chromium'
			]) {
				const candidate = join(root, entry, relative);
				if (existsSync(candidate)) return candidate;
			}
		}
	}

	return undefined;
}

async function waitForHealth(deadlineMs = 20_000) {
	const deadline = Date.now() + deadlineMs;
	while (Date.now() < deadline) {
		try {
			const response = await fetch(`http://127.0.0.1:${PORT}/__perf/health`);
			if (response.ok) return;
		} catch {
			// pas encore prêt
		}
		await new Promise((resolve) => setTimeout(resolve, 250));
	}
	throw new Error(`serveur de perf injoignable sur ${PORT} après ${deadlineMs} ms`);
}

function writeConfig(profile, route, threshold) {
	const config = {
		ci: {
			collect: {
				url: [`http://127.0.0.1:${PORT}/__perf/seed?to=${route}`],
				// Trois runs et médiane : avec deux runs, un outlier (0,4 au lieu de
				// 0,79 sur un runner chargé) fait tomber la médiane sous le seuil.
				// Le seuil ne bouge pas ; on élimine seulement le bruit d'un run.
				numberOfRuns: 3,
				settings: {
					...PROFILES[profile].settings,
					chromeFlags: '--headless=new --no-sandbox --disable-dev-shm-usage'
				}
			},
			assert: {
				assertions: {
					'categories:performance': [
						'error',
						{ minScore: threshold, aggregationMethod: 'median' }
					]
				}
			},
			upload: {
				target: 'filesystem',
				outputDir: `perf/report/lighthouse-${profile}-${route}`
			}
		}
	};
	const path = join(tmpdir(), `lhci-${profile}-${route}.json`);
	writeFileSync(path, JSON.stringify(config, null, '\t'), 'utf8');
	return path;
}

mkdirSync(REPORT, { recursive: true });

const server = spawn(BUN, ['qa/perf/server.mjs', '--port', String(PORT), '--gzip'], {
	stdio: ['ignore', 'pipe', 'pipe']
});
let serverLog = '';
server.stdout.on('data', (chunk) => (serverLog += chunk));
server.stderr.on('data', (chunk) => (serverLog += chunk));

const chrome = chromePath();
if (!chrome) {
	console.warn('[lighthouse] CHROME_PATH absent et aucun Chromium Playwright trouvé.');
} else {
	console.log(`[lighthouse] Chromium : ${chrome}`);
}

let failed = false;
try {
	await waitForHealth();

	for (const profile of Object.keys(PROFILES)) {
		for (const route of ROUTES) {
			const threshold = budgets.lighthouse[profile][route];
			console.log(
				`\n[lighthouse] ${profile} / ${route} — seuil performance ≥ ${threshold}`
			);
			const config = writeConfig(profile, route, threshold);
			const run = spawnSync(
				process.execPath,
				['./node_modules/@lhci/cli/src/cli.js', 'autorun', `--config=${config}`],
				{
					encoding: 'utf8',
					timeout: 10 * 60_000,
					env: { ...process.env, CHROME_PATH: chrome ?? '' }
				}
			);
			writeFileSync(
				join(REPORT, `lighthouse-${profile}-${route}.log`),
				`${run.stdout}${run.stderr}`,
				'utf8'
			);
			process.stdout.write(run.stdout ?? '');
			process.stderr.write(run.stderr ?? '');
			if (run.status !== 0) failed = true;
		}
	}
} finally {
	server.kill('SIGTERM');
	writeFileSync(join(REPORT, 'perf-server.log'), serverLog, 'utf8');
}

process.exit(failed ? 1 : 0);

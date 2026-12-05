#!/usr/bin/env node
// Comparaison mesurée avec la référence (issue #75).
//
// Même machine, même navigateur, même serveur Jellyfin : notre build (servi par
// le nginx de parité) et `jellyfin-web` au commit épinglé de `version.json` (image de référence déjà
// construite pour `qa/parity`) sont mesurés dos à dos sur l'accueil et le
// détail. Les métriques sont collectées dans la page (LCP, CLS, TBT = somme
// des long tasks > 50 ms) et le poids transféré par les réponses du client.
//
// La stack tourne sur l'hôte Docker (10.50.20.12 par défaut), le navigateur sur
// le poste : deux tunnels SSH exposent les deux clients en local.
//
// Usage :
//   node qa/perf/compare.mjs --host thomo@10.50.20.12
//   node qa/perf/compare.mjs --host thomo@10.50.20.12 --skip-build --skip-fixtures
//
// Sortie : perf/report/comparison.json + tableau markdown sur stdout.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { chromium } from 'playwright';

import { REFERENCE } from '../parity/lib/config.mjs';
import { credentialsFor } from '../parity/lib/ids.mjs';
import { Host, Tunnel, findFreePort } from '../parity/lib/host.mjs';
import { ParityStack } from '../parity/lib/orchestrate.mjs';
import home from '../parity/scenarios/home.mjs';
import login from '../parity/scenarios/login.mjs';

const REPORT = join(process.cwd(), 'perf/report');
const VIEWPORTS = [
	{ name: 'desktop', width: 1440, height: 900 },
	{ name: 'mobile', width: 390, height: 844, isMobile: true, hasTouch: true }
];

function parseArgs(argv) {
	const args = { host: process.env.PERF_HOST ?? '', 'skip-build': false, 'skip-fixtures': false };
	for (let index = 0; index < argv.length; index += 1) {
		const token = argv[index];
		if (!token.startsWith('--')) continue;
		const key = token.slice(2);
		const next = argv[index + 1];
		if (next === undefined || next.startsWith('--')) args[key] = true;
		else {
			args[key] = next;
			index += 1;
		}
	}
	return args;
}

function stamp() {
	return new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
}

function log(message) {
	console.log(`[perf-compare] ${message}`);
}

function build(root, skip) {
	if (skip) {
		if (!existsSync(join(root, 'build/index.html')))
			throw new Error('--skip-build sans build/index.html');
		log('build réutilisé');
		return;
	}
	log('build Sveltefin (bun run build)');
	const run = spawnSync('bun', ['run', 'build'], {
		cwd: root,
		encoding: 'utf8',
		timeout: 10 * 60_000,
		maxBuffer: 32 * 1024 * 1024
	});
	if (run.status !== 0) {
		throw new Error(`build échoué :\n${(run.stderr || run.stdout || '').slice(-3000)}`);
	}
}

/**
 * Marqueurs « écran prêt » de chaque client. L'accueil attend la dernière
 * section (données chargées), le détail attend la page de l'item.
 */
const SELECTORS = {
	reference: {
		home: home.drivers.reference.homeReady,
		details: '#itemDetailPage'
	},
	sveltefin: {
		home: home.drivers.sveltefin.homeReady,
		details: '[data-testid="details-page"]'
	}
};

function initScript() {
	return ({ serverId, serverName, address, client, autoLogin }) => {
		// Ne sème que la première fois : après la connexion, le client écrit sa
		// session (jeton) dans la même clé. La réécrire la déconnecterait.
		if (localStorage.getItem('jellyfin_credentials')) return;
		localStorage.setItem(
			'jellyfin_credentials',
			JSON.stringify({
				Servers: [
					{
						Id: serverId,
						Name: serverName,
						ManualAddress: address,
						LastConnectionMode: 2,
						DateLastAccessed: 1,
					}
				]
			})
		);
		if (!localStorage.getItem('_deviceId2')) localStorage.setItem('_deviceId2', `perf-${client}`);
		localStorage.setItem('language', 'fr');
		localStorage.setItem('enableAutoLogin', autoLogin ? 'true' : 'false');
		localStorage.setItem('appTheme', 'dark');
	};
}

/** Compteurs côté page : LCP, CLS sans saisie, TBT via long tasks. */
function metricsScript() {
	const state = { lcp: 0, cls: 0, tbt: 0 };
	globalThis.__perfMetrics = state;
	try {
		new PerformanceObserver((list) => {
			for (const entry of list.getEntries()) state.lcp = entry.startTime;
		}).observe({ type: 'largest-contentful-paint', buffered: true });
		new PerformanceObserver((list) => {
			for (const entry of list.getEntries())
				if (!entry.hadRecentInput) state.cls += entry.value;
		}).observe({ type: 'layout-shift', buffered: true });
		new PerformanceObserver((list) => {
			for (const entry of list.getEntries()) state.tbt += Math.max(0, entry.duration - 50);
		}).observe({ type: 'longtask', buffered: true });
	} catch {
		// Type d'entrée indisponible : les métriques restent à 0.
	}
}

async function measure(browser, { origin, client, route, itemId, credentials, viewport }) {
	const context = await browser.newContext({
		viewport: { width: viewport.width, height: viewport.height },
		isMobile: Boolean(viewport.isMobile),
		hasTouch: Boolean(viewport.hasTouch),
		locale: 'fr-FR',
		colorScheme: 'dark',
		serviceWorkers: 'block'
	});
	const page = await context.newPage();
	await page.addInitScript(initScript(), {
		serverId: credentials.serverId,
		serverName: credentials.serverName,
		address: origin,
		client,
		autoLogin: true
	});
	await page.addInitScript(metricsScript);

	let transferred = 0;
	page.on('response', (response) => {
		const url = new URL(response.url());
		if (url.origin !== origin) return;
		const length = Number(response.headers()['content-length'] ?? 0);
		transferred += Number.isFinite(length) ? length : 0;
	});

	const ready = SELECTORS[client][route];
	const target = route === 'home' ? `${origin}/web/` : `${origin}/web/#/details?id=${itemId}`;

	// Premier passage : connexion réelle par le formulaire (mêmes drivers que la
	// porte de parité), pour que les deux clients écrivent leur session dans
	// `localStorage` avant la navigation mesurée.
	const driver = login.drivers[client];
	await page.goto(`${origin}/web/`, { waitUntil: 'domcontentloaded' });
	await driver.reachLogin(page);
	await page.locator(driver.locators.username).fill(credentials.username);
	await page.locator(driver.locators.password).fill(credentials.password);
	await page.locator(driver.locators.submit).click();
	await page
		.locator(SELECTORS[client].home)
		.first()
		.waitFor({ state: 'visible', timeout: 40_000 });

	// Passage mesuré : document neuf, session déjà persistée.
	transferred = 0;
	await page.goto(target, { waitUntil: 'domcontentloaded' });
	try {
		await page.locator(ready).first().waitFor({ state: 'visible', timeout: 30_000 });
	} catch (error) {
		const debug = join(REPORT, `debug-${client}-${route}-${viewport.name}.png`);
		await page.screenshot({ path: debug }).catch(() => undefined);
		const text = await page.locator('body').innerText().catch(() => '');
		throw new Error(
			`${client}/${route}/${viewport.name}: marqueur ${ready} absent.\n` +
				`URL ${page.url()}\nCapture ${debug}\n${text.slice(0, 800)}\n${error.message}`,
			{ cause: error }
		);
	}
	await page.waitForTimeout(1_500);

	const metrics = await page.evaluate(() => globalThis.__perfMetrics ?? { lcp: 0, cls: 0, tbt: 0 });
	await context.close();

	return {
		client,
		route,
		viewport: viewport.name,
		lcpMs: Math.round(metrics.lcp),
		cls: Number(metrics.cls.toFixed(3)),
		tbtMs: Math.round(metrics.tbt),
		transferredBytes: transferred
	};
}

async function main() {
	const args = parseArgs(process.argv.slice(2));
	const root = process.cwd();
	const runId = `${stamp()}-perf`;
	const artifactDir = join(root, 'qa/perf/artifacts', runId);
	mkdirSync(join(artifactDir, 'logs'), { recursive: true });
	mkdirSync(REPORT, { recursive: true });

	build(root, Boolean(args['skip-build']));

	const host = new Host({ ssh: args.host });
	const remoteRoot = `/tmp/sveltefin-perf-${runId}`;
	const local = !host.ssh;
	const qaDir = local ? join(root, 'qa') : join(remoteRoot, 'qa');
	const parityDir = local ? join(root, 'qa/parity') : join(remoteRoot, 'qa/parity');
	const buildDir = local ? join(root, 'build') : join(remoteRoot, 'build');
	const workDir = `${remoteRoot}/work`;
	const project = `sveltefin-perf-${runId.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
	const idsPath = join(artifactDir, 'ids.json');

	if (!local) {
		host.run(`rm -rf ${remoteRoot} && mkdir -p ${remoteRoot}`);
		log(`transfert de qa/ et build/ vers ${args.host}:${remoteRoot}`);
		host.copyDir(join(root, 'qa'), qaDir, ['qa/ids.json', 'qa/parity/artifacts', 'qa/visual/artifacts']);
		host.copyDir(join(root, 'build'), buildDir);
	}

	const stack = new ParityStack({
		host,
		qaDir,
		parityDir,
		buildDir,
		workDir,
		project,
		artifactDir,
		log
	});

	const mediaCache = `${host.run('printf %s "$HOME"').stdout.trim()}/.cache/sveltefin-parity/media`;
	let tunnel = null;
	let browser = null;
	try {
		await stack.prepare({
			mediaCacheDir: mediaCache,
			skipFixtures: Boolean(args['skip-fixtures'])
		});
		const ports = await stack.up();
		const ids = stack.provision(idsPath);
		const credentials = credentialsFor(ids);
		const itemId =
			ids.items?.movies?.h264_1080p?.Id ?? ids.items?.movies?.h264_1080p?.id ?? null;
		if (!itemId) throw new Error(`ids.json sans items.movie1080 : ${JSON.stringify(Object.keys(ids))}`);

		const localReference = await findFreePort();
		const localSveltefin = await findFreePort();
		tunnel = new Tunnel({
			host,
			forwards: [
				{ local: localReference, remote: ports.reference },
				{ local: localSveltefin, remote: ports.sveltefin }
			]
		});
		await tunnel.open();

		browser = await chromium.launch();
		const rows = [];
		for (const viewport of VIEWPORTS) {
			for (const [client, port] of [
				['reference', localReference],
				['sveltefin', localSveltefin]
			]) {
				for (const route of ['home', 'details']) {
					const origin = `http://127.0.0.1:${port}`;
					log(`${viewport.name} / ${client} / ${route}`);
					rows.push(
						await measure(browser, {
							origin,
							client,
							route,
							itemId,
							credentials,
							viewport
						})
					);
				}
			}
		}

		writeFileSync(
			join(REPORT, 'comparison.json'),
			JSON.stringify({ reference: REFERENCE.short, measured: new Date().toISOString(), rows }, null, 2)
		);

		const header =
			'| Vue | Écran | Client | LCP | TBT | CLS | Transféré |\n|---|---|---|---|---|---|---|';
		const lines = rows.map(
			(row) =>
				`| ${row.viewport} | ${row.route} | ${row.client} | ${row.lcpMs} ms | ${row.tbtMs} ms | ${row.cls} | ${(row.transferredBytes / 1024).toFixed(0)} Kio |`
		);
		console.log(`\n${header}\n${lines.join('\n')}\n`);
	} finally {
		if (browser) await browser.close().catch(() => undefined);
		if (tunnel) tunnel.close();
		await stack.down().catch((error) => console.error(`[perf-compare] teardown: ${error.message}`));
	}

	if (!local) host.run(`rm -rf ${remoteRoot}`, { allowFailure: true });
}

await main();

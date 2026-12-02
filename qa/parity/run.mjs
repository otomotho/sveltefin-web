#!/usr/bin/env node
// Dual-run parity harness — one scenario, two clients, one Jellyfin server.
//
//   node qa/parity/run.mjs --scenario login
//   node qa/parity/run.mjs --scenario login --host thomo@10.50.20.12
//   node qa/parity/run.mjs --list
//
// The run is self-contained: it provisions a cold server, builds both clients,
// plays the scenario with Playwright, compares traces, writes
// qa/parity/artifacts/<run>/report.{md,json}, then tears everything down and
// verifies zero residue. Any mismatch (or any external request) exits 1.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';

import { CLIENT_LABELS, CLIENT_IDS, IMAGES, PATHS, REFERENCE, VIEWPORTS } from './lib/config.mjs';
import { compareApi, compareDom } from './lib/compare.mjs';
import { credentialsFor, IdsError } from './lib/ids.mjs';
import { Host, Tunnel, findFreePort, sh as q } from './lib/host.mjs';
import { ParityStack } from './lib/orchestrate.mjs';
import { runClientScenario } from './lib/browser.mjs';
import { writeReport } from './lib/report.mjs';
import { getScenario, listScenarios } from './scenarios/index.mjs';

function parseArgs(argv) {
	const args = {};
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

function nowStamp() {
	return new Date()
		.toISOString()
		.replace(/[-:]/g, '')
		.replace(/\.\d+Z$/, 'Z');
}

function log(message) {
	console.log(`[parity] ${message}`);
}

function buildSveltefin(root, artifactDir, skip) {
	if (skip) {
		if (!existsSync(join(root, 'build/index.html'))) {
			throw new Error(
				'--skip-build demandé mais build/index.html est absent : lance `npm run build`.'
			);
		}
		log('build Sveltefin réutilisé (--skip-build)');
		return;
	}
	log('build Sveltefin (npm run build)');
	const result = spawnSync('npm', ['run', 'build'], {
		cwd: root,
		encoding: 'utf8',
		timeout: 10 * 60_000,
		maxBuffer: 32 * 1024 * 1024
	});
	writeFileSync(
		join(artifactDir, 'logs/sveltefin-build.log'),
		(result.stdout ?? '') + (result.stderr ?? ''),
		'utf8'
	);
	if (result.status !== 0) {
		throw new Error(
			`build Sveltefin échoué :\n${(result.stderr || result.stdout || '').slice(-3000)}`
		);
	}
	if (!existsSync(join(root, 'build/index.html')))
		throw new Error('build/index.html absent après npm run build');
}

function printList() {
	for (const scenario of listScenarios()) {
		const suffix = scenario.status === 'pending' ? ` — en attente : ${scenario.reason}` : '';
		console.log(
			`${scenario.status.padEnd(8)} ${scenario.id.padEnd(10)} ${scenario.title}${suffix}`
		);
	}
}

async function main() {
	const args = parseArgs(process.argv.slice(2));
	if (args.help) {
		printHelp();
		return 0;
	}
	if (args.list) {
		printList();
		return 0;
	}

	const scenario = getScenario(args.scenario ?? 'login');
	if (scenario.status === 'pending') {
		console.error(`[parity] scénario « ${scenario.id} » déclaré mais PAS encore exécutable :`);
		console.error(`[parity] ${scenario.reason}`);
		return 2;
	}

	const root = PATHS.root;
	const ssh = args.host || process.env.PARITY_HOST || process.env.DROPIN_HOST || '';
	const host = new Host({ ssh });
	const runId = `${nowStamp()}-${scenario.id}`;
	const artifactDir = join(PATHS.artifacts, runId);
	mkdirSync(join(artifactDir, 'screenshots'), { recursive: true });
	mkdirSync(join(artifactDir, 'logs'), { recursive: true });

	const idsPath = args.ids ? args.ids : PATHS.ids;
	const project = `sveltefin-parity-${runId.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
	const timings = {};
	const startedAt = Date.now();
	let mark = startedAt;
	const lap = (name) => {
		timings[name] = Date.now() - mark;
		mark = Date.now();
	};

	const local = !ssh;
	const remoteRoot = local ? join(artifactDir, '_work') : `/tmp/sveltefin-parity-${runId}`;
	const qaDir = local ? join(root, 'qa') : join(remoteRoot, 'qa');
	const parityDir = local ? join(root, 'qa/parity') : join(remoteRoot, 'qa/parity');
	const buildDir = local ? join(root, 'build') : join(remoteRoot, 'build');
	const workDir = local ? join(remoteRoot, 'work') : join(remoteRoot, 'work');
	const mediaCache = args['media-cache']
		? String(args['media-cache'])
		: `${host.run('printf %s "$HOME"').stdout.trim()}/.cache/sveltefin-parity/media`;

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

	if (local) resetDir(remoteRoot);
	buildSveltefin(root, artifactDir, Boolean(args['skip-build']));
	lap('build');

	let tunnel = null;
	let browser = null;
	let results = [];
	let comparison = [];
	let residue;
	let ids = null;
	let fatal = null;

	try {
		if (ssh) {
			log(`transfert de qa/ et build/ vers ${ssh}:${remoteRoot}`);
			const parent = remoteRoot;
			host.run(`rm -rf ${q(parent)} && mkdir -p ${q(parent)}`);
			host.copyDir(join(root, 'qa'), join(remoteRoot, 'qa'), [
				'qa/parity/artifacts',
				'qa/ids.json'
			]);
			host.copyDir(join(root, 'build'), join(remoteRoot, 'build'));
		}

		await stack.prepare({
			mediaCacheDir: mediaCache,
			skipFixtures: Boolean(args['skip-fixtures'])
		});
		lap('préparation (images, fixtures)');

		log(`démarrage de la stack ${project}`);
		const ports = await stack.up();
		lap('démarrage serveur');

		log('provisionnement du serveur jetable');
		ids = stack.provision(idsPath);
		lap('provisionnement');

		const credentials = credentialsFor(ids);

		// Browser origins: direct loopback in local mode, SSH tunnels otherwise.
		let referenceOrigin = `http://127.0.0.1:${ports.reference}`;
		let sveltefinOrigin = `http://127.0.0.1:${ports.sveltefin}`;
		if (ssh) {
			const referenceLocal = await findFreePort();
			const sveltefinLocal = await findFreePort();
			tunnel = new Tunnel({
				host,
				forwards: [
					{ local: referenceLocal, remote: ports.reference },
					{ local: sveltefinLocal, remote: ports.sveltefin }
				],
				workDir: artifactDir
			});
			await tunnel.open();
			referenceOrigin = `http://127.0.0.1:${referenceLocal}`;
			sveltefinOrigin = `http://127.0.0.1:${sveltefinLocal}`;
		}
		const origins = { reference: referenceOrigin, sveltefin: sveltefinOrigin };

		browser = await chromium.launch({
			headless: true,
			args: [
				// Belt and braces: even without the request router, no hostname
				// other than loopback can resolve. No external access is possible.
				'--host-resolver-rules=MAP * 0.0.0.0, EXCLUDE 127.0.0.1',
				'--disable-background-networking'
			]
		});
		log('chromium prêt');

		for (const viewport of VIEWPORTS) {
			const byClient = {};
			for (const client of CLIENT_IDS) {
				log(`scénario ${scenario.id} — ${CLIENT_LABELS[client]} — ${viewport.name}`);
				byClient[client] = await runClientScenario({
					browser,
					scenario,
					client,
					origin: origins[client],
					credentials,
					viewport,
					screenshotDir: join(artifactDir, 'screenshots')
				});
				results.push(byClient[client]);
			}

			const api = compareApi({
				reference: byClient.reference.trace,
				sveltefin: byClient.sveltefin.trace,
				api: scenario.api,
				masks: (scenario.masks ?? []).map((pattern) => new RegExp(pattern, 'g'))
			});
			const dom = compareDom({
				reference: byClient.reference.dom,
				sveltefin: byClient.sveltefin.dom,
				probes: scenario.probes,
				masks: (scenario.masks ?? []).map((pattern) => new RegExp(pattern, 'g'))
			});
			comparison.push({ viewport: viewport.name, api, dom });
			log(`${viewport.name} — API ${api.status.toUpperCase()}, DOM ${dom.status.toUpperCase()}`);
		}
		lap('exécution Playwright');
	} catch (error) {
		fatal = error;
		timings['échec après'] = Date.now() - mark;
	} finally {
		if (browser) await browser.close().catch(() => {});
		tunnel?.close();
		await stack.down();
		lap('arrêt serveur');

		if (!args['keep-work']) {
			if (local) rmSync(remoteRoot, { recursive: true, force: true });
			else host.run(`rm -rf ${q(remoteRoot)}`, { allowFailure: true });
		}
		residue = stack.residue();
		lap('nettoyage');
	}

	const run = {
		id: runId,
		startedAt: new Date(startedAt).toISOString(),
		durationMs: Date.now() - startedAt,
		artifactDir,
		timingsMs: timings
	};
	const environment = {
		mode: host.mode,
		referenceCommit: `${REFERENCE.short} (${REFERENCE.commit})`,
		referenceImage: IMAGES.reference,
		project
	};
	const server = ids
		? { id: ids.server.id, name: ids.server.name, version: ids.server.version }
		: { id: 'inconnu', name: 'inconnu', version: 'inconnu' };

	if (
		fatal ||
		comparison.length === 0 ||
		!comparison.every((entry) => entry.api.status === 'pass' && entry.dom.status === 'pass') ||
		!residue.clean
	) {
		const failure = fatal
			? `\n\n## Erreur\n\n\`\`\`text\n${fatal.stack || fatal.message}\n\`\`\`\n`
			: '';
		writeFailureReport({
			run,
			scenario,
			fatal,
			failure,
			results,
			comparison,
			server,
			environment,
			residue
		});
		const reportPath = join(artifactDir, 'report.md');
		console.error(`[parity] ÉCHEC — rapport : ${reportPath}`);
		if (fatal) console.error(`[parity] ${fatal.stack || fatal.message}`);
		for (const entry of comparison) {
			for (const mismatch of entry.api.mismatches) {
				console.error(`[parity] ${entry.viewport} API ${JSON.stringify(mismatch)}`);
			}
			for (const mismatch of entry.dom.mismatches) {
				console.error(`[parity] ${entry.viewport} DOM ${JSON.stringify(mismatch)}`);
			}
		}
		if (!residue.clean) console.error(`[parity] résidus : ${residue.details.join(', ')}`);
		return 1;
	}

	const report = writeReport({ run, scenario, results, comparison, server, environment, residue });
	console.log('');
	console.log(
		`[parity] PASS — ${comparison.length} viewport(s), ${(run.durationMs / 1000).toFixed(1)} s`
	);
	for (const entry of comparison) {
		console.log(
			`[parity] ${entry.viewport}: API ${entry.api.reference.length} appels comparés, DOM ${entry.dom.rows.length} sondes`
		);
	}
	console.log(`[parity] rapport : ${report.reportPath}`);
	for (const [name, ms] of Object.entries(timings)) {
		console.log(`[parity]   ${name.padEnd(32)} ${(ms / 1000).toFixed(1)} s`);
	}
	return report.status === 'pass' ? 0 : 1;
}

function writeFailureReport({
	run,
	scenario,
	fatal,
	failure,
	results,
	comparison,
	server,
	environment,
	residue
}) {
	const lines = [
		`# Parité dual-run — scénario \`${scenario.id}\``,
		'',
		`- **Verdict** : FAIL`,
		`- **Run** : \`${run.id}\``,
		`- **Mode Docker** : ${environment.mode}`,
		'',
		'## Comparaison',
		''
	];
	for (const entry of comparison) {
		lines.push(`### ${entry.viewport}`);
		lines.push(`- API : ${entry.api.status.toUpperCase()}`);
		for (const mismatch of entry.api.mismatches) {
			lines.push(
				`  - appel #${mismatch.index} : attendu ${JSON.stringify(mismatch.expected)}, obtenu ${JSON.stringify(mismatch.actual)}`
			);
		}
		lines.push(`- DOM : ${entry.dom.status.toUpperCase()}`);
		for (const mismatch of entry.dom.mismatches) {
			lines.push(
				`  - ${mismatch.phase}.${mismatch.id} : attendu ${JSON.stringify(mismatch.expected)}, obtenu ${JSON.stringify(mismatch.actual)}`
			);
		}
		lines.push('');
	}
	if (failure) lines.push(failure);
	lines.push(`- Résidus : ${residue.clean ? 'aucun' : residue.details.join(', ')}`);
	lines.push('');

	writeFileSync(join(run.artifactDir, 'report.md'), `${lines.join('\n')}\n`, 'utf8');
	writeFileSync(
		join(run.artifactDir, 'report.json'),
		`${JSON.stringify({ run, scenario: scenario.id, server, environment, results, comparison, residue, error: fatal ? String(fatal.stack || fatal.message) : null }, null, 2)}\n`,
		'utf8'
	);
}

function resetDir(path) {
	rmSync(path, { recursive: true, force: true });
	mkdirSync(path, { recursive: true });
}

function printHelp() {
	console.log(`Usage : node qa/parity/run.mjs [options]

  --scenario <id>    scénario à jouer (défaut : login)
  --list             liste les scénarios et leur statut
  --host <user@hôte> Docker via SSH (défaut : $PARITY_HOST/$DROPIN_HOST, sinon local)
  --skip-build       réutilise build/ au lieu de relancer npm run build
  --skip-fixtures    ne régénère pas la médiathèque (déjà en cache)
  --media-cache <d>  cache des fixtures sur l'hôte (défaut : ~/.cache/sveltefin-parity/media)
  --ids <chemin>     fichier ids.json à produire/lire (défaut : qa/ids.json)
  --keep-work        conserve la stack et les fichiers de travail (debug, non propre)

Le harnais échoue clairement si qa/ids.json n'existe pas après le provisioning
ou si le serveur ne devient pas Healthy.`);
}

try {
	const code = await main();
	process.exitCode = code;
} catch (error) {
	if (error instanceof IdsError) {
		console.error(`[parity] ${error.message}`);
	} else {
		console.error(`[parity] ERREUR: ${error.stack || error.message}`);
	}
	process.exitCode = 1;
}

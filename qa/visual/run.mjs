#!/usr/bin/env node
// Visual gate — deterministic captures of our own build, HTML validation on the
// rendered DOM, versioned baselines, bounded pixel diff, human report.
//
//   node qa/visual/run.mjs --host thomo@10.50.20.12
//   node qa/visual/run.mjs --list
//   node qa/visual/run.mjs --screen login --view initial-1440x900
//   node qa/visual/run.mjs --update-baselines --reason "écran login refondu (#82)"
//
// The stack (disposable Jellyfin + fixtures + our static build) is the one
// from qa/parity: same Compose files, same provisioning, same teardown. The
// browser runs in the pinned Playwright image on the Docker host, so captures
// are made in one fixed linux/amd64 environment whatever the workstation.

import { spawnSync } from 'node:child_process';
import {
	cpSync,
	existsSync,
	mkdirSync,
	readFileSync,
	rmSync,
	writeFileSync
} from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

import { Host, sh as q } from '../parity/lib/host.mjs';
import { getScreen, listScreens } from './screens/index.mjs';
import { PATHS, VISUAL_IMAGE } from './config.mjs';
import { RULE_IDS, parseRuleList } from './lib/rules.mjs';
import { VisualStack } from './lib/stack.mjs';
import { createValidator, messagesOf } from './lib/validate.mjs';
import { writeReport } from './lib/report.mjs';

const SSH_OPTS = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10'];

// Locate the Playwright packages wherever the package manager hoisted them
// (bun and npm do not always agree). Only these two are mounted in the image:
// the browser itself comes from the pinned Docker image.
const require = createRequire(import.meta.url);
const PLAYWRIGHT_PACKAGES = ['playwright', 'playwright-core'].map((name) => ({
	name,
	dir: dirname(require.resolve(name))
}));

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
	console.log(`[visual] ${message}`);
}

function buildApp(root, artifactDir, skip) {
	if (skip) {
		if (!existsSync(join(root, 'build/index.html'))) {
			throw new Error('--skip-build demandé mais build/index.html est absent : lance `npm run build`.');
		}
		log('build réutilisé (--skip-build)');
		return;
	}
	log('build (npm run build)');
	const result = spawnSync('npm', ['run', 'build'], {
		cwd: root,
		encoding: 'utf8',
		timeout: 10 * 60_000,
		maxBuffer: 32 * 1024 * 1024
	});
	writeFileSync(
		join(artifactDir, 'logs/build.log'),
		(result.stdout ?? '') + (result.stderr ?? ''),
		'utf8'
	);
	if (result.status !== 0) {
		throw new Error(`build échoué :\n${(result.stderr || result.stdout || '').slice(-3000)}`);
	}
	if (!existsSync(join(root, 'build/index.html'))) throw new Error('build/index.html absent');
}

function fetchDir(host, remoteDir, localDir) {
	if (!host.ssh) return;
	mkdirSync(localDir, { recursive: true });
	const command =
		`ssh ${SSH_OPTS.join(' ')} ${q(host.ssh)} ${q(`tar -cf - -C ${q(remoteDir)} .`)} ` +
		`| tar -xf - -C ${q(localDir)}`;
	const result = spawnSync('bash', ['-c', command], {
		encoding: 'utf8',
		timeout: 300_000,
		maxBuffer: 16 * 1024 * 1024
	});
	if (result.status !== 0) {
		throw new Error(
			`rapatriement de ${remoteDir} échoué : ${(result.stderr || result.stdout || '').trim()}`
		);
	}
}

function printList() {
	for (const screen of listScreens()) {
		const suffix =
			screen.status === 'pending'
				? ` — en attente : ${screen.reason}`
				: ` — ${screen.views.length} vue(s)`;
		console.log(`${screen.status.padEnd(8)} ${screen.id.padEnd(8)} ${screen.title}${suffix}`);
	}
}

function printHelp() {
	console.log(`Usage : node qa/visual/run.mjs [options]

  --list                    liste les écrans et leur statut
  --screen <id>             restreint à un écran (un écran pending sort en code 2)
  --view <nom>              restreint à une vue (ex. initial-1440x900) ; répétable par virgule
  --host <user@hôte>        Docker via SSH (défaut : $VISUAL_HOST, $PARITY_HOST, sinon local)
  --skip-build              réutilise build/
  --skip-fixtures           ne régénère pas la médiathèque de fixtures
  --media-cache <dir>       cache des fixtures (défaut : ~/.cache/sveltefin-parity/media)
  --update-baselines        remplace les baselines des vues jouées (exige --reason)
  --reason <texte>          justification obligatoire d'une mise à jour de baseline
  --selftest-invalid-dom    diagnostic : injecte un <div> dans un <p> du DOM rendu
                            (preuve que html-validate discrimine ; ne modifie pas src/)
  --selftest-rule <id>      preuve négative d'une règle mécanique (${RULE_IDS.join(', ')}) ;
                            mutation appliquée APRÈS la capture, le diff reste à 0
  --keep-work               conserve la stack et les fichiers de travail (debug, non propre)`);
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

	if (args.screen) {
		const screen = getScreen(String(args.screen));
		if (screen.status !== 'active') {
			console.error(`[visual] écran « ${screen.id} » déclaré mais PAS encore exécutable :`);
			console.error(`[visual] ${screen.reason}`);
			return 2;
		}
	}

	const update = Boolean(args['update-baselines'] || args['update']);
	const reason = typeof args.reason === 'string' ? args.reason.trim() : '';
	if (update && !reason) {
		console.error(
			'[visual] --update-baselines exige --reason "<justification>" (procédure documentée dans qa/visual/README.md).'
		);
		return 2;
	}

	let selftest = [];
	if (args['selftest-rule']) {
		try {
			selftest = parseRuleList(args['selftest-rule'] === true ? '' : args['selftest-rule']);
		} catch (error) {
			console.error(`[visual] ${error.message}`);
			return 2;
		}
		if (!selftest.length) {
			console.error(`[visual] --selftest-rule exige une règle : ${RULE_IDS.join(', ')}`);
			return 2;
		}
	}

	const root = PATHS.root;
	const ssh = args.host || process.env.VISUAL_HOST || process.env.PARITY_HOST || '';
	const host = new Host({ ssh });
	const local = !ssh;
	const runId = `${nowStamp()}-visual`;
	const artifactDir = join(PATHS.artifacts, runId);
	mkdirSync(join(artifactDir, 'logs'), { recursive: true });

	const remoteRoot = local ? join(artifactDir, '_work') : `/tmp/sveltefin-visual-${runId}`;
	const workDir = local ? join(remoteRoot, 'work') : join(remoteRoot, 'work');
	const workRoot = local ? root : remoteRoot;
	const qaDir = local ? join(root, 'qa') : join(remoteRoot, 'qa');
	const parityDir = local ? join(root, 'qa/parity') : join(remoteRoot, 'qa/parity');
	const buildDir = local ? join(root, 'build') : join(remoteRoot, 'build');
	const outRoot = local ? artifactDir : join(remoteRoot, 'out');
	// Never under the artifact root: it carries test credentials.
	const idsLocal = join(artifactDir, '_work', 'ids.json');
	const project = `sveltefin-visual-${runId.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
	const startedAt = Date.now();
	const timings = {};
	let mark = startedAt;
	const lap = (name) => {
		timings[name] = Date.now() - mark;
		mark = Date.now();
	};

	let fatal = null;
	let residue = { clean: false, details: ['non exécuté'] };
	let stack = null;
	let results = null;

	try {
		// Build first: the copy to the Docker host must carry the fresh build.
		buildApp(root, artifactDir, Boolean(args['skip-build']));
		lap('build');

		for (const pkg of PLAYWRIGHT_PACKAGES) {
			if (!existsSync(pkg.dir)) {
				throw new Error(
					`module ${pkg.name} introuvable : lance \`bun install\` (le navigateur tourne dans l’image, mais le module Playwright est monté).`
				);
			}
		}

		let stagedModules = null;
		if (local) {
			rmSync(remoteRoot, { recursive: true, force: true });
			mkdirSync(remoteRoot, { recursive: true });
			// A staging node_modules guarantees `import 'playwright'` resolves from
			// /work/qa/visual/container even if the package manager nested it.
			stagedModules = join(remoteRoot, 'node_modules');
			for (const pkg of PLAYWRIGHT_PACKAGES) {
				cpSync(pkg.dir, join(stagedModules, pkg.name), { recursive: true, dereference: true });
			}
		} else {
			host.run(`rm -rf ${q(remoteRoot)} && mkdir -p ${q(remoteRoot)}`);
			log(`transfert de qa/, build/ et du module Playwright vers ${ssh}:${remoteRoot}`);
			host.copyDir(join(root, 'qa'), join(remoteRoot, 'qa'), [
				'qa/ids.json',
				'qa/parity/artifacts',
				'qa/visual/artifacts',
				'qa/visual/report'
			]);
			host.copyDir(join(root, 'build'), join(remoteRoot, 'build'));
			for (const pkg of PLAYWRIGHT_PACKAGES) {
				host.copyDir(pkg.dir, join(remoteRoot, 'node_modules', pkg.name));
			}
			host.run(`mkdir -p ${q(outRoot)}`);
		}

		const mediaCache = args['media-cache']
			? String(args['media-cache'])
			: `${host.run('printf %s "$HOME"').stdout.trim()}/.cache/sveltefin-parity/media`;

		stack = new VisualStack({
			host,
			qaDir,
			parityDir,
			buildDir,
			workDir,
			project,
			artifactDir,
			log
		});

		await stack.prepare({
			mediaCacheDir: mediaCache,
			skipFixtures: Boolean(args['skip-fixtures'])
		});
		lap('préparation (images, fixtures)');

		log(`démarrage de la stack ${project}`);
		const ports = await stack.up();
		lap('démarrage serveur');

		log('provisionnement du serveur jetable');
		stack.provision(idsLocal);
		lap('provisionnement');

		let idsPath = idsLocal;
		if (!local) {
			idsPath = join(remoteRoot, 'ids.json');
			host.writeFile(idsPath, readFileSync(idsLocal));
		}

		const uid = host.run('id -u').stdout.trim();
		const gid = host.run('id -g').stdout.trim();
		const dockerArgs = [
			'docker',
			'run',
			'--rm',
			'--init',
			'--network',
			'host',
			'--ipc=host',
			'--shm-size=1g',
			'--user',
			`${uid}:${gid}`,
			'-e',
			'HOME=/tmp',
			'-e',
			'PLAYWRIGHT_BROWSERS_PATH=/ms-playwright',
			'-e',
			`VISUAL_ORIGIN=http://127.0.0.1:${ports.sveltefin}`,
			'-e',
			'VISUAL_OUT=/out',
			'-e',
			'VISUAL_BASELINE_DIR=/work/qa/visual/baselines',
			'-e',
			'VISUAL_IDS=/secrets/ids.json',
			'-e',
			`VISUAL_UPDATE_BASELINES=${update ? '1' : '0'}`,
			'-e',
			`VISUAL_SELFTEST_INVALID_DOM=${args['selftest-invalid-dom'] ? '1' : '0'}`,
			'-e',
			`VISUAL_SELFTEST_RULES=${selftest.join(',')}`,
			...(args.screen ? ['-e', `VISUAL_SCREENS=${args.screen}`] : []),
			...(args.view ? ['-e', `VISUAL_VIEWS=${args.view}`] : []),
			'-v',
			`${workRoot}:/work:ro`,
			...(stagedModules
				? ['-v', `${stagedModules}:/work/node_modules:ro`]
				: []),
			'-v',
			`${outRoot}:/out`,
			'-v',
			`${idsPath}:/secrets/ids.json:ro`,
			VISUAL_IMAGE,
			'node',
			'/work/qa/visual/container/render.mjs'
		];

		log('rendu et comparaison dans l’image Playwright épinglée');
		const render = host.run(dockerArgs.map((token) => q(token)).join(' '), {
			timeout: 15 * 60_000,
			allowFailure: true,
			label: 'rendu visuel'
		});
		writeFileSync(
			join(artifactDir, 'logs/render.log'),
			(render.stdout ?? '') + (render.stderr ?? ''),
			'utf8'
		);
		if (render.status !== 0) {
			throw new Error(
				`rendu visuel échoué (code ${render.status}) :\n${(render.stderr || render.stdout || '').slice(-4000)}`
			);
		}
		lap('rendu et comparaison');

		if (!local) {
			log('rapatriement du rapport de rendu');
			fetchDir(host, outRoot, artifactDir);
		}
		const resultsPath = join(artifactDir, 'results.json');
		if (!existsSync(resultsPath)) throw new Error('results.json absent après le rendu');
		results = JSON.parse(readFileSync(resultsPath, 'utf8'));
	} catch (error) {
		fatal = error;
	} finally {
		if (stack) await stack.down().catch((error) => (fatal ??= error));
		if (!local && results === null) {
			// Even on failure, bring back whatever the container wrote (logs,
			// partial captures) for the artifact.
			try {
				if (host.exists(outRoot)) fetchDir(host, outRoot, artifactDir);
			} catch {
				// Best effort: the fatal error above is the one to report.
			}
		}
		if (!args['keep-work']) {
			if (local) rmSync(remoteRoot, { recursive: true, force: true });
			else host.run(`rm -rf ${q(remoteRoot)}`, { allowFailure: true });
			// Local staging (ids, partial artifacts) is never part of the report.
			rmSync(join(artifactDir, '_work'), { recursive: true, force: true });
		}
		if (stack) residue = stack.residue();
		lap('arrêt et nettoyage');
	}

	const environment = `${host.mode} · image ${VISUAL_IMAGE.split('@')[0]}`;

	if (fatal || !results) {
		const message = fatal ? fatal.stack || fatal.message : 'aucun résultat de rendu';
		writeFileSync(
			join(artifactDir, 'failure.txt'),
			`${message}\n`,
			'utf8'
		);
		console.error(`[visual] ÉCHEC — ${message}`);
		if (!residue.clean) console.error(`[visual] résidus : ${residue.details.join(', ')}`);
		return 1;
	}

	// html-validate runs here, on the DOM dumps made by Chromium. The package is
	// already a devDependency; no validation logic runs inside the container.
	const validator = createValidator();
	for (const screen of results.screens) {
		for (const view of screen.views) {
			const domPath = join(artifactDir, view.dom);
			if (!existsSync(domPath)) {
				view.html = { valid: false, messages: [`DOM absent : ${view.dom}`] };
				continue;
			}
			const report = await validator.validateString(readFileSync(domPath, 'utf8'));
			const messages = messagesOf(report);
			view.html = { valid: report.valid && messages.length === 0, messages };
		}
	}

	const outcome = writeReport({
		runId,
		payload: results,
		environment,
		reason: update ? reason : '',
		selftest
	});

	// Every rule failure prints `écran/vue — règle — attendu/constaté`, even when
	// the pixel diff and html-validate pass: the CI log alone must say what broke.
	for (const screen of results.screens) {
		for (const view of screen.views) {
			for (const rule of view.rules?.failures ?? []) {
				log(`  ${screen.id}/${view.view} — ${rule.label} — ${rule.message}`);
			}
		}
	}

	// A negative proof that does not turn its rule red is a broken proof, not a
	// pass: fail loudly and name the rule.
	if (selftest.length) {
		const seen = new Set(
			results.screens.flatMap((screen) =>
				screen.views.flatMap((view) => (view.rules?.failures ?? []).map((rule) => rule.rule))
			)
		);
		const missed = selftest.filter((rule) => !seen.has(rule));
		if (missed.length) {
			log(`preuve négative SANS ÉCHEC pour : ${missed.join(', ')} (la mutation n'a rien cassé)`);
			outcome.passed = false;
		} else {
			log(`preuve négative vérifiée (diff pixel inchangé) : ${selftest.join(', ')}`);
		}
	}

	// Failures must be actionable from the CI log alone: one line per view with
	// the screen/view, the changed pixels and the ratio, then a recap. The HTML
	// report and the diff images remain available in the artifact, not required.
	if (!outcome.passed) {
		log(`${outcome.failed}/${outcome.views} vue(s) en échec :`);
		for (const failure of outcome.failures) {
			const ratio = `${(failure.ratio * 100).toFixed(3)} %`;
			const pixels = failure.total ? `${failure.changed}/${failure.total} px` : `${failure.changed} px`;
			const extra = [
				failure.diff ? `diff ${failure.diff}` : '',
				failure.htmlErrors ? `${failure.htmlErrors} erreur(s) html-validate` : '',
				failure.message ? failure.message.split('\n')[0] : ''
			]
				.filter(Boolean)
				.join(' — ');
			log(
				`  ${failure.screen}/${failure.view} — ${failure.label} — ${pixels} (${ratio})` +
					(extra ? ` — ${extra}` : '')
			);
		}
	}

	if (update && outcome.passed) {
		const fresh = join(artifactDir, 'new-baselines');
		if (existsSync(fresh)) {
			cpSync(fresh, PATHS.baselines, { recursive: true });
			log('baselines mises à jour');
		}
	}

	const duration = ((Date.now() - startedAt) / 1000).toFixed(1);
	log(
		`${outcome.passed ? 'PASS' : 'ÉCHEC'} — ${duration} s — rapport : qa/visual/report/index.html`
	);
	for (const [name, ms] of Object.entries(timings)) {
		log(`  ${name.padEnd(32)} ${(ms / 1000).toFixed(1)} s`);
	}
	if (update && !outcome.passed) log('baselines NON mises à jour (des vues ont échoué)');
	if (!residue.clean) {
		console.error(`[visual] résidus : ${residue.details.join(', ')}`);
		return 1;
	}
	return outcome.passed ? 0 : 1;
}

try {
	const code = await main();
	process.exitCode = code;
} catch (error) {
	console.error(`[visual] ERREUR: ${error.stack || error.message}`);
	process.exitCode = 1;
}

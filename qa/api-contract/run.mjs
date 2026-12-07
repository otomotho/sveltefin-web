#!/usr/bin/env node
// Orchestrates the API contract gate against a disposable Jellyfin.
//
//   node qa/api-contract/run.mjs --host thomo@10.50.20.12
//   node qa/api-contract/run.mjs                 # local Docker
//   node qa/api-contract/run.mjs --keep-work     # debug : garde stack et fichiers
//
// Steps: copy qa/ to the Docker host, reuse the parity media cache, start one
// Jellyfin container, provision it, forward its port over SSH, run
// `bun qa/api-contract/contract.ts`, then tear everything down and verify that
// no container, volume, network or work directory is left.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Host, Tunnel, findFreePort } from '../parity/lib/host.mjs';
import { loadIds } from '../parity/lib/ids.mjs';
import { provisionLiveTv } from '../lib/livetv.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');
const JELLYFIN_IMAGE =
	'jellyfin/jellyfin:12.4.20261026-211555@sha256:fea863d0cd9ec445985d9c75fc6ed64e38a1d2766cf0c250a33d553f4fc1b771';
const FIXTURES_IMAGE =
	'linuxserver/ffmpeg:9.0.2@sha256:6570e68912d840b3923fc9e9e396af4b88199a19dad44b53ff117d80a90babf5';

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

const q = (value) => `'${String(value).replaceAll("'", `'\\''`)}'`;

function nowStamp() {
	return new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z').toLowerCase();
}

function log(message) {
	console.log(`[api-contract] ${message}`);
}

function bail(message) {
	throw new Error(message);
}

async function main() {
	const args = parseArgs(process.argv.slice(2));
	const ssh = args.host || process.env.PARITY_HOST || process.env.DROPIN_HOST || '';
	const host = new Host({ ssh });
	const local = !ssh;
	const runId = `${nowStamp()}-${process.pid}`;
	const project = `sveltefin-api-contract-${runId}`;
	const remoteRoot = local ? join(ROOT, '.cache/api-contract', runId) : `/tmp/${project}`;
	const qaDir = local ? join(ROOT, 'qa') : join(remoteRoot, 'qa');
	const workDir = join(remoteRoot, 'work');
	const liveTvDir = join(workDir, 'livetv');
	const mediaCache = args['media-cache']
		? String(args['media-cache'])
		: `${host.run('printf %s "$HOME"').stdout.trim()}/.cache/sveltefin-parity/media`;
	const artifactDir = join(HERE, 'artifacts', runId);
	const idsLocal = join(artifactDir, 'ids.json');
	const resultsLocal = join(artifactDir, 'results.json');

	mkdirSync(artifactDir, { recursive: true });
	if (!local) {
		host.run(`rm -rf ${q(remoteRoot)} && mkdir -p ${q(remoteRoot)}`);
		host.copyDir(join(ROOT, 'qa'), join(remoteRoot, 'qa'), [
			'qa/parity/artifacts',
			'qa/api-contract/artifacts',
			'qa/ids.json'
		]);
	} else {
		rmSync(remoteRoot, { recursive: true, force: true });
		mkdirSync(workDir, { recursive: true });
	}

	const composeBase = [
		'docker',
		'compose',
		'--project-name',
		project,
		'--env-file',
		`${workDir}/contract.env`,
		'-f',
		`${qaDir}/docker-compose.qa.yml`
	].join(' ');
	const compose = (command, options = {}) =>
		host.run(`${composeBase} ${command}`, {
			cwd: qaDir,
			timeout: options.timeout ?? 600_000,
			allowFailure: options.allowFailure,
			label: options.label ?? `docker compose ${command.split(/\s+/)[0]}`
		});

	let tunnel = null;
	let failure = null;

	try {
		host.run(`mkdir -p ${q(mediaCache)} ${q(workDir)} ${q(liveTvDir)}`);
		const uid = host.run('id -u').stdout.trim();
		const gid = host.run('id -g').stdout.trim();
		const envContent = [
			`QA_MEDIA_DIR=${mediaCache}`,
			`QA_LIVETV_DIR=${liveTvDir}`,
			`QA_UID=${uid}`,
			`QA_GID=${gid}`,
			'QA_BIND=127.0.0.1',
			'QA_PORT=0',
			''
		].join('\n');
		if (host.ssh) host.writeFile(`${workDir}/contract.env`, envContent);
		else writeFileSync(`${workDir}/contract.env`, envContent, 'utf8');

		for (const image of [JELLYFIN_IMAGE, FIXTURES_IMAGE]) {
			if (host.run(`docker image inspect ${q(image)}`, { allowFailure: true }).status !== 0) {
				log(`téléchargement de ${image}`);
				host.run(`docker pull ${q(image)}`, { timeout: 15 * 60_000 });
			}
		}

		const fixtureMarker = `${mediaCache}/.parity-fixtures-complete`;
		const fixturesReady =
			host.run(`test -d ${q(`${mediaCache}/Movies`)}`, { allowFailure: true }).status === 0 &&
			host.run(`test -e ${q(fixtureMarker)}`, { allowFailure: true }).status === 0;
		if (!fixturesReady) {
			log('génération des médias de fixtures (~77 s, une seule fois)');
			compose('--profile fixtures run --rm fixtures', { timeout: 10 * 60_000 });
			host.run(`touch ${q(fixtureMarker)}`);
		} else {
			log(`médias de fixtures en cache : ${mediaCache}`);
		}

		log(`démarrage du serveur jetable (${project})`);
		const up = compose('up -d --wait --wait-timeout 240 jellyfin', {
			allowFailure: true,
			timeout: 300_000
		});
		if (up.status !== 0) {
			const logs = compose('logs --no-color --tail=120', { allowFailure: true }).stdout;
			bail(`le serveur n’a pas démarré.\n${logs}\n${up.stderr}`);
		}

		const portLine = compose('port jellyfin 8096').stdout.trim().split('\n').pop() ?? '';
		const portMatch = /:(\d+)$/.exec(portLine);
		if (!portMatch) bail(`port publié introuvable (${JSON.stringify(portLine)})`);
		const remotePort = Number(portMatch[1]);
		log(`jellyfin écoute sur 127.0.0.1:${remotePort} (${host.mode})`);

		log('provisionnement à froid');
		const provision = host.run(
			`node provision.mjs --base-url http://127.0.0.1:${remotePort} --out ${q(`${workDir}/ids.json`)}`,
			{ cwd: qaDir, timeout: 240_000, label: 'provisionnement' }
		);
		writeFileSync(join(artifactDir, 'provision.log'), provision.stdout + provision.stderr, 'utf8');
		writeFileSync(idsLocal, host.readFile(`${workDir}/ids.json`), 'utf8');
		const ids = loadIds(idsLocal);
		log(`serveur provisionné : ${ids.server.name} ${ids.server.version}`);

		let baseUrl = `http://127.0.0.1:${remotePort}`;
		if (ssh) {
			const localPort = await findFreePort();
			tunnel = new Tunnel({
				host,
				forwards: [{ local: localPort, remote: remotePort }],
				workDir: artifactDir
			});
			await tunnel.open();
			baseUrl = `http://127.0.0.1:${localPort}`;
			log(`tunnel SSH 127.0.0.1:${localPort} → ${ssh}:${remotePort}`);
		}

		// Le contrat couvre les lectures et les minuteurs Live TV : il faut un
		// tuner et un guide avant de lancer les scénarios, sinon dix membres
		// restent « non-exerçables ». Les fixtures vivent dans le répertoire
		// monté sur /livetv ; le XMLTV est rendu à l'instant du run.
		log('provisionnement Live TV (tuner M3U + guide XMLTV)');
		const liveTv = await provisionLiveTv({
			host,
			hostDir: liveTvDir,
			baseUrl,
			credentials: ids.credentials.admin,
			log
		});
		writeFileSync(join(artifactDir, 'livetv.json'), `${JSON.stringify(liveTv, null, 2)}\n`, 'utf8');

		log('exécution du contrat (bun)');
		const run = spawnSync('bun', ['qa/api-contract/contract.ts'], {
			cwd: ROOT,
			encoding: 'utf8',
			timeout: 10 * 60_000,
			maxBuffer: 64 * 1024 * 1024,
			env: {
				...process.env,
				PATH: `${process.env.HOME}/.bun/bin:${process.env.PATH}`,
				API_CONTRACT_BASE_URL: baseUrl,
				API_CONTRACT_IDS: idsLocal,
				API_CONTRACT_RESULTS: resultsLocal,
				API_CONTRACT_ONLY: args.only ? String(args.only) : ''
			}
		});
		writeFileSync(
			join(artifactDir, 'contract.log'),
			`${run.stdout ?? ''}${run.stderr ?? ''}`,
			'utf8'
		);
		process.stdout.write(run.stdout ?? '');
		process.stderr.write(run.stderr ?? '');
		if (run.status !== 0) {
			failure = new Error(`le contrat a échoué (code ${run.status}) — journal : ${artifactDir}/contract.log`);
		}
	} catch (error) {
		failure = error;
	} finally {
		tunnel?.close();
		if (!args['keep-work']) {
			await compose('down -v --remove-orphans', { allowFailure: true, timeout: 180_000 });
			if (!local) host.run(`rm -rf ${q(remoteRoot)}`, { allowFailure: true });
			else rmSync(remoteRoot, { recursive: true, force: true });
		}

		const residue = [];
		for (const [command, kind] of [
			[`docker ps -aq --filter label=com.docker.compose.project=${project}`, 'conteneur'],
			[`docker volume ls -q --filter label=com.docker.compose.project=${project}`, 'volume'],
			[`docker network ls -q --filter label=com.docker.compose.project=${project}`, 'réseau']
		]) {
			const output = host.run(command, { allowFailure: true }).stdout.trim();
			if (output) residue.push(`${kind}: ${output.split('\n').join(',')}`);
		}
		if (!args['keep-work'] && host.exists(remoteRoot)) residue.push(`répertoire: ${remoteRoot}`);
		if (residue.length) {
			failure = failure ?? new Error(`résidus après nettoyage : ${residue.join(' ; ')}`);
		} else {
			log('nettoyage vérifié : aucun conteneur, volume, réseau ni répertoire résiduel');
		}
	}

	if (failure) {
		console.error(`[api-contract] ÉCHEC — ${failure.message}`);
		process.exitCode = 1;
	} else {
		const summary = existsSync(resultsLocal) ? JSON.parse(readFileSync(resultsLocal, 'utf8')) : null;
		log(
			`OK — ${
				summary
					? `${summary.ok} scénarios verts, ${summary.extensions ?? 0} extension(s), ${summary.skipped} non-exerçables`
					: 'contrat vert'
			}`
		);
	}
}

main().catch((error) => {
	console.error(`[api-contract] ${error.stack || error.message}`);
	process.exitCode = 1;
});

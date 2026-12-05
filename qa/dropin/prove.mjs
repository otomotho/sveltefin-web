#!/usr/bin/env node
// Preuve drop-in fonctionnelle : le build remplace le `/web` d'une image
// Jellyfin-compatible et les parcours réels sont joués au navigateur, dans le
// conteneur. La même chose est rejouée avec le `/web` d'origine de l'image,
// pour prouver que le test mesure le client et pas l'image.
//
//   node qa/dropin/prove.mjs                          # Docker local (CI)
//   node qa/dropin/prove.mjs --host thomo@10.50.20.12 # Docker via SSH (Mac)
//   node qa/dropin/prove.mjs --publish                # écrit parity/dropin-results.json
//
// Sortie : `qa/dropin/artifacts/<run>/results.json` (+ captures). `--publish`
// copie les résultats dans `parity/dropin-results.json`, la source du rapport
// versionné. Le binaire ne dépend pas de GitHub : Docker et Playwright locaux
// ou distants.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

import { Host, Tunnel, findFreePort, sh as q } from '../parity/lib/host.mjs';
import { runJourneys } from './journeys.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');
const BUILD = join(ROOT, 'build');
const PROVISION = join(ROOT, 'qa/provision.mjs');
const PUBLISHED = join(ROOT, 'parity/dropin-results.json');

// Images épinglées tag + digest, identiques à qa/dropin/run.sh.
const IMAGES = {
	jellyfin: {
		label: 'Jellyfin',
		image:
			'jellyfin/jellyfin:12.4.20261026-211555@sha256:fea863d0cd9ec445985d9c75fc6ed64e38a1d2766cf0c250a33d553f4fc1b771',
		volumes: ['config', 'cache'],
		webEnv: 'JELLYFIN_WEB_DIR'
	},
	ferrofin: {
		label: 'Ferrofin',
		image:
			'ghcr.io/mangoleaf/ferrofin:v1.5.3@sha256:aa5d208621c8fffefd131753334dd17528d4a4240adc4a34e62c478876766135',
		volumes: ['data'],
		webEnv: 'FERROFIN_WEB_DIR'
	}
};

const FIXTURE_IMAGE =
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

function log(message) {
	console.log(`[dropin] ${message}`);
}

function nowStamp() {
	return new Date()
		.toISOString()
		.replace(/[-:]/g, '')
		.replace(/\.\d+Z$/, 'Z');
}

async function httpStatus(url, timeoutMs = 2_000) {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), timeoutMs);
	try {
		const response = await fetch(url, { signal: controller.signal });
		return response.status;
	} catch {
		return 0;
	} finally {
		clearTimeout(timer);
	}
}

async function waitReady(origin, { timeoutMs = 180_000, container, host, image } = {}) {
	const deadline = Date.now() + timeoutMs;
	let last = 'aucune réponse';
	while (Date.now() < deadline) {
		const web = await httpStatus(`${origin}/web/`);
		const info = await httpStatus(`${origin}/System/Info/Public`);
		last = `/web/=${web} /System/Info/Public=${info}`;
		if (web === 200 && info === 200) return;
		if (container && host) {
			const running = host.run(`docker inspect -f '{{.State.Running}}' ${q(container)}`, {
				allowFailure: true
			}).stdout.trim();
			if (running !== 'true') {
				const logs = host.run(`docker logs --tail 60 ${q(container)}`, { allowFailure: true });
				throw new Error(
					`${image}: conteneur arrêté avant /web/. Derniers logs :\n${(logs.stderr || logs.stdout).slice(-2500)}`
				);
			}
		}
		await new Promise((resolvePromise) => setTimeout(resolvePromise, 500));
	}
	throw new Error(`${image}: serveur pas prêt après ${timeoutMs / 1000} s (${last})`);
}

function ensureBuild(skip) {
	if (skip) {
		if (!existsSync(join(BUILD, 'index.html')))
			throw new Error('--skip-build demandé mais build/index.html est absent : lance `bun run build`.');
		log('build réutilisé (--skip-build)');
		return;
	}
	log('build (npm run build)');
	const result = spawnSync('npm', ['run', 'build'], {
		cwd: ROOT,
		encoding: 'utf8',
		timeout: 10 * 60_000,
		maxBuffer: 64 * 1024 * 1024
	});
	if (result.status !== 0) {
		throw new Error(`build échoué :\n${(result.stderr || result.stdout || '').slice(-3000)}`);
	}
	if (!existsSync(join(BUILD, 'index.html'))) throw new Error('build/index.html absent après le build');
}

function ensureMedia(host, mediaCache, fixturesDir) {
	const marker = `${mediaCache}/.dropin-fixtures-complete`;
	const hasMedia = host.run(`test -d ${q(`${mediaCache}/Movies`)}`, { allowFailure: true }).status === 0;
	const hasMarker = host.run(`test -e ${q(marker)}`, { allowFailure: true }).status === 0;
	if (hasMedia && (hasMarker || host.run(`test -d ${q(`${mediaCache}/Music`)}`, { allowFailure: true }).status === 0)) {
		log(`médiathèque de fixtures réutilisée : ${mediaCache}`);
		host.run(`touch ${q(marker)}`, { allowFailure: true });
		return;
	}
	log(`génération des fixtures dans ${mediaCache} (~77 s)`);
	host.run(`mkdir -p ${q(mediaCache)}`);
	const uid = host.run('id -u').stdout.trim();
	const gid = host.run('id -g').stdout.trim();
	host.run(
		`docker run --rm -u ${q(`${uid}:${gid}`)} -e MEDIA_DIR=/media ` +
			`-v ${q(`${fixturesDir}:/fixtures:ro`)} -v ${q(`${mediaCache}:/media`)} ` +
			`--entrypoint /bin/bash ${q(FIXTURE_IMAGE)} /fixtures/make-media.sh`,
		{ timeout: 10 * 60_000, label: 'génération des fixtures' }
	);
	host.run(`touch ${q(marker)}`);
}

function discoverWebDir(host, image) {
	const env = host.run(
		`docker image inspect ${q(image)} --format '{{range .Config.Env}}{{println .}}{{end}}'`
	).stdout;
	const declared = env
		.split('\n')
		.map((line) => line.trim())
		.filter((line) => /_WEB_DIR=/.test(line))
		.map((line) => line.split('=', 2)[1])
		.at(0);
	const candidates = [declared, '/usr/share/jellyfin/web', '/jellyfin/jellyfin-web', '/usr/share/ferrofin/web', '/web'].filter(
		Boolean
	);
	for (const candidate of candidates) {
		const result = host.run(
			`docker run --rm --entrypoint sh ${q(image)} -c ${q(`test -d ${candidate} && echo yes`)}`,
			{ allowFailure: true, timeout: 120_000 }
		);
		if (result.stdout.trim() === 'yes') return { webDir: candidate, declared: declared ?? null };
	}
	return { webDir: null, declared: declared ?? null };
}

function ensureImage(host, image) {
	const present = host.run(`docker image inspect ${q(image)}`, { allowFailure: true }).status === 0;
	if (!present) {
		log(`pull ${image}`);
		host.run(`docker pull ${q(image)}`, { timeout: 15 * 60_000, label: `pull ${image}` });
	}
}

function imageDigest(host, image) {
	const out = host.run(`docker image inspect ${q(image)} --format '{{json .RepoDigests}}'`, {
		allowFailure: true
	}).stdout.trim();
	try {
		return JSON.parse(out)[0] ?? null;
	} catch {
		return null;
	}
}

function startContainer({ host, image, imageKey, configDir, webDir, variant, mediaCache, runId, buildDir }) {
	const name = `sveltefin-dropin-${imageKey}-${variant}-${runId}`.replace(/[^a-zA-Z0-9_.-]/g, '-');
	const uid = host.run('id -u').stdout.trim();
	const gid = host.run('id -g').stdout.trim();
	const mounts = [
		`-v ${q(`${configDir}:/config`)}` ,
		`-v ${q(`${mediaCache}:/media:ro`)}`
	];
	// Ferrofin utilise /data ; Jellyfin /config + /cache.
	if (imageKey === 'ferrofin') mounts[0] = `-v ${q(`${configDir}:/data`)}`;
	if (imageKey === 'jellyfin') mounts.push(`-v ${q(`${configDir}/cache:/cache`)}`);
	if (variant === 'sveltefin') mounts.push(`-v ${q(`${buildDir}:${webDir}:ro`)}`);

	// Ferrofin amorce un `admin` sans mot de passe et saute le wizard : on
	// ensemence le même mot de passe que qa/provision.mjs (documenté README).
	const envs = imageKey === 'ferrofin' ? ['-e', 'FERROFIN_ADMIN_PASSWORD=sveltefin-qa-admin'] : [];

	host.run(`docker rm -f ${q(name)} >/dev/null 2>&1 || true`, { allowFailure: true });
	host.run(
		`docker run -d --name ${q(name)} ` +
			`--label sveltefin.dropin=1 --label ${q(`sveltefin.dropin.run=${runId}`)} ` +
			`--user ${q(`${uid}:${gid}`)} -p 127.0.0.1::8096 ${envs.join(' ')} ${mounts.join(' ')} ${q(image)}`,
		{ timeout: 120_000, label: `démarrage ${name}` }
	);
	return name;
}

function containerPort(host, name) {
	const out = host.run(`docker port ${q(name)} 8096/tcp`, { allowFailure: true }).stdout.trim();
	const match = /:(\d+)\s*$/.exec(out.split('\n')[0] ?? '');
	if (!match) throw new Error(`port 8096 non publié pour ${name}`);
	return Number(match[1]);
}

function stopContainer(host, name) {
	host.run(`docker rm -f ${q(name)} >/dev/null 2>&1 || true`, { allowFailure: true });
}

function provision({ origin, idsPath }) {
	log(`provisionnement via ${origin}`);
	const result = spawnSync('node', [PROVISION, '--base-url', origin, '--out', idsPath], {
		cwd: ROOT,
		encoding: 'utf8',
		timeout: 5 * 60_000,
		maxBuffer: 64 * 1024 * 1024
	});
	if (result.status !== 0) {
		throw new Error(
			`provisionnement échoué (${result.status}) :\n${(result.stderr || result.stdout || '').slice(-3000)}`
		);
	}
	return JSON.parse(readFileSync(idsPath, 'utf8'));
}

function validateIds(ids) {
	const movie = ids?.items?.movies?.h264_1080p?.id;
	const track = ids?.items?.album?.tracks?.[0]?.id;
	if (!movie || !track)
		throw new Error('ids.json sans film 1080p ou sans piste audio : fixtures absentes');
	return { movieId: movie, trackId: track };
}

function compareHome(reference, sveltefin) {
	const normalize = (entry) =>
		(entry?.evidence?.sections ?? [])
			.map((section) => ({ title: (section.title ?? '').trim() || section.id, count: section.count }))
			.filter((section) => section.count > 0);
	const left = normalize(reference);
	const right = normalize(sveltefin);
	const problems = [];

	if (!reference || reference.status !== 'pass') problems.push('accueil de référence non mesuré');
	if (!sveltefin || sveltefin.status !== 'pass') problems.push('accueil Sveltefin non mesuré');

	if (left.length !== right.length) {
		problems.push(`sections ${left.length} (référence) vs ${right.length} (Sveltefin)`);
	}
	const byTitle = (list) => new Map(list.map((section) => [section.title, section.count]));
	const leftByTitle = byTitle(left);
	const rightByTitle = byTitle(right);
	for (const title of new Set([...leftByTitle.keys(), ...rightByTitle.keys()])) {
		const expected = leftByTitle.get(title) ?? 0;
		const actual = rightByTitle.get(title) ?? 0;
		if (expected !== actual) problems.push(`${title}: ${expected} vs ${actual} cartes`);
	}
	const leftOrder = left.map((section) => section.title).join(' > ');
	const rightOrder = right.map((section) => section.title).join(' > ');
	if (leftOrder !== rightOrder) problems.push(`ordre/sections différents (${leftOrder} | ${rightOrder})`);

	const totalLeft = left.reduce((sum, section) => sum + section.count, 0);
	const totalRight = right.reduce((sum, section) => sum + section.count, 0);
	const summary = (list) =>
		list.map((section) => `${section.title}=${section.count}`).join(', ');
	return {
		status: problems.length === 0 ? 'pass' : 'fail',
		detail:
			problems.length === 0
				? `${right.length} sections, ${totalRight} cartes, identiques à la référence (${summary(right)})`
				: `écart avec la référence : ${problems.join(' ; ')}`,
		evidence: {
			reference: left,
			sveltefin: right,
			totalReference: totalLeft,
			totalSveltefin: totalRight
		}
	};
}

async function measureVariant({
	host,
	imageKey,
	variant,
	image,
	webDir,
	configDir,
	mediaCache,
	idsPath,
	browser,
	artifactsDir,
	runId,
	buildDir,
	journeyFilter
}) {
	// Chaque variante a sa propre base : la lecture faite par la référence ne
	// doit pas modifier l'accueil mesuré ensuite chez nous (Latest exclut un
	// média en cours de lecture). Deux provisionnements identiques, deux états
	// initiaux identiques.
	const variantDir = `${configDir}-${variant}`;
	host.run(`rm -rf ${q(variantDir)} && mkdir -p ${q(`${variantDir}/cache`)} ${q(`${variantDir}/data`)}`);
	const name = startContainer({
		host,
		image,
		imageKey,
		configDir: variantDir,
		webDir,
		variant,
		mediaCache,
		runId,
		buildDir
	});
	let tunnel = null;
	try {
		const remotePort = containerPort(host, name);
		const localPort = host.ssh ? await findFreePort() : remotePort;
		if (host.ssh) {
			tunnel = new Tunnel({ host, forwards: [{ local: localPort, remote: remotePort }] });
			await tunnel.open();
		}
		const origin = `http://127.0.0.1:${localPort}`;
		await waitReady(origin, { container: name, host, image });

		const ids = provision({ origin, idsPath });
		const items = validateIds(ids);
		const credentials = {
			username: ids.credentials.admin.username,
			password: ids.credentials.admin.password,
			serverId: ids.server.id,
			serverName: ids.server.name || 'Sveltefin drop-in'
		};
		const journey = await runJourneys({
			browser,
			origin,
			credentials,
			client: variant,
			image: imageKey,
			artifactsDir,
			items,
			only: journeyFilter
		});
		return {
			results: journey.results,
			external: journey.external,
			consoleErrors: journey.consoleErrors,
			serverVersion: ids?.server?.version ?? null
		};
	} finally {
		tunnel?.close();
		stopContainer(host, name);
	}
}

function writeResults(results, destination) {
	mkdirSync(dirname(destination), { recursive: true });
	writeFileSync(destination, `${JSON.stringify(results, null, 2)}\n`, 'utf8');
	log(`résultats écrits : ${destination}`);
}

async function main() {
	const args = parseArgs(process.argv.slice(2));
	if (args.help) {
		console.log(
			'usage: node qa/dropin/prove.mjs [--host user@host] [--skip-build] [--skip-fixtures] ' +
				'[--media-cache dir] [--publish] [--only jellyfin|ferrofin] ' +
				'[--journeys home,video]'
		);
		return 0;
	}

	const journeyFilter = args.journeys
		? String(args.journeys)
				.split(',')
				.map((entry) => entry.trim())
				.filter(Boolean)
		: null;
	const host = new Host({ ssh: args.host || process.env.DROPIN_HOST || '' });
	const runId = `${nowStamp()}-${process.pid}`;
	const artifactDir = join(ROOT, 'qa/dropin/artifacts', runId);
	mkdirSync(join(artifactDir, 'screenshots'), { recursive: true });
	const workDir = host.ssh ? `/tmp/sveltefin-dropin-${runId}` : join(artifactDir, '_work');
	const mediaCache = String(args['media-cache'] || (host.ssh
		? `${host.run('printf %s "$HOME"').stdout.trim()}/.cache/sveltefin-parity/media`
		: join(workDir, 'media')));

	const startedAt = Date.now();
	const results = {
		generatedAt: new Date(startedAt).toISOString(),
		run: { id: runId, mode: host.mode, startedAt: new Date(startedAt).toISOString() },
		images: {},
		artifactDir: `qa/dropin/artifacts/${runId}`,
		results: [],
		external: {},
		cleanup: null
	};
	let browser = null;
	let failure = null;

	try {
		ensureBuild(Boolean(args['skip-build']));
		host.run(`rm -rf ${q(workDir)} && mkdir -p ${q(workDir)}`);

		// Le montage `/web` doit exister sur l'hôte Docker : en mode SSH le
		// build local est copié dans le répertoire de travail distant.
		let buildDir = BUILD;
		if (host.ssh) {
			buildDir = `${workDir}/build`;
			log(`transfert de build/ vers ${host.ssh}:${buildDir}`);
			host.copyDir(BUILD, buildDir);
		}

		// Fixtures : les fichiers sont lus par le conteneur (montage /media),
		// le dossier nginx n'existe que si la médiathèque manque.
		let fixturesDir = join(ROOT, 'qa/fixtures');
		if (host.ssh) {
			fixturesDir = `${workDir}/fixtures`;
			host.copyDir(join(ROOT, 'qa/fixtures'), fixturesDir);
		}
		if (!args['skip-fixtures']) ensureMedia(host, mediaCache, fixturesDir);

		browser = await chromium.launch({
			headless: true,
			args: [
				// Constaté nécessaire : le lecteur est un parcours navigateur,
				// pas un test de politique d'autoplay.
				'--autoplay-policy=no-user-gesture-required',
				'--host-resolver-rules=MAP * 0.0.0.0, EXCLUDE 127.0.0.1',
				'--disable-background-networking'
			]
		});

		const wanted = args.only ? [String(args.only)] : Object.keys(IMAGES);
		for (const imageKey of wanted) {
			const definition = IMAGES[imageKey];
			if (!definition) throw new Error(`image inconnue : ${imageKey}`);

			try {
				ensureImage(host, definition.image);
				const inspected = host.run(
					`docker manifest inspect ${q(definition.image)}`,
					{ allowFailure: true, timeout: 120_000 }
				);
				const { webDir, declared } = discoverWebDir(host, definition.image);
				if (!webDir) throw new Error(`aucun dossier web déclaré/introuvable dans ${definition.image}`);
				log(`${definition.label} : ${definition.image}`);
				log(`${definition.label} : ${definition.webEnv}=${declared ?? '(non déclaré)'} → monté sur ${webDir}`);

				const configDir = `${workDir}/${imageKey}`;
				host.run(`mkdir -p ${q(`${configDir}/cache`)} ${q(`${configDir}/data`)}`);

				const imageResult = {
					label: definition.label,
					image: definition.image,
					digest: imageDigest(host, definition.image),
					webDir,
					declaredWebDir: declared,
					manifestInspect: inspected.status === 0 ? 'ok' : 'fail',
					available: true,
					serverVersion: null
				};

				const reference = await measureVariant({
					host,
					imageKey,
					variant: 'reference',
					image: definition.image,
					webDir,
					configDir,
					mediaCache,
					idsPath: join(artifactDir, `${imageKey}-reference-ids.json`),
					browser,
					artifactsDir: join(artifactDir, imageKey),
					runId,
					buildDir,
					journeyFilter
				});
				const sveltefin = await measureVariant({
					host,
					imageKey,
					variant: 'sveltefin',
					image: definition.image,
					webDir,
					configDir,
					mediaCache,
					idsPath: join(artifactDir, `${imageKey}-sveltefin-ids.json`),
					browser,
					artifactsDir: join(artifactDir, imageKey),
					runId,
					buildDir,
					journeyFilter
				});

				imageResult.serverVersion = reference.serverVersion;
				results.images[imageKey] = imageResult;
				results.external[imageKey] = {
					reference: reference.external,
					sveltefin: sveltefin.external
				};
				const parity = compareHome(
					reference.results.find((entry) => entry.journey === 'home'),
					sveltefin.results.find((entry) => entry.journey === 'home')
				);
				results.results.push({
					image: imageKey,
					client: 'parity',
					journey: 'home-parity',
					status: parity.status,
					detail: parity.detail,
					evidence: parity.evidence,
					screenshot: null
				});
				for (const variant of [
					{ name: 'reference', data: reference },
					{ name: 'sveltefin', data: sveltefin }
				]) {
					for (const journey of variant.data.results) {
						const relative = (value) =>
							typeof value === 'string' && value.startsWith(`${ROOT}/`)
								? value.slice(ROOT.length + 1)
								: value;
						results.results.push({
							image: imageKey,
							client: variant.name,
							journey: journey.journey,
							status: journey.status,
							detail: journey.detail,
							evidence: Object.fromEntries(
								Object.entries(journey.evidence).map(([key, value]) => [key, relative(value)])
							),
							screenshot: relative(journey.evidence?.screenshot ?? null)
						});
					}
				}
			} catch (error) {
				results.images[imageKey] = {
					label: definition.label,
					image: definition.image,
					available: false,
					unavailableReason: error.message.split('\n').slice(0, 6).join(' '),
					proof: `docker manifest inspect ${definition.image}`
				};
				log(`${definition.label} indisponible : ${error.message.split('\n')[0]}`);
			}
		}

		if (results.results.length === 0) throw new Error('aucune image mesurée');
	} catch (error) {
		failure = error;
		results.error = error.message;
	} finally {
		if (browser) await browser.close().catch(() => {});
		host.run(
			`docker rm -f $(docker ps -aq --filter label=sveltefin.dropin=1 --filter ${q(`label=sveltefin.dropin.run=${runId}`)}) >/dev/null 2>&1 || true`,
			{ allowFailure: true }
		);
		const residueContainers = host.run(
			`docker ps -aq --filter ${q(`label=sveltefin.dropin.run=${runId}`)}`,
			{ allowFailure: true }
		).stdout.trim();
		host.run(`rm -rf ${q(workDir)}`, { allowFailure: true });
		const remoteDirExists = host.run(`test -e ${q(workDir)}`, { allowFailure: true }).status === 0;
		const leftovers = [];
		if (residueContainers) leftovers.push(`conteneurs: ${residueContainers.split('\n').join(',')}`);
		if (host.ssh && remoteDirExists) leftovers.push(`répertoire: ${workDir}`);
		results.cleanup = {
			clean: leftovers.length === 0,
			details: leftovers,
			checked: ['docker ps -a (label run)', 'répertoire de travail', 'tunnels SSH fermés']
		};
		results.run.durationMs = Date.now() - startedAt;
	}

	const failed = results.results.filter((entry) => entry.status !== 'pass');
	const summary = Object.fromEntries(
		Object.entries(results.images).map(([key, image]) => [key, image.available ? 'mesurée' : 'indisponible'])
	);
	console.log('');
	console.log(`[dropin] images : ${JSON.stringify(summary)}`);
	for (const entry of results.results) {
		console.log(`[dropin] ${entry.status.padEnd(4)} ${entry.image.padEnd(8)} ${entry.client.padEnd(9)} ${entry.journey.padEnd(8)} ${entry.detail}`);
	}
	if (results.cleanup) {
		console.log(
			`[dropin] nettoyage : ${results.cleanup.clean ? '0 résidu' : `résidu ${results.cleanup.details.join(' ; ')}`}`
		);
	}

	writeResults(results, join(artifactDir, 'results.json'));
	if (args.publish) writeResults(results, PUBLISHED);

	if (failure) {
		console.error(`[dropin] échec : ${failure.message}`);
		return 1;
	}
	if (failed.length > 0) {
		console.error(`[dropin] ${failed.length} parcours en échec`);
		return 1;
	}
	if (!results.cleanup?.clean) return 1;
	return 0;
}

main()
	.then((code) => process.exit(code))
	.catch((error) => {
		console.error(`[dropin] fatal : ${error.stack || error.message}`);
		process.exit(1);
	});

// Docker orchestration for the dual-run proof.
//
// One Compose project per run: the disposable Jellyfin server, the reference
// client image, our static build. Everything is torn down and the absence of
// residues is verified, whether the run passed or failed.

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { IMAGES, REFERENCE } from './config.mjs';
import { loadIds } from './ids.mjs';

const COMPOSE_FILES = (qaDir) => [
	'-f',
	`${qaDir}/docker-compose.qa.yml`,
	'-f',
	`${qaDir}/parity/docker/docker-compose.parity.yml`
];

function parsePort(output, service) {
	const line = output.trim().split('\n').pop() ?? '';
	const match = /:(\d+)$/.exec(line);
	if (!match)
		throw new Error(`port publié introuvable pour ${service} (sortie: ${JSON.stringify(line)})`);
	return Number(match[1]);
}

export class ParityStack {
	constructor({ host, qaDir, parityDir, buildDir, workDir, project, artifactDir, log }) {
		this.host = host;
		this.qaDir = qaDir;
		this.parityDir = parityDir;
		this.buildDir = buildDir;
		this.workDir = workDir;
		this.project = project;
		this.artifactDir = artifactDir;
		this.log = log ?? (() => {});
		this.envFile = `${workDir}/parity.env`;
		this.mediaCache = `${workDir}/media-cache`;
		this.idsPath = `${workDir}/ids.json`;
		this.started = false;
	}

	get composeBase() {
		return [
			'docker',
			'compose',
			'--project-name',
			this.project,
			'--env-file',
			this.envFile,
			...COMPOSE_FILES(this.qaDir)
		].join(' ');
	}

	compose(args, options = {}) {
		return this.host.run(`${this.composeBase} ${args}`, {
			cwd: this.qaDir,
			timeout: options.timeout ?? 600_000,
			allowFailure: options.allowFailure,
			env: options.env,
			label: options.label ?? `docker compose ${args.split(/\s+/)[0]}`
		});
	}

	async prepare({ mediaCacheDir, skipFixtures = false, referenceImage = IMAGES.reference }) {
		mkdirSync(`${this.artifactDir}/logs`, { recursive: true });
		const uid = this.host.run('id -u').stdout.trim();
		const gid = this.host.run('id -g').stdout.trim();
		if (mediaCacheDir) this.mediaCache = mediaCacheDir;

		this.host.run(`mkdir -p ${q(this.mediaCache)} ${q(this.workDir)} ${q(`${this.workDir}/livetv`)}`);
		const envContent = [
			`PARITY_REFERENCE_IMAGE=${referenceImage}`,
			`PARITY_NGINX_IMAGE=${IMAGES.nginx}`,
			`PARITY_NGINX_CONF=${this.parityDir}/docker/nginx.conf`,
			`PARITY_BUILD_DIR=${this.buildDir}`,
			`QA_MEDIA_DIR=${this.mediaCache}`,
			`QA_LIVETV_DIR=${this.workDir}/livetv`,
			`QA_UID=${uid}`,
			`QA_GID=${gid}`,
			''
		].join('\n');

		// The env file is read by Compose on the Docker host (which may be remote).
		if (this.host.ssh) this.host.writeFile(this.envFile, envContent);
		else writeFileSync(this.envFile, envContent, 'utf8');

		await this.ensureImages(referenceImage);
		if (!skipFixtures) await this.ensureFixtures();
	}

	ensureImages(referenceImage) {
		if (
			this.host.run(`docker image inspect ${q(referenceImage)}`, { allowFailure: true }).status !==
			0
		) {
			this.log(
				`image référence absente, construction (première fois, réseau requis) : ${referenceImage}`
			);
			const result = this.host.run(
				`docker build -f ${q(`${this.qaDir}/parity/docker/reference.Dockerfile`)} ` +
					`--build-arg REF_COMMIT=${REFERENCE.commit} -t ${q(referenceImage)} ${q(`${this.qaDir}/parity`)}`,
				{ cwd: this.qaDir, timeout: 30 * 60_000, label: 'build référence jellyfin-web' }
			);
			writeFileSync(
				`${this.artifactDir}/logs/reference-build.log`,
				result.stdout + result.stderr,
				'utf8'
			);
		} else {
			this.log(`image référence en cache : ${referenceImage}`);
		}

		for (const image of [IMAGES.nginx, IMAGES.jellyfin, IMAGES.ffmpeg]) {
			if (this.host.run(`docker image inspect ${q(image)}`, { allowFailure: true }).status !== 0) {
				this.log(`téléchargement de l’image ${image}`);
				this.host.run(`docker pull ${q(image)}`, { timeout: 15 * 60_000, label: `pull ${image}` });
			}
		}
	}

	ensureFixtures() {
		const marker = `${this.mediaCache}/.parity-fixtures-complete`;
		const hasMedia =
			this.host.run(`test -d ${q(`${this.mediaCache}/Movies`)}`, { allowFailure: true }).status ===
			0;
		const hasMarker = this.host.run(`test -e ${q(marker)}`, { allowFailure: true }).status === 0;
		if (hasMedia && hasMarker) {
			this.log(`médiathèque de fixtures en cache : ${this.mediaCache}`);
			return;
		}

		mkdirSync(`${this.artifactDir}/logs`, { recursive: true });
		this.log(`génération des fixtures (~77 s, une seule fois) dans ${this.mediaCache}`);
		const result = this.compose('--profile fixtures run --rm fixtures', {
			timeout: 10 * 60_000,
			label: 'génération des fixtures'
		});
		writeFileSync(`${this.artifactDir}/logs/fixtures.log`, result.stdout + result.stderr, 'utf8');
		this.host.run(`touch ${q(marker)}`);
	}

	async up() {
		const result = this.compose('up -d --wait --wait-timeout 240 jellyfin reference sveltefin', {
			timeout: 300_000,
			allowFailure: true,
			label: 'démarrage de la stack'
		});
		writeFileSync(`${this.artifactDir}/logs/compose-up.log`, result.stdout + result.stderr, 'utf8');
		if (result.status !== 0) {
			const logs = this.compose('logs --no-color --tail=120', { allowFailure: true }).stdout;
			throw new Error(`la stack n’a pas démarré.\n${logs}\n${result.stderr}`);
		}
		this.started = true;

		const jellyfin = parsePort(this.compose('port jellyfin 8096').stdout, 'jellyfin');
		const reference = parsePort(this.compose('port reference 80').stdout, 'reference');
		const sveltefin = parsePort(this.compose('port sveltefin 80').stdout, 'sveltefin');
		this.ports = { jellyfin, reference, sveltefin };

		await this.waitReady(jellyfin, reference, sveltefin);
		return { jellyfin, reference, sveltefin };
	}

	async waitReady(jellyfinPort, referencePort, sveltefinPort) {
		const deadline = Date.now() + 180_000;
		let last = 'aucune réponse';
		while (Date.now() < deadline) {
			const health = this.host.httpBody(`http://127.0.0.1:${jellyfinPort}/health`).trim();
			const reference = this.host.httpStatus(`http://127.0.0.1:${referencePort}/__parity/health`);
			const sveltefin = this.host.httpStatus(`http://127.0.0.1:${sveltefinPort}/__parity/health`);
			last = `jellyfin=${JSON.stringify(health)} reference=${reference} sveltefin=${sveltefin}`;
			if (health === 'Healthy' && reference === '200' && sveltefin === '200') return;
			await new Promise((resolve) => setTimeout(resolve, 500));
		}
		const logs = this.compose('logs --no-color --tail=100', { allowFailure: true }).stdout;
		throw new Error(`serveur pas prêt après 180 s (${last})\n${logs}`);
	}

	provision(idsPath) {
		const result = this.host.run(
			`node provision.mjs --base-url http://127.0.0.1:${this.ports.jellyfin} --out ${q(this.idsPath)}`,
			{ cwd: this.qaDir, timeout: 240_000, label: 'provisionnement Jellyfin' }
		);
		writeFileSync(`${this.artifactDir}/logs/provision.log`, result.stdout + result.stderr, 'utf8');

		const serialized = this.host.readFile(this.idsPath);
		mkdirSync(dirname(idsPath), { recursive: true });
		writeFileSync(idsPath, serialized, 'utf8');
		return loadIds(idsPath);
	}

	async down() {
		// Always attempt teardown: a failed `up --wait` can leave containers behind.
		const result = this.compose('down -v --remove-orphans', {
			allowFailure: true,
			timeout: 180_000
		});
		writeFileSync(
			`${this.artifactDir}/logs/compose-down.log`,
			result.stdout + result.stderr,
			'utf8'
		);
		this.started = false;
	}

	/** Containers, volumes, networks and the remote work dir must be gone. */
	residue() {
		const details = [];
		const filters = [
			[`docker ps -aq --filter label=com.docker.compose.project=${this.project}`, 'conteneur'],
			[`docker volume ls -q --filter label=com.docker.compose.project=${this.project}`, 'volume'],
			[`docker network ls -q --filter label=com.docker.compose.project=${this.project}`, 'réseau']
		];
		for (const [command, kind] of filters) {
			const output = this.host.run(command, { allowFailure: true }).stdout.trim();
			if (output) details.push(`${kind}: ${output.split('\n').join(',')}`);
		}
		if (this.host.exists(this.workDir)) details.push(`répertoire: ${this.workDir}`);
		return { clean: details.length === 0, details };
	}
}

function q(value) {
	return `'${String(value).replaceAll("'", `'\\''`)}'`;
}

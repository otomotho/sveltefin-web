// Visual stack: the disposable Jellyfin server and our static build, reusing
// the parity harness plumbing (qa/parity/lib) instead of forking it.
//
// Only two things differ from the dual-run stack:
//   - the reference client is not started and its image is never built (the
//     visual gate renders our build against our build's baseline);
//   - readiness only waits for Jellyfin and Sveltefin.

import { writeFileSync } from 'node:fs';

import { IMAGES } from '../../parity/lib/config.mjs';
import { sh as q } from '../../parity/lib/host.mjs';
import { ParityStack } from '../../parity/lib/orchestrate.mjs';

function parsePort(output, service) {
	const line = output.trim().split('\n').pop() ?? '';
	const match = /:(\d+)$/.exec(line);
	if (!match)
		throw new Error(`port publié introuvable pour ${service} (sortie: ${JSON.stringify(line)})`);
	return Number(match[1]);
}

export class VisualStack extends ParityStack {
	ensureImages() {
		for (const image of [IMAGES.nginx, IMAGES.jellyfin, IMAGES.ffmpeg]) {
			if (this.host.run(`docker image inspect ${q(image)}`, { allowFailure: true }).status !== 0) {
				this.log(`téléchargement de l’image ${image}`);
				this.host.run(`docker pull ${q(image)}`, { timeout: 15 * 60_000, label: `pull ${image}` });
			}
		}
	}

	async up() {
		const result = this.compose('up -d --wait --wait-timeout 240 jellyfin sveltefin', {
			timeout: 300_000,
			allowFailure: true,
			label: 'démarrage de la stack'
		});
		writeFileSync(
			`${this.artifactDir}/logs/compose-up.log`,
			result.stdout + result.stderr,
			'utf8'
		);
		if (result.status !== 0) {
			const logs = this.compose('logs --no-color --tail=120', { allowFailure: true }).stdout;
			throw new Error(`la stack n’a pas démarré.\n${logs}\n${result.stderr}`);
		}
		this.started = true;

		const jellyfin = parsePort(this.compose('port jellyfin 8096').stdout, 'jellyfin');
		const sveltefin = parsePort(this.compose('port sveltefin 80').stdout, 'sveltefin');
		this.ports = { jellyfin, sveltefin };

		// The parent probe expects a `/__parity/health` endpoint; both static
		// services share the same nginx config, so Sveltefin answers for both.
		await this.waitReady(jellyfin, sveltefin, sveltefin);
		return this.ports;
	}
}

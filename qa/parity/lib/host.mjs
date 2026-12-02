// Execution host for Docker and files: local Docker (CI runner, workstation
// with Docker) or the QA Docker host over SSH (Mac without Docker).
//
// Every command runs through a shell on the target. Nothing here talks to the
// public network: the harness itself asserts that the browser stays local.

import { spawnSync } from 'node:child_process';
import { createConnection, createServer } from 'node:net';
import { existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { mkdirSync } from 'node:fs';

function dirnameOf(path) {
	return dirname(path);
}

const SSH_OPTS = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10'];

/** POSIX single-quote a path or a simple argument. */
export function sh(value) {
	return `'${String(value).replaceAll("'", `'\\''`)}'`;
}

export class Host {
	constructor({ ssh = '' } = {}) {
		this.ssh = ssh;
		this.mode = ssh ? `SSH ${ssh}` : 'local (Docker du runner)';
	}

	/**
	 * Run a shell command on the host.
	 * @param {string} command
	 * @param {{cwd?: string, env?: Record<string,string>, timeout?: number, allowFailure?: boolean, label?: string}} options
	 */
	run(command, options = {}) {
		const { cwd, env = {}, timeout = 600_000, allowFailure = false, label } = options;
		let finalCommand = command;
		if (cwd) finalCommand = `cd ${sh(cwd)} && ${command}`;

		const spawnOptions = {
			encoding: 'utf8',
			timeout,
			env: { ...process.env, ...env },
			maxBuffer: 64 * 1024 * 1024
		};

		const result = this.ssh
			? spawnSync('ssh', [...SSH_OPTS, this.ssh, finalCommand], spawnOptions)
			: spawnSync('bash', ['-c', finalCommand], spawnOptions);

		if (result.error) throw result.error;
		const stdout = result.stdout ?? '';
		const stderr = result.stderr ?? '';
		if (!allowFailure && result.status !== 0) {
			const what = label ? `${label}: ` : '';
			throw new Error(
				`${what}commande échouée (code ${result.status}) sur ${this.mode}\n` +
					`$ ${command}\n${stderr.trim() || stdout.trim()}`
			);
		}
		return { status: result.status, stdout, stderr };
	}

	/** Copy a local directory onto the host (used in SSH mode only). */
	copyDir(localDir, remoteDir, excludes = []) {
		if (!this.ssh) throw new Error('copyDir ne sert qu’en mode SSH');
		const excludeArgs = excludes.map((entry) => `--exclude=${sh(entry)}`).join(' ');
		const pipeline =
			`COPYFILE_DISABLE=1 tar --no-xattrs ${excludeArgs} -cf - -C ${sh(dirname(localDir))} ${sh(localDir.split('/').pop())} ` +
			`| ssh ${SSH_OPTS.join(' ')} ${sh(this.ssh)} ` +
			`${sh(`rm -rf ${sh(remoteDir)} && mkdir -p ${sh(dirname(remoteDir))} && tar -xf - -C ${sh(dirname(remoteDir))}`)}`;
		const result = spawnSync('bash', ['-c', pipeline], {
			encoding: 'utf8',
			timeout: 600_000,
			maxBuffer: 64 * 1024 * 1024
		});
		if (result.status !== 0) {
			throw new Error(
				`transfert de ${localDir} vers ${remoteDir} échoué : ${(result.stderr || result.stdout || '').trim()}`
			);
		}
	}

	readFile(path) {
		return this.run(`cat ${sh(path)}`).stdout;
	}

	writeFile(path, content) {
		// Content goes through stdin so quoting can never corrupt it.
		const command = `mkdir -p ${sh(dirnameOf(path))} && cat > ${sh(path)}`;
		const result = this.ssh
			? spawnSync('ssh', [...SSH_OPTS, this.ssh, command], { input: content, encoding: 'utf8' })
			: spawnSync('bash', ['-c', command], { input: content, encoding: 'utf8' });
		if (result.status !== 0) {
			throw new Error(`écriture de ${path} échouée : ${(result.stderr || '').trim()}`);
		}
	}

	exists(path) {
		return this.run(`test -e ${sh(path)}`, { allowFailure: true }).status === 0;
	}

	/** Readiness probe that does not depend on curl's exit-code quirks. */
	httpStatus(url, { timeoutSeconds = 2 } = {}) {
		const result = this.run(
			`curl -s -o /dev/null -w '%{http_code}' --max-time ${timeoutSeconds} ${sh(url)}`,
			{ allowFailure: true }
		);
		return result.stdout.trim();
	}

	httpBody(url, { timeoutSeconds = 5 } = {}) {
		return this.run(`curl -fsS --max-time ${timeoutSeconds} ${sh(url)}`, {
			allowFailure: true
		}).stdout;
	}
}

export async function findFreePort() {
	return new Promise((resolve, reject) => {
		const server = createServer();
		server.unref();
		server.on('error', reject);
		server.listen(0, '127.0.0.1', () => {
			const port = server.address().port;
			server.close(() => resolve(port));
		});
	});
}

export class Tunnel {
	constructor({ host, forwards }) {
		this.host = host;
		this.forwards = forwards; // [{local, remote}]
		// Unix socket paths are limited to ~104 bytes: never put the control
		// socket under the (long) artifact directory.
		this.socket = `/tmp/sveltefin-parity-ssh-${process.pid}-${Date.now()}.sock`;
		this.process = null;
	}

	async open() {
		if (!this.host.ssh) return;
		mkdirSync(dirname(this.socket), { recursive: true });
		const args = ['-M', '-S', this.socket, '-f', '-N', ...SSH_OPTS];
		for (const forward of this.forwards) {
			args.push('-L', `127.0.0.1:${forward.local}:127.0.0.1:${forward.remote}`);
		}
		args.push(this.host.ssh);

		const result = spawnSync('ssh', args, { encoding: 'utf8' });
		if (result.status !== 0) {
			throw new Error(`tunnel SSH impossible : ${(result.stderr || '').trim()}`);
		}

		for (const forward of this.forwards) {
			await waitForPort(forward.local);
		}
	}

	close() {
		if (!this.host.ssh) return;
		spawnSync('ssh', ['-S', this.socket, '-O', 'exit', this.host.ssh], { encoding: 'utf8' });
		if (existsSync(this.socket)) spawnSync('rm', ['-f', this.socket]);
	}
}

async function waitForPort(port) {
	const deadline = Date.now() + 10_000;
	while (Date.now() < deadline) {
		const ok = await new Promise((resolve) => {
			const socket = createConnection({ host: '127.0.0.1', port });
			socket.once('connect', () => {
				socket.destroy();
				resolve(true);
			});
			socket.once('error', () => resolve(false));
		});
		if (ok) return;
		await new Promise((resolve) => setTimeout(resolve, 200));
	}
	throw new Error(`port local ${port} non ouvert après 10 s`);
}

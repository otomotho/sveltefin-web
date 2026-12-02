// `qa/ids.json` is the contract between provisioning and the harness.
//
// It contains test-only credentials, so it is gitignored and never copied into
// artifacts. The harness fails loudly (never silently skips a scenario) when
// the file is missing, malformed, or lacks the admin account.

import { readFileSync, existsSync } from 'node:fs';

export class IdsError extends Error {
	constructor(message, path) {
		super(message);
		this.name = 'IdsError';
		this.path = path;
	}
}

export function loadIds(path) {
	if (!existsSync(path)) {
		throw new IdsError(
			`qa/ids.json absent (${path}). Le harnais dual-run en a besoin pour se connecter.\n` +
				'Lance d’abord : node qa/provision.mjs --base-url <url-du-serveur> (voir qa/README.md).',
			path
		);
	}

	let parsed;
	try {
		parsed = JSON.parse(readFileSync(path, 'utf8'));
	} catch (error) {
		throw new IdsError(`qa/ids.json illisible (${path}) : ${error.message}`, path);
	}

	const admin = parsed?.credentials?.admin;
	const serverId = parsed?.server?.id;
	if (typeof admin?.username !== 'string' || admin.username.length === 0) {
		throw new IdsError('qa/ids.json ne contient pas credentials.admin.username', path);
	}
	if (typeof admin?.password !== 'string' || admin.password.length === 0) {
		throw new IdsError('qa/ids.json ne contient pas credentials.admin.password', path);
	}
	if (typeof serverId !== 'string' || serverId.length === 0) {
		throw new IdsError('qa/ids.json ne contient pas server.id', path);
	}

	return parsed;
}

/**
 * Credentials used by the scenario. Only the admin account is needed for the
 * `login` smoke; the server id must match the running container or the
 * reference client refuses the saved server (ServerMismatch).
 */
export function credentialsFor(ids) {
	return {
		username: ids.credentials.admin.username,
		password: ids.credentials.admin.password,
		serverId: ids.server.id,
		serverName: ids.server.name || 'Sveltefin QA'
	};
}

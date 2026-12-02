import { isApiError } from '../api/index.js';
import { probeServer } from './probe.js';
import type { PublicServerInfo } from './types.js';
import { ServerValidationError } from './types.js';

/**
 * Version minimale supportée, alignée sur `MINIMUM_VERSION` de
 * `@jellyfin/sdk` 1.0.2 (`lib/versions.js`). Le SDK n'est importable que depuis
 * `$lib/api` (règle ESLint), d'où cette constante locale documentée.
 */
export const MIN_SERVER_VERSION = '10.10.0';

function parseVersion(version: string): number[] | null {
	if (typeof version !== 'string' || version.trim() === '') return null;

	const parts = version.split('.').map((part) => Number(part));
	if (parts.length === 0 || parts.some((part) => !Number.isInteger(part) || part < 0)) {
		return null;
	}

	return parts;
}

/**
 * Compare deux versions numériques pointées (`1.2.3`), `1` si `a > b`.
 * Lève `TypeError` si l'une n'est pas au format numérique de Jellyfin.
 */
export function compareVersions(a: string, b: string): number {
	const left = parseVersion(a);
	const right = parseVersion(b);
	if (!left || !right) {
		throw new TypeError('Version Jellyfin non numérique');
	}

	const length = Math.max(left.length, right.length);
	for (let index = 0; index < length; index += 1) {
		const value = left[index] ?? 0;
		const other = right[index] ?? 0;
		if (value < other) return -1;
		if (value > other) return 1;
	}

	return 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Valide la forme de `GET /System/Info/Public` ; `null` si ce n'est pas Jellyfin. */
export function parsePublicServerInfo(raw: unknown): PublicServerInfo | null {
	if (!isRecord(raw)) return null;

	const { Id, Version, ServerName, LocalAddress } = raw;
	if (typeof Id !== 'string' || !Id) return null;
	if (typeof Version !== 'string' || !parseVersion(Version)) return null;

	return {
		Id,
		ServerName: typeof ServerName === 'string' && ServerName ? ServerName : '',
		Version,
		...(typeof LocalAddress === 'string' && LocalAddress ? { LocalAddress } : {})
	};
}

export type ServerProbe = (url: string) => Promise<unknown>;

function toValidationError(caught: unknown, url: string): ServerValidationError {
	if (caught instanceof ServerValidationError) return caught;

	if (isApiError(caught)) {
		const status = caught.status;
		if (status !== undefined && status >= 400 && status < 500) {
			return new ServerValidationError('not-jellyfin', url, { status });
		}

		return new ServerValidationError('unreachable', url, {
			...(status !== undefined ? { status } : {})
		});
	}

	return new ServerValidationError('unreachable', url);
}

/**
 * Valide un serveur via `/System/Info/Public`, sans jeton :
 * injoignable, non-Jellyfin, version trop ancienne et Id inattendu sont distincts.
 */
export async function validateServer(
	url: string,
	probe: ServerProbe = probeServer,
	expectedId?: string
): Promise<PublicServerInfo> {
	let raw: unknown;
	try {
		raw = await probe(url);
	} catch (caught) {
		throw toValidationError(caught, url);
	}

	const info = parsePublicServerInfo(raw);
	if (!info) {
		throw new ServerValidationError('not-jellyfin', url);
	}

	if (expectedId && info.Id !== expectedId) {
		throw new ServerValidationError('id-mismatch', url);
	}

	if (compareVersions(info.Version, MIN_SERVER_VERSION) < 0) {
		throw new ServerValidationError('version-too-old', url, { version: info.Version });
	}

	return info;
}

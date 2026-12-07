import { fetchLocalJson } from '../api/index.js';
import { normalizeAddress } from './address.js';
import type { ServerCandidate } from './types.js';
import { ConnectionMode } from './types.js';

export interface LoadConfigOptions {
	/** Base de résolution de `config.json` ; par défaut la page courante. */
	readonly baseUrl?: string;
	readonly timeoutMs?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Lit `config.json` comme la référence (`fetchLocal('config.json')`).
 * `fetchLocalJson` rend `null` pour un fichier absent, un JSON invalide ou une
 * panne réseau : l'appelant garde alors ses valeurs par défaut (`servers: []`).
 */
export async function loadWebConfig(
	options: LoadConfigOptions = {}
): Promise<Record<string, unknown> | null> {
	const data = await fetchLocalJson<unknown>('config.json', {
		baseUrl: options.baseUrl,
		timeoutMs: options.timeoutMs
	});

	return isRecord(data) ? data : null;
}

/**
 * Serveurs déclarés dans `config.json` (`servers: string[]` dans la référence).
 * Ils sont traités comme des adresses manuelles : `initApiClient` de la référence
 * les enregistre avec `LastConnectionMode: Manual` et `manualAddressOnly: true`.
 */
export async function loadConfigCandidates(
	options: LoadConfigOptions = {}
): Promise<ServerCandidate[]> {
	const config = await loadWebConfig(options);
	const servers = config?.servers;

	if (!Array.isArray(servers)) return [];

	return servers
		.filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0)
		.map((entry) => normalizeAddress(entry))
		.filter((entry) => entry.length > 0)
		.map((url) => ({
			source: 'config' as const,
			url,
			mode: ConnectionMode.Manual,
			manualAddressOnly: true
		}));
}

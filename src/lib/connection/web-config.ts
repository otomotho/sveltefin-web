import axios from 'axios';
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

function configUrl(baseUrl?: string): string {
	const base = baseUrl ?? (typeof document !== 'undefined' ? document.baseURI : undefined);

	if (base && base !== 'about:blank') {
		try {
			return new URL('config.json', base).href;
		} catch {
			// Base inutilisable (ex. `about:blank` sous test) : on garde le relatif.
		}
	}

	return 'config.json';
}

/**
 * Lit `config.json` comme la référence (`fetchLocal('config.json')`), en relatif
 * et de façon tolérante : fichier absent, JSON invalide, panne réseau → `null`.
 * Aucune erreur n'est journalisée : le contenu ne porte pas de secret.
 */
async function loadWebConfig(options: LoadConfigOptions): Promise<Record<string, unknown> | null> {
	try {
		const response = await axios.get<unknown>(configUrl(options.baseUrl), {
			timeout: options.timeoutMs ?? 5000,
			responseType: 'json',
			validateStatus: () => true,
			headers: { Accept: 'application/json' }
		});

		if (response.status >= 400) return null;

		let data = response.data;
		if (typeof data === 'string') {
			try {
				data = JSON.parse(data);
			} catch {
				return null;
			}
		}

		return isRecord(data) ? data : null;
	} catch {
		return null;
	}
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

/**
 * Lecture des assets locaux servis à côté du client (`config.json`, `manifest.json`).
 *
 * Ce ne sont pas des appels à l'API Jellyfin, mais c'est le seul autre accès
 * réseau autorisé : il vit donc ici, dans `$lib/api`, pour que la règle
 * « aucun client HTTP ailleurs » n'ait pas de trou. Tolérant par conception :
 * fichier absent, JSON invalide ou panne réseau rendent `null`, jamais une
 * exception — l'appelant retombe sur ses valeurs par défaut.
 */
export interface FetchLocalJsonOptions {
	/** Base de résolution du chemin relatif ; par défaut la page courante. */
	readonly baseUrl?: string;
	readonly timeoutMs?: number;
}

const ABSOLUTE_URL = /^[a-z][a-z0-9+.-]*:\/\//i;
const DEFAULT_TIMEOUT_MS = 5000;

function resolveUrl(relativePath: string, baseUrl?: string): string {
	if (ABSOLUTE_URL.test(relativePath) || relativePath.startsWith('//')) {
		throw new TypeError('fetchLocalJson : chemin relatif attendu');
	}

	const base = baseUrl ?? (typeof document !== 'undefined' ? document.baseURI : undefined);
	if (base && base !== 'about:blank') {
		try {
			return new URL(relativePath, base).href;
		} catch {
			// Base inutilisable (ex. `about:blank` sous test) : on garde le relatif.
		}
	}

	return relativePath;
}

export async function fetchLocalJson<T = unknown>(
	relativePath: string,
	options: FetchLocalJsonOptions = {}
): Promise<T | null> {
	const url = resolveUrl(relativePath, options.baseUrl);
	const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
	const controller = new AbortController();
	const timer = timeoutMs > 0 ? setTimeout(() => controller.abort(), timeoutMs) : undefined;

	try {
		const response = await fetch(url, {
			signal: controller.signal,
			cache: 'no-store',
			headers: { Accept: 'application/json' }
		});

		if (!response.ok) return null;

		return (await response.json()) as T;
	} catch {
		return null;
	} finally {
		clearTimeout(timer);
	}
}

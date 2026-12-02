import { createJellyfinApiClient } from '../api/index.js';

/**
 * Sonde publique d'un serveur : `GET /System/Info/Public`.
 *
 * Elle passe par `$lib/api` comme tout appel HTTP (en-têtes, timeout, erreurs
 * normalisées, trace). Aucun jeton n'est fourni : la sonde ne peut pas déclencher
 * d'action authentifiée.
 */
export interface ServerProbeOptions {
	readonly timeoutMs?: number;
	readonly deviceInfo?: { readonly id: string; readonly name: string };
}

/** Identité neutre : `/System/Info/Public` ne dépend d'aucune session. */
const PROBE_DEVICE_INFO = { id: 'sveltefin-web-discovery', name: 'sveltefin-web' } as const;

export async function probeServer(url: string, options: ServerProbeOptions = {}): Promise<unknown> {
	const client = createJellyfinApiClient({
		baseUrl: url,
		deviceInfo: options.deviceInfo ?? PROBE_DEVICE_INFO,
		timeoutMs: options.timeoutMs ?? 5000,
		retry: { maxRetries: 0 }
	});

	return client.getPublicSystemInfo();
}

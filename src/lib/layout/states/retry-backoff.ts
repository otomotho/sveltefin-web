/**
 * Délai de reprise d'un serveur injoignable : 2 s, 4 s, 8 s… plafonné à 30 s.
 *
 * Le backoff évite de marteler un serveur arrêté (au boot, un client ouvert sur
 * un serveur éteint relancerait sinon une requête par seconde) tout en reprenant
 * seul dès que le serveur revient.
 */
export const RETRY_BASE_MS = 2_000;
export const RETRY_MAX_MS = 30_000;

export function retryDelayMs(
	attempt: number,
	baseMs: number = RETRY_BASE_MS,
	maxMs: number = RETRY_MAX_MS
): number {
	const step = Number.isFinite(attempt) ? Math.max(0, Math.floor(attempt)) : 0;

	return Math.min(baseMs * 2 ** step, maxMs);
}

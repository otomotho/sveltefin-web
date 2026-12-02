import { normalizeHash } from '../router/normalize.js';

/**
 * Cible de redirection du login.
 *
 * La référence (`session/login/index.js`) lit `params.url`, mais les liens
 * internes de jellyfin-web utilisent aussi `?returnUrl=`. On accepte les deux,
 * dans cet ordre, et **on ne redirige jamais hors de l'application** : une URL
 * absolue, un schéma (`javascript:`, `https:`) ou un protocole-relative
 * (`//exemple`) retombent sur `#/home`. Un jeton ne doit jamais transiter par
 * l'URL de retour.
 */
export const LOGIN_HOME = '#/home';

function decode(value: string): string {
	try {
		return decodeURIComponent(value);
	} catch {
		return value;
	}
}

function firstString(value: unknown): string | null {
	if (typeof value === 'string') return value;
	if (Array.isArray(value) && typeof value[0] === 'string') return value[0];
	return null;
}

/**
 * Résout la cible depuis la query de route.
 * Retourne `null` quand aucune cible locale valide n'est fournie.
 */
export function resolveLoginTarget(
	query: Readonly<Record<string, unknown>> | undefined
): string | null {
	const raw = firstString(query?.returnUrl) ?? firstString(query?.url);
	if (!raw) return null;

	const candidate = decode(raw.trim());
	if (candidate.length === 0) return null;

	// Schéma explicite (http:, javascript:, data:…) ou protocole-relative.
	if (/^[a-z][a-z0-9+.-]*:/i.test(candidate)) return null;
	if (candidate.startsWith('//') || candidate.startsWith('/\\')) return null;

	const hash = candidate.startsWith('#')
		? candidate
		: candidate.startsWith('/')
			? `#${candidate}`
			: `#/${candidate}`;

	// Rejette `#evil`, garde uniquement les routes hash internes.
	if (!hash.startsWith('#/')) return null;

	const normalized = normalizeHash(hash).hash;
	if (normalized === '#/login') return null;

	return normalized;
}

/** Query du hash courant, sans dépendre du routeur (composant autonome). */
export function readLoginQuery(hash?: string): Record<string, string> {
	if (hash === undefined && typeof window === 'undefined') return {};

	const params = normalizeHash(hash ?? window.location.hash).query;
	return Object.fromEntries(params.entries());
}

// Garde des routes d'administration.
//
// La référence (`ConnectionRequired` de `jellyfin-web@6d967b1`, niveau `admin`)
// ne masque pas le dashboard à un utilisateur standard : elle le renvoie vers
// l'accueil (`navigate('/home')` dans `bounce()`). Ce module décide la cible de
// redirection sans dépendre du DOM ; le shell l'applique avant de rendre le
// moindre écran admin, donc aucun chunk d'écran n'est chargé.

import type { Resolution } from '#lib/router/match.js';
import type { ConnectionState } from '#lib/session/connection.svelte.js';

export const DASHBOARD_REDIRECT = '#/home';

export function isDashboardResolution(resolution: Resolution | null): boolean {
	if (!resolution || resolution.kind !== 'route') return false;
	const { id, group } = resolution.route;

	return id === 'dashboard' || group === 'dashboard' || group === 'dashboard-legacy';
}

/**
 * Cible de redirection pour la route courante, ou `null` quand la garde
 * existante (chargement, connexion, accès réservé) doit s'appliquer.
 */
export function dashboardRedirectTarget(
	resolution: Resolution | null,
	state: ConnectionState
): string | null {
	if (!isDashboardResolution(resolution)) return null;
	if (state.status !== 'connected') return null;
	if (state.user?.isAdmin === true) return null;
	if (!state.user) return null;

	return DASHBOARD_REDIRECT;
}

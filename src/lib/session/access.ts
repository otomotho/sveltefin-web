import { resolveLocation } from '../router/match.js';
import type { ConnectionAccess } from './connection.svelte.js';
import type { AccessLevel } from '../router/routes.js';

/**
 * Traduit le niveau d'accès de la table de routes vers la garde du shell.
 *
 * Le manifeste (#5) distingue quatre niveaux ; le shell n'en connaît que trois.
 * L'assistant de premier lancement (`wizard`) n'a pas de session par
 * définition : il est public pour la garde, l'écran lui-même gérant son état.
 */
export function guardAccessForLevel(level: AccessLevel | string): ConnectionAccess {
	switch (level) {
		case 'admin':
			return 'admin';
		case 'user':
			return 'user';
		default:
			return 'public';
	}
}

/**
 * Garde effective d'un hash du routeur. Une route inconnue (fallback) reste
 * publique : le placeholder existant doit continuer à s'afficher, et le
 * routeur est seul juge de ce qu'il rend.
 */
export function guardAccessForHash(hash: string): ConnectionAccess {
	const resolution = resolveLocation(hash);
	if (resolution.kind !== 'route') return 'public';

	return guardAccessForLevel(resolution.route.access);
}

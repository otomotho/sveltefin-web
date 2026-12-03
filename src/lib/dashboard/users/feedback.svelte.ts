/**
 * Retour de navigation entre l'édition d'un utilisateur et la liste (#56).
 *
 * La référence navigue vers `/dashboard/users` avec
 * `state: { openSavedToast: true }` après une sauvegarde de profil. Le routeur
 * de Sveltefin n'a pas d'état de navigation : ce petit module porte le drapeau
 * le temps d'un rendu, puis la liste le consomme (un seul affichage).
 */
let saved = $state(false);

export function markUsersSaved(): void {
	saved = true;
}

export function getUsersSaved(): boolean {
	return saved;
}

export function consumeUsersSaved(): boolean {
	if (!saved) return false;

	saved = false;
	return true;
}

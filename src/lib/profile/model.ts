/**
 * Modèle de la page profil (#45).
 *
 * La référence est `jellyfin-web@6d967b1`,
 * `apps/legacy/routes/user/userprofile.tsx` : l'écran se limite à l'identité
 * (nom affiché + avatar) et au formulaire de mot de passe. Il ne contient ni
 * édition du nom, ni liste de sessions, ni réglage de préférences — ces blocs
 * vivent sur d'autres routes de la référence.
 */
import type { UserDto } from '#lib/api/index.js';

/** Fichier minimal nécessaire à la validation : `File` ou tout objet typé MIME. */
export interface AvatarFileLike {
	readonly type?: string;
}

/**
 * Valve locale de la référence (regex `image.*` sur `file.type`) : un type
 * absent ou non-image est refusé. La taille est laissée au serveur, qui
 * applique sa propre limite ; la référence n'en vérifie aucune côté client.
 */
export function isAvatarImage(file: AvatarFileLike | null | undefined): boolean {
	return typeof file?.type === 'string' && /^image\//i.test(file.type);
}

/**
 * Bouton « Ajouter une image » : seulement sans image, et seulement si le
 * compte courant est administrateur ou si la cible autorise ses préférences
 * (`userprofile.tsx` lignes 55-61).
 */
export function canUploadAvatar(currentUser: UserDto | null, user: UserDto): boolean {
	if (user.PrimaryImageTag) return false;

	return (
		currentUser?.Policy?.IsAdministrator === true ||
		user.Policy?.EnableUserPreferenceAccess === true
	);
}

/** Bouton « Supprimer l'image » : une image existante suffit, comme la référence. */
export function canDeleteAvatar(user: UserDto): boolean {
	return Boolean(user.PrimaryImageTag);
}

/**
 * Compte visé par `#/userprofile?userId=…`. La référence lit ce paramètre hors
 * schéma typé (menu utilisateur, `AppUserMenu.tsx`) ; on fait de même via la
 * query brute de la résolution.
 */
export function requestedProfileUserId(rawQuery: URLSearchParams | undefined): string | null {
	const value = rawQuery?.get('userId')?.trim();
	return value ? value : null;
}

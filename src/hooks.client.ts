// Gestion des erreurs côté client (SvelteKit).
//
// Sans ce hook, SvelteKit journalise l'erreur brute dans la console (`console.error`)
// pour toute erreur de kind `unknown`, avec sa pile et parfois des données de la
// requête. On ne journalise jamais l'objet : la frontière de route affiche déjà un
// message traduit et sûr, et la console doit rester sans donnée sensible.

import type { HandleClientError } from '@sveltejs/kit/hooks';

export const handleError: HandleClientError = () => ({
	message: 'An unexpected error occurred.'
});

/**
 * Chargement paresseux et mémorisé des modules du SDK Jellyfin.
 *
 * Le client généré `@jellyfin/sdk` (une classe par domaine, plus leurs modèles)
 * pèse la moitié du JavaScript initial quand il est importé statiquement. Ses
 * getters (`getUserApi`, `getLibraryApi`…) ne servent qu'à construire une
 * instance au moment d'un appel : ils sont donc chargés au premier usage, un
 * module par domaine, et jamais par le barrel `lib/utils/api/index.js` qui
 * embarquerait les 48 modules d'un coup.
 *
 * L'échec d'un chargement (réseau, chunk manquant après déploiement) n'est pas
 * mémorisé : l'appel suivant retente.
 */

export function lazyImport<T>(load: () => Promise<T>): () => Promise<T> {
	let cached: Promise<T> | undefined;

	return () => {
		cached ??= load().catch((error: unknown) => {
			cached = undefined;
			throw error;
		});

		return cached;
	};
}

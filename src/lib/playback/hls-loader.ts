/**
 * Chargement paresseux et partagé de hls.js.
 *
 * Le module pèse ~178 Ko gzip et vit dans son propre chunk. `HlsPlayer` ne le
 * charge qu'au montage, c'est-à-dire après la négociation `PlaybackInfo` : le
 * téléchargement se retrouvait alors entre la décision et le premier segment.
 * La page de lecture peut lancer ce chargement en parallèle de la négociation
 * quand une décision de transcode est possible ; la promesse est mémorisée pour
 * que le montage du lecteur réutilise le téléchargement déjà en cours.
 */

type HlsModule = typeof import('hls.js');

let pending: Promise<HlsModule> | null = null;

/** Charge (une seule fois) le chunk hls.js. */
export function loadHlsModule(): Promise<HlsModule> {
	pending ??= import('hls.js');
	return pending;
}

/**
 * Lance le chargement sans attendre. Un échec libère la promesse pour qu'un
 * nouveau montage du lecteur puisse réessayer.
 */
export function preloadHlsModule(): void {
	void loadHlsModule().catch(() => {
		pending = null;
	});
}

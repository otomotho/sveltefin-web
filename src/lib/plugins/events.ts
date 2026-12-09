/**
 * Bus d'événements minimal des plugins internes.
 *
 * Les plugins ne s'importent pas entre eux : `rating` publie une écriture
 * Jellyfin réussie, `simkl` s'y abonne. Un abonné défaillant ne casse jamais
 * l'émetteur (les erreurs sont avalées) et un plugin inactif n'a aucun effet
 * de bord puisqu'il n'est pas monté.
 */
import type { BaseItemDto } from '../api/index.js';

export interface RatingWrittenEvent {
	readonly itemId: string;
	readonly type: BaseItemDto['Type'];
	readonly providerIds: Readonly<Record<string, string>>;
	/** Note 1–10, ou `null` quand l'utilisateur l'a retirée. */
	readonly rating: number | null;
}

export type RatingWrittenListener = (event: RatingWrittenEvent) => void | Promise<void>;

const listeners = new Set<RatingWrittenListener>();

/** Abonne un listener ; retourne la fonction de désabonnement. */
export function onRatingWritten(listener: RatingWrittenListener): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

/** Publie l'événement après une écriture Jellyfin réussie. */
export function emitRatingWritten(event: RatingWrittenEvent): void {
	for (const listener of [...listeners]) {
		try {
			const result = listener(event);
			if (result && typeof result.then === 'function') void result.catch(() => {});
		} catch {
			// Un abonné ne doit jamais faire échouer l'écriture Jellyfin.
		}
	}
}

/** Vide le bus (tests). */
export function resetRatingWritten(): void {
	listeners.clear();
}

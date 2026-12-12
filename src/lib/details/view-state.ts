/**
 * État local de la fiche, mémorisé par item pour survivre à un aller-retour
 * vers le lecteur (audit P1-4).
 *
 * Le routeur hash démonte l'écran à chaque changement de route : au retour,
 * `DetailsPage` est reconstruit et perdrait le dépliage du synopsis. La référence
 * conserve cet état dans le DOM de la page (elle ne démonte pas l'écran) ; ici
 * l'écran est éphémère, donc l'état vit dans `sessionStorage`, clé par item.
 *
 * Même stratégie que les pistes : miroir mémoire de session, stockage
 * best-effort, aucune exception.
 */

export interface DetailsViewState {
	readonly overviewExpanded: boolean;
}

type ViewStorage = Pick<Storage, 'getItem' | 'setItem'> & Partial<Pick<Storage, 'removeItem'>>;

const KEY_PREFIX = 'sveltefin:details-view:';
const memory = new Map<string, DetailsViewState>();

function defaultStorage(): ViewStorage | null {
	try {
		return typeof sessionStorage === 'undefined' ? null : sessionStorage;
	} catch {
		return null;
	}
}

function storageKey(itemId: string): string {
	return `${KEY_PREFIX}${itemId}`;
}

export function readDetailsViewState(
	itemId: string | null | undefined,
	storage: Pick<Storage, 'getItem'> | null = defaultStorage()
): DetailsViewState | null {
	if (!itemId) return null;

	const cached = memory.get(itemId);
	if (cached) return cached;

	let raw: string | null;
	try {
		raw = storage?.getItem(storageKey(itemId)) ?? null;
	} catch {
		return null;
	}
	if (!raw) return null;

	try {
		const parsed: unknown = JSON.parse(raw);
		if (typeof parsed !== 'object' || parsed === null) return null;
		const state: DetailsViewState = {
			overviewExpanded: (parsed as { overviewExpanded?: unknown }).overviewExpanded === true
		};
		memory.set(itemId, state);
		return state;
	} catch {
		return null;
	}
}

export function writeDetailsViewState(
	itemId: string | null | undefined,
	state: DetailsViewState,
	storage: ViewStorage | null = defaultStorage()
): void {
	if (!itemId) return;

	memory.set(itemId, state);
	try {
		storage?.setItem(storageKey(itemId), JSON.stringify(state));
	} catch {
		// Stockage indisponible : la mémoire de session suffit.
	}
}

/** Vide le miroir mémoire (tests uniquement). */
export function resetDetailsViewStateMemory(): void {
	memory.clear();
}

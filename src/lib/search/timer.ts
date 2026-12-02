/**
 * Ordonnanceur du debounce de recherche.
 *
 * Injecté dans le store pour que les tests déclenchent les paliers de façon
 * déterministe, sans faux timers globaux. La production utilise `setTimeout`.
 */
export interface SearchTimer {
	set(callback: () => void, delayMs: number): unknown;
	clear(handle: unknown): void;
}

export const defaultSearchTimer: SearchTimer = {
	set(callback, delayMs) {
		return setTimeout(callback, delayMs);
	},
	clear(handle) {
		if (handle !== undefined) clearTimeout(handle as ReturnType<typeof setTimeout>);
	}
};

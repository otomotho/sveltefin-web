/**
 * Ordonnanceur manuel pour les tests de debounce.
 *
 * Le store de recherche reçoit un `SearchTimer` injectable : les tests
 * contrôlent ainsi exactement quand un palier de debounce se déclenche, sans
 * faux timers globaux et sans attente réelle.
 */
import type { SearchTimer } from '../../src/lib/search/timer.js';

export interface ManualTimer extends SearchTimer {
	/** Délais demandés, dans l'ordre des planifications. */
	readonly delays: readonly number[];
	/** Nombre de callbacks encore planifiés. */
	readonly pendingCount: number;
	/** Exécute tous les callbacks planifiés (les nouveaux restent planifiés). */
	runAll(): void;
}

export function createManualTimer(): ManualTimer {
	const callbacks = new Map<number, () => void>();
	const delays: number[] = [];
	let nextHandle = 1;

	return {
		delays,
		get pendingCount() {
			return callbacks.size;
		},
		set(callback: () => void, delayMs: number) {
			const handle = nextHandle;
			nextHandle += 1;
			delays.push(delayMs);
			callbacks.set(handle, callback);
			return handle;
		},
		clear(handle: unknown) {
			if (typeof handle === 'number') callbacks.delete(handle);
		},
		runAll() {
			const pending = [...callbacks.entries()];
			callbacks.clear();
			for (const [, callback] of pending) callback();
		}
	};
}

import type { StorageLike } from '#lib/connection/index.js';

export interface MemoryStorage extends StorageLike {
	readonly values: Map<string, string>;
	writes: number;
	removals: number;
	snapshot(): Record<string, string>;
}

/** `StorageLike` en mémoire, avec compteurs pour prouver l'absence d'écriture. */
export function memoryStorage(initial: Record<string, string> = {}): MemoryStorage {
	const values = new Map(Object.entries(initial));

	return {
		values,
		writes: 0,
		removals: 0,
		getItem: (key) => values.get(key) ?? null,
		setItem(key, value) {
			this.writes += 1;
			values.set(key, value);
		},
		removeItem(key) {
			this.removals += 1;
			values.delete(key);
		},
		snapshot() {
			return Object.fromEntries([...values.entries()].sort(([a], [b]) => a.localeCompare(b)));
		}
	};
}

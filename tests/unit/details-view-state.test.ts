import { beforeEach, describe, expect, it } from 'bun:test';

import {
	readDetailsViewState,
	resetDetailsViewStateMemory,
	writeDetailsViewState
} from '../../src/lib/details/view-state.js';

function memoryStorage(values: Record<string, string> = {}) {
	const store = new Map(Object.entries(values));
	return {
		getItem: (key: string) => store.get(key) ?? null,
		setItem: (key: string, value: string) => void store.set(key, value),
		removeItem: (key: string) => void store.delete(key)
	};
}

beforeEach(() => {
	resetDetailsViewStateMemory();
});

describe('état de vue de la fiche', () => {
	it('mémorise le synopsis déplié et le relit au retour', () => {
		const storage = memoryStorage();

		writeDetailsViewState('movie-1', { overviewExpanded: true }, storage);

		expect(readDetailsViewState('movie-1', storage)).toEqual({ overviewExpanded: true });
	});

	it('replie par défaut un item inconnu', () => {
		expect(readDetailsViewState('movie-1', memoryStorage())).toBeNull();
	});

	it('ignore un JSON corrompu et ne jette jamais', () => {
		const storage = memoryStorage({ 'sveltefin:details-view:movie-1': 'nope' });

		expect(readDetailsViewState('movie-1', storage)).toBeNull();
		expect(() => writeDetailsViewState('movie-1', { overviewExpanded: false }, null)).not.toThrow();
	});
});

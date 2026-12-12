import { beforeEach, describe, expect, it } from 'bun:test';

import {
	readTrackPreference,
	resetTrackPreferenceMemory,
	writeTrackPreference
} from '../../src/lib/playback/track-preference.js';

function memoryStorage(values: Record<string, string> = {}) {
	const store = new Map(Object.entries(values));
	return {
		getItem: (key: string) => store.get(key) ?? null,
		setItem: (key: string, value: string) => void store.set(key, value),
		removeItem: (key: string) => void store.delete(key)
	};
}

beforeEach(() => {
	resetTrackPreferenceMemory();
});

describe('préférence de piste par item', () => {
	it('enregistre et relit un choix audio et un sous-titre', () => {
		const storage = memoryStorage();

		writeTrackPreference('movie-1', { audio: 2 }, storage);
		writeTrackPreference('movie-1', { subtitle: -1 }, storage);

		expect(readTrackPreference('movie-1', storage)).toEqual({ audio: 2, subtitle: -1 });
	});

	it('fusionne un changement partiel sans écraser l’autre piste', () => {
		const storage = memoryStorage();

		writeTrackPreference('movie-1', { audio: 1 }, storage);
		writeTrackPreference('movie-1', { subtitle: 3 }, storage);
		writeTrackPreference('movie-1', { audio: 4 }, storage);

		expect(readTrackPreference('movie-1', storage)).toEqual({ audio: 4, subtitle: 3 });
	});

	it('ne valide que des index entiers cohérents', () => {
		const storage = memoryStorage({
			'sveltefin:track-preference:movie-1': JSON.stringify({ audio: -2, subtitle: 1.5 })
		});

		expect(readTrackPreference('movie-1', storage)).toBeNull();
	});

	it('accepte un sous-titre désactivé (-1) et rejette un audio négatif', () => {
		const storage = memoryStorage();

		expect(writeTrackPreference('movie-1', { subtitle: -1 }, storage)).toEqual({ subtitle: -1 });
		expect(writeTrackPreference('movie-1', { audio: -1 }, storage)).toEqual({ subtitle: -1 });
	});

	it('ignore un JSON corrompu et un stockage indisponible', () => {
		const corrupted = memoryStorage({ 'sveltefin:track-preference:movie-1': '{pas du json' });
		expect(readTrackPreference('movie-1', corrupted)).toBeNull();

		expect(() => writeTrackPreference('movie-1', { audio: 0 }, null)).not.toThrow();
		// Le miroir mémoire de session reste la source de vérité.
		expect(readTrackPreference('movie-1', null)).toEqual({ audio: 0 });
	});

	it('ne rend rien sans identifiant d’item', () => {
		expect(readTrackPreference('', memoryStorage())).toBeNull();
		expect(writeTrackPreference(null, { audio: 0 }, memoryStorage())).toBeNull();
	});
});

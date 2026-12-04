import { describe, expect, it } from 'bun:test';

import type { BaseItemDto } from '../../src/lib/api/index.js';
import { queueItemLines, scrollBehavior } from '../../src/lib/queue/model.js';

describe('lignes de la file', () => {
	it('morceau : titre puis artistes, comme getItemTextLines de la référence', () => {
		const item: BaseItemDto = {
			Id: 'song-1',
			Name: 'One More Time',
			Type: 'Audio',
			MediaType: 'Audio',
			Album: 'Discovery',
			ArtistItems: [{ Name: 'Daft Punk', Id: 'artist-1' }]
		};

		expect(queueItemLines(item)).toEqual(['One More Time', 'Daft Punk']);
	});

	it('morceau sans artiste structuré : replie sur Artists', () => {
		const item: BaseItemDto = {
			Id: 'song-2',
			Name: 'Aerodynamic',
			Type: 'Audio',
			MediaType: 'Audio',
			Artists: ['Daft Punk', 'Romanthony']
		};

		expect(queueItemLines(item)).toEqual(['Aerodynamic', 'Daft Punk, Romanthony']);
	});

	it('album seul : l’album passe en première ligne, le titre en seconde', () => {
		const item: BaseItemDto = {
			Id: 'song-3',
			Name: 'Digital Love',
			Type: 'Audio',
			MediaType: 'Audio',
			Album: 'Discovery'
		};

		expect(queueItemLines(item)).toEqual(['Discovery', 'Digital Love']);
	});

	it('épisode : série en première ligne, numéro de saison et d’épisode en seconde', () => {
		const item: BaseItemDto = {
			Id: 'episode-1',
			Name: 'The Beginning',
			Type: 'Episode',
			MediaType: 'Video',
			SeriesName: 'Severance',
			IndexNumber: 2,
			ParentIndexNumber: 1
		};

		expect(queueItemLines(item)).toEqual(['Severance', '1.2 - The Beginning']);
	});

	it('film : titre puis année de production', () => {
		const item: BaseItemDto = {
			Id: 'movie-1',
			Name: 'Dune',
			Type: 'Movie',
			MediaType: 'Video',
			ProductionYear: 2021
		};

		expect(queueItemLines(item)).toEqual(['Dune', '2021']);
	});

	it('média inconnu (métadonnées pas encore chargées) : aucune ligne inventée', () => {
		expect(queueItemLines(null)).toEqual([]);
		expect(queueItemLines({ Id: 'orphelin' })).toEqual([]);
	});
});

describe('défilement vers l’élément courant', () => {
	it('respecte prefers-reduced-motion', () => {
		expect(scrollBehavior(true)).toBe('auto');
		expect(scrollBehavior(false)).toBe('smooth');
	});
});

import { describe, expect, it } from 'bun:test';

import type { BaseItemDto } from '#lib/api/index.js';
import { nextEpisodeOf, nextEpisodePlaybackRequest } from '#lib/playback/index.js';

function episode(id: string, season: number, number: number): BaseItemDto {
	return {
		Id: id,
		Name: `S${season}E${number}`,
		Type: 'Episode',
		MediaType: 'Video',
		SeriesId: 'series-1',
		ParentIndexNumber: season,
		IndexNumber: number
	};
}

const EPISODES = [
	episode('s02e02', 2, 2),
	episode('s01e03', 1, 3),
	episode('s01e01', 1, 1),
	episode('s02e01', 2, 1),
	episode('s01e02', 1, 2)
];

describe('enchaînement d’épisodes (#36)', () => {
	it('suit l’ordre saison/numéro, pas l’ordre renvoyé par le serveur', () => {
		expect(nextEpisodeOf(EPISODES, episode('s01e01', 1, 1))?.Id).toBe('s01e02');
		expect(nextEpisodeOf(EPISODES, episode('s01e02', 1, 2))?.Id).toBe('s01e03');
	});

	it('passe à la saison suivante après le dernier épisode', () => {
		expect(nextEpisodeOf(EPISODES, episode('s01e03', 1, 3))?.Id).toBe('s02e01');
		expect(nextEpisodeOf(EPISODES, episode('s02e01', 2, 1))?.Id).toBe('s02e02');
	});

	it('ne boucle jamais après le dernier épisode', () => {
		expect(nextEpisodeOf(EPISODES, episode('s02e02', 2, 2))).toBeNull();
	});

	it('retrouve l’épisode suivant même si le courant est filtré de la liste', () => {
		const withoutCurrent = EPISODES.filter((item) => item.Id !== 's01e02');
		expect(nextEpisodeOf(withoutCurrent, episode('s01e02', 1, 2))?.Id).toBe('s01e03');
	});

	it('produit la PlaybackRequest existante avec une seule entrée', () => {
		const next = nextEpisodeOf(EPISODES, episode('s01e01', 1, 1));
		expect(nextEpisodePlaybackRequest(next!)).toEqual({
			source: 'episode',
			itemIds: ['s01e02'],
			startIndex: 0,
			shuffle: false
		});
	});
});

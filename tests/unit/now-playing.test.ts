import { describe, expect, it } from 'bun:test';

import type { BaseItemDto } from '#lib/api/index.js';
import {
	isNowPlayingVisible,
	nowPlayingCover,
	nowPlayingTextLines,
	percentFromTicks,
	shouldRestartTrack,
	ticksFromPercent
} from '#lib/playback/now-playing.js';

function item(overrides: Partial<BaseItemDto>): BaseItemDto {
	return { Id: 'item', Name: 'Item', Type: 'Audio', MediaType: 'Audio', ...overrides };
}

describe('barre now-playing — lignes de texte', () => {
	it('album sans artiste : l’album est la ligne principale, la piste la secondaire', () => {
		const lines = nowPlayingTextLines(
			item({
				Name: 'Get Lucky',
				Album: 'Random Access Memories',
				RunTimeTicks: 60_000_000
			})
		);

		expect(lines).toEqual(['Random Access Memories', 'Get Lucky']);
	});

	it('artistes : le nom de la piste reste la ligne principale', () => {
		const lines = nowPlayingTextLines(
			item({
				Name: 'Get Lucky',
				Artists: ['Daft Punk', 'Pharrell Williams'],
				Album: 'Random Access Memories'
			})
		);

		expect(lines).toEqual(['Get Lucky', 'Daft Punk, Pharrell Williams']);
	});

	it('ArtistItems prime sur Artists, comme la référence', () => {
		const lines = nowPlayingTextLines(
			item({
				Name: 'Get Lucky',
				Artists: ['Ignoré'],
				ArtistItems: [{ Name: 'Daft Punk' }]
			})
		);

		expect(lines).toEqual(['Get Lucky', 'Daft Punk']);
	});

	it('épisode vidéo : numéro de saison et d’épisode préfixés', () => {
		const lines = nowPlayingTextLines(
			item({
				Name: 'Pilot',
				Type: 'Episode',
				MediaType: 'Video',
				ParentIndexNumber: 2,
				IndexNumber: 3
			})
		);

		expect(lines).toEqual(['2.3 - Pilot']);
	});

	it('année de production en second recours', () => {
		const lines = nowPlayingTextLines(item({ Name: 'Film', MediaType: 'Video', ProductionYear: 1999 }));

		expect(lines).toEqual(['Film', '1999']);
	});

	it('année masquable et item vide', () => {
		expect(
			nowPlayingTextLines(item({ Name: 'Film', ProductionYear: 1999 }), false)
		).toEqual(['Film']);
		expect(nowPlayingTextLines(null)).toBeNull();
		expect(nowPlayingTextLines(item({ Name: undefined }))).toBeNull();
	});
});

describe('barre now-playing — progression', () => {
	it('convertit position et durée en pourcentage borné', () => {
		expect(percentFromTicks(50, 100)).toBe(50);
		expect(percentFromTicks(120, 100)).toBe(100);
		expect(percentFromTicks(-10, 100)).toBe(0);
		expect(percentFromTicks(50, 0)).toBe(0);
	});

	it('convertit un pourcentage en ticks borné', () => {
		expect(ticksFromPercent(25, 100)).toBe(25);
		expect(ticksFromPercent(250, 100)).toBe(100);
		expect(ticksFromPercent(-5, 100)).toBe(0);
		expect(ticksFromPercent(50, 0)).toBe(0);
	});
});

describe('barre now-playing — pochette', () => {
	it('utilise l’image de l’album quand la piste n’en a pas', () => {
		const cover = nowPlayingCover(
			item({ AlbumId: 'album-1', AlbumPrimaryImageTag: 'album-tag' })
		);

		expect(cover).toEqual({ id: 'album-1', type: 'Primary', tag: 'album-tag' });
	});

	it('préfère l’image propre de l’item', () => {
		const cover = nowPlayingCover(
			item({ ImageTags: { Primary: 'own-tag' }, AlbumId: 'album-1', AlbumPrimaryImageTag: 'a' })
		);

		expect(cover).toEqual({ id: 'item', type: 'Primary', tag: 'own-tag' });
	});

	it('aucune image ne casse la barre', () => {
		expect(nowPlayingCover(null)).toBeNull();
		expect(nowPlayingCover(item({}))).toBeNull();
	});
});

describe('barre now-playing — visibilité', () => {	it('reste absente au repos et après un rechargement (statut idle)', () => {
		expect(isNowPlayingVisible('idle', 'track-1')).toBe(false);
		expect(isNowPlayingVisible('error', 'track-1')).toBe(false);
	});

	it('visible dès qu’une session charge, joue ou se met en pause', () => {
		expect(isNowPlayingVisible('loading', 'track-1')).toBe(true);
		expect(isNowPlayingVisible('playing', 'track-1')).toBe(true);
		expect(isNowPlayingVisible('paused', 'track-1')).toBe(true);
		expect(isNowPlayingVisible('playing', null)).toBe(false);
	});
});

describe('barre now-playing — bouton précédent', () => {
	it('revient au début de la piste au-delà de 5 s, comme la référence', () => {
		expect(shouldRestartTrack(5 * 10_000_000, 3)).toBe(true);
	});

	it('passe à la piste précédente avant 5 s quand il en existe une', () => {
		expect(shouldRestartTrack(4_900_000, 3)).toBe(false);
	});

	it('revient au début quand c’est la première piste, même avant 5 s', () => {
		expect(shouldRestartTrack(0, 0)).toBe(true);
	});
});

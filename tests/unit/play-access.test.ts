import { describe, expect, it } from 'bun:test';

import type { BaseItemDto, UserDto } from '@jellyfin/sdk/lib/generated-client/models';

import {
	PARENTAL_RATING_UNKNOWN,
	evaluatePlayAccess,
	playAccessMessageKey,
	resolveParentalRatingValue
} from '../../src/lib/session/play-access.js';

const RATINGS = [
	{ Name: 'G', RatingScore: { score: 1 } },
	{ Name: 'PG-13', RatingScore: { score: 13 } },
	{ Name: 'R', RatingScore: { score: 17 } },
	{ Name: 'TV-MA', RatingScore: { score: 18 } }
];

function user(policy: Partial<UserDto['Policy']> = {}): Pick<UserDto, 'Policy'> {
	return {
		Policy: {
			EnableMediaPlayback: true,
			EnableAllFolders: true,
			EnabledFolders: [],
			MaxParentalRating: null,
			BlockedTags: [],
			AllowedTags: [],
			BlockUnratedItems: [],
			...policy
		} as UserDto['Policy']
	};
}

function movie(overrides: Partial<BaseItemDto> = {}): BaseItemDto {
	return {
		Id: 'movie-1',
		Name: 'Harbor Lights',
		Type: 'Movie',
		MediaType: 'Video',
		OfficialRating: 'PG-13',
		Tags: [],
		ParentId: 'lib-movies',
		...overrides
	};
}

describe('contrôle d’accès — politique de la référence', () => {
	it('laisse passer un item autorisé', () => {
		expect(
			evaluatePlayAccess({
				user: user({ MaxParentalRating: 13 }),
				item: movie(),
				ancestors: [{ Id: 'lib-movies', Type: 'CollectionFolder' }],
				parentalRatings: RATINGS
			})
		).toBeNull();
	});

	it('refuse la lecture quand EnableMediaPlayback est faux', () => {
		expect(
			evaluatePlayAccess({
				user: user({ EnableMediaPlayback: false }),
				item: movie(),
				parentalRatings: RATINGS
			})
		).toBe('media-playback-disabled');
	});

	it('refuse une note parentale au-dessus du maximum du compte', () => {
		expect(
			evaluatePlayAccess({
				user: user({ MaxParentalRating: 13 }),
				item: movie({ OfficialRating: 'R' }),
				parentalRatings: RATINGS
			})
		).toBe('parental-rating');
	});

	it('accepte une note égale au maximum', () => {
		expect(
			evaluatePlayAccess({
				user: user({ MaxParentalRating: 13 }),
				item: movie({ OfficialRating: 'PG-13' }),
				parentalRatings: RATINGS
			})
		).toBeNull();
	});

	it('refuse un item non classé quand BlockUnratedItems couvre son type', () => {
		expect(
			evaluatePlayAccess({
				user: user({ BlockUnratedItems: ['Movie'] }),
				item: movie({ OfficialRating: null }),
				parentalRatings: RATINGS
			})
		).toBe('unrated');
	});

	it('applique BlockedTags et AllowedTags sans tenir compte de la casse', () => {
		expect(
			evaluatePlayAccess({
				user: user({ BlockedTags: ['gore'] }),
				item: movie({ Tags: ['Gore'] })
			})
		).toBe('blocked-tag');

		expect(
			evaluatePlayAccess({
				user: user({ AllowedTags: ['family'] }),
				item: movie({ Tags: ['Action'] })
			})
		).toBe('allowed-tags');
	});

	it('vérifie l’appartenance à une médiathèque autorisée', () => {
		const child = user({ EnableAllFolders: false, EnabledFolders: ['lib-movies'] });

		expect(
			evaluatePlayAccess({
				user: child,
				item: movie(),
				ancestors: [{ Id: 'lib-movies', Type: 'CollectionFolder' }]
			})
		).toBeNull();

		expect(
			evaluatePlayAccess({
				user: child,
				item: movie(),
				ancestors: [{ Id: 'lib-shows', Type: 'CollectionFolder' }]
			})
		).toBe('folder');
	});

	it('refuse quand aucun dossier n’est autorisé', () => {
		expect(
			evaluatePlayAccess({
				user: user({ EnableAllFolders: false, EnabledFolders: [] }),
				item: movie(),
				ancestors: [{ Id: 'lib-movies', Type: 'CollectionFolder' }]
			})
		).toBe('folder');
	});

	it('ne bloque pas la vérification de dossier sans ancêtres (le serveur filtre déjà)', () => {
		expect(
			evaluatePlayAccess({
				user: user({ EnableAllFolders: false, EnabledFolders: ['lib-movies'] }),
				item: movie()
			})
		).toBeNull();
	});

	it('résout les notes par leur nom, avec une valeur inconnue explicite', () => {
		expect(resolveParentalRatingValue('R', RATINGS)).toBe(17);
		expect(resolveParentalRatingValue('TV-MA', RATINGS)).toBe(18);
		expect(resolveParentalRatingValue('inconnu', RATINGS)).toBe(PARENTAL_RATING_UNKNOWN);
		expect(resolveParentalRatingValue(null, RATINGS)).toBe(PARENTAL_RATING_UNKNOWN);
	});

	it('le refus utilise le message de la référence', () => {
		expect(playAccessMessageKey()).toBe('MessagePlayAccessRestricted');
	});
});

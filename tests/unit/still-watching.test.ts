import { describe, expect, it } from 'bun:test';

import {
	MILLISECONDS_PER_HOUR,
	STILL_WATCHING_CONFIGURATION,
	StillWatchingSession
} from '../../src/lib/playback/still-watching.js';

const HOUR = MILLISECONDS_PER_HOUR;

function episode(id: string, type = 'Episode') {
	return { itemId: id, itemType: type };
}

describe('still-watching — seuils de la référence', () => {
	// `src/plugins/stillWatching/constants.ts` : short 2/1 h, default 3/1,5 h,
	// long 5/2,5 h, veryLong 8/4 h ; disabled = jamais.
	it('reprend exactement la table de la référence', () => {
		expect(STILL_WATCHING_CONFIGURATION.disabled).toEqual({
			count: Number.POSITIVE_INFINITY,
			duration: Number.POSITIVE_INFINITY
		});
		expect(STILL_WATCHING_CONFIGURATION.short).toEqual({ count: 2, duration: 1 * HOUR });
		expect(STILL_WATCHING_CONFIGURATION.default).toEqual({ count: 3, duration: 1.5 * HOUR });
		expect(STILL_WATCHING_CONFIGURATION.long).toEqual({ count: 5, duration: 2.5 * HOUR });
		expect(STILL_WATCHING_CONFIGURATION.veryLong).toEqual({ count: 8, duration: 4 * HOUR });
	});
});

describe('still-watching — décision', () => {
	it('ne déclenche jamais quand la préférence est disabled (défaut)', () => {
		const session = new StillWatchingSession();

		for (let index = 0; index < 10; index += 1) {
			expect(
				session.evaluate({
					...episode(`e${index}`),
					option: 'disabled',
					now: index * 10 * HOUR,
					idleMs: 10 * HOUR
				})
			).toBe('play');
		}
	});

	it('ignore les items qui ne sont pas des épisodes', () => {
		const session = new StillWatchingSession();

		expect(
			session.evaluate({
				...episode('movie-1', 'Movie'),
				option: 'short',
				now: 0,
				idleMs: 0
			})
		).toBe('play');
		expect(
			session.evaluate({
				itemId: null,
				itemType: 'Episode',
				option: 'short',
				now: 0,
				idleMs: 0
			})
		).toBe('play');
		expect(session.playedCount).toBe(0);
	});

	it('déclenche au 4ᵉ épisode avec le profil par défaut (3 items + 1,5 h)', () => {
		const session = new StillWatchingSession();
		const now = 0;

		expect(
			session.evaluate({ ...episode('e1'), option: 'default', now, idleMs: 0 })
		).toBe('play');
		expect(
			session.evaluate({ ...episode('e2'), option: 'default', now: 1 * HOUR, idleMs: 0 })
		).toBe('play');
		expect(
			session.evaluate({ ...episode('e3'), option: 'default', now: 1.5 * HOUR, idleMs: 0 })
		).toBe('play');
		expect(
			session.evaluate({ ...episode('e4'), option: 'default', now: 1.6 * HOUR, idleMs: 0 })
		).toBe('prompt');
	});

	it('déclenche aussi quand l’inactivité atteint la durée, même avec moins d’items', () => {
		const session = new StillWatchingSession();

		expect(
			session.evaluate({ ...episode('e1'), option: 'default', now: 0, idleMs: 0 })
		).toBe('play');
		expect(
			session.evaluate({ ...episode('e2'), option: 'default', now: 1 * HOUR, idleMs: 0 })
		).toBe('play');
		// 2 items seulement, mais 1,5 h de session et 1,5 h d’inactivité.
		expect(
			session.evaluate({
				...episode('e3'),
				option: 'default',
				now: 1.5 * HOUR,
				idleMs: 1.5 * HOUR
			})
		).toBe('prompt');
	});

	it('ne déclenche pas avant la durée même si le compte est atteint', () => {
		const session = new StillWatchingSession();

		for (let index = 0; index < 3; index += 1) {
			expect(
				session.evaluate({
					...episode(`e${index}`),
					option: 'short',
					now: index * 60_000,
					idleMs: 0
				})
			).toBe('play');
		}

		// short = 2 items / 1 h ; le compte est dépassé mais la session dure 3 min.
		expect(
			session.evaluate({
				...episode('e3'),
				option: 'short',
				now: 3 * 60_000,
				idleMs: 0
			})
		).toBe('play');
	});

	it('« Continuer » réarme la session et ne redéclenche pas aussitôt', () => {
		const session = new StillWatchingSession();

		for (let index = 0; index < 3; index += 1) {
			session.evaluate({
				...episode(`e${index}`),
				option: 'default',
				now: index * 30 * 60_000,
				idleMs: 0
			});
		}

		expect(
			session.evaluate({ ...episode('e3'), option: 'default', now: 1.5 * HOUR, idleMs: 0 })
		).toBe('prompt');

		session.continueAfterPrompt('e3', 1.5 * HOUR);
		expect(session.playedCount).toBe(1);

		// Même instant : la session a repris, aucun double dialogue.
		expect(
			session.evaluate({ ...episode('e4'), option: 'default', now: 1.5 * HOUR, idleMs: 0 })
		).toBe('play');
	});

	it('« Arrêter » ne compte pas l’item ni ne relance la session', () => {
		const session = new StillWatchingSession();

		for (let index = 0; index < 3; index += 1) {
			session.evaluate({
				...episode(`e${index}`),
				option: 'default',
				now: index * 30 * 60_000,
				idleMs: 0
			});
		}

		expect(
			session.evaluate({ ...episode('e3'), option: 'default', now: 1.5 * HOUR, idleMs: 0 })
		).toBe('prompt');
		session.stop();
		expect(session.playedCount).toBe(3);

		// Une nouvelle lecture (nouvelle page) repart d’une session vierge.
		session.reset(2 * HOUR);
		expect(session.playedCount).toBe(0);
		expect(
			session.evaluate({ ...episode('e9'), option: 'default', now: 2 * HOUR, idleMs: 0 })
		).toBe('play');
	});
});

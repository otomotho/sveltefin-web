import { describe, expect, it } from 'bun:test';

import {
	emitRatingWritten,
	onRatingWritten,
	resetRatingWritten,
	type RatingWrittenEvent
} from '../../src/lib/plugins/events.js';

const EVENT: RatingWrittenEvent = {
	itemId: 'movie-1',
	type: 'Movie',
	providerIds: { Tmdb: '603' },
	rating: 8
};

describe('bus d’événements des plugins', () => {
	it('publie aux abonnés et se désabonne proprement', () => {
		resetRatingWritten();
		const seen: RatingWrittenEvent[] = [];
		const off = onRatingWritten((event) => {
			seen.push(event);
		});

		emitRatingWritten(EVENT);
		off();
		emitRatingWritten({ ...EVENT, rating: null });

		expect(seen).toEqual([EVENT]);
		resetRatingWritten();
	});

	it('un abonné qui jette ne casse pas les autres ni l’émetteur', () => {
		resetRatingWritten();
		let calls = 0;
		onRatingWritten(() => {
			throw new Error('boom');
		});
		onRatingWritten(() => {
			calls += 1;
		});

		expect(() => emitRatingWritten(EVENT)).not.toThrow();
		expect(calls).toBe(1);
		resetRatingWritten();
	});
});

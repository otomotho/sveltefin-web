import { describe, expect, it } from 'bun:test';

import type { RatingWrittenEvent } from '../../src/lib/plugins/events.js';
import {
	queueKey,
	readQueue,
	readSimklSettings,
	tokenKey
} from '../../src/lib/plugins/simkl/model.js';
import { createSimklSync } from '../../src/lib/plugins/simkl/sync.svelte.js';
import { memoryStorage } from '../helpers/memory-storage';

const MOVIE: RatingWrittenEvent = {
	itemId: 'movie-1',
	type: 'Movie',
	providerIds: { Tmdb: '603' },
	rating: 8
};

function json(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json' }
	});
}

interface Call {
	readonly url: URL;
	readonly body: string | null;
}

function recorder(responses: Response[]): { calls: Call[]; fetchImpl: typeof fetch } {
	const calls: Call[] = [];
	const fetchImpl = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
		calls.push({ url: new URL(String(input)), body: typeof init.body === 'string' ? init.body : null });
		const response = responses.shift();
		if (!response) throw new Error('réponse Simkl manquante dans le test');
		return response;
	}) as typeof fetch;
	return { calls, fetchImpl };
}

function makeSync(
	overrides: {
		storage?: ReturnType<typeof memoryStorage>;
		responses?: Response[];
		now?: () => number;
	} = {}
) {
	const storage = overrides.storage ?? memoryStorage();
	const { calls, fetchImpl } = recorder(overrides.responses ?? []);
	const timers: Array<() => void> = [];
	const sync = createSimklSync({
		settings: { clientId: 'client-123' },
		userId: 'user-1',
		storage,
		fetchImpl,
		baseUrl: 'https://api.simkl.test',
		appName: 'sveltefin-web',
		appVersion: '1.2.3',
		now: overrides.now,
		retryDelayMs: 0,
		setTimer: (callback) => {
			timers.push(callback);
			return callback;
		},
		clearTimer: () => {}
	});
	return { sync, storage, calls, timers };
}

describe('Simkl — activation', () => {
	it('sans clientId non vide, le plugin est inerte', () => {
		expect(readSimklSettings({ sveltefin: { plugins: ['simkl'] } })).toBeNull();
		expect(readSimklSettings({ sveltefin: { simkl: { clientId: '   ' } } })).toBeNull();
		expect(readSimklSettings({ sveltefin: { simkl: { clientId: 'abc' } } })).toEqual({
			clientId: 'abc'
		});
	});
});

describe('Simkl — utilisateur non connecté', () => {
	it('sans token : la note reste locale, aucun appel, aucune file', async () => {
		const { sync, calls } = makeSync();

		await sync.handleRating(MOVIE);

		expect(calls).toEqual([]);
		expect(sync.queue).toEqual([]);
		expect(sync.token).toBeNull();
	});

	it('deux utilisateurs : le token de l’un ne déclenche rien pour l’autre', async () => {
		const storage = memoryStorage({ [tokenKey('user-1')]: 'token-user-1' });
		const user1 = makeSync({ storage, responses: [json({ added: { movies: 1 } }, 201)] });
		const user2Http = recorder([]);
		const user2 = createSimklSync({
			settings: { clientId: 'client-123' },
			userId: 'user-2',
			storage,
			fetchImpl: user2Http.fetchImpl,
			baseUrl: 'https://api.simkl.test',
			retryDelayMs: 0
		});

		await user2.handleRating(MOVIE);
		expect(user2.token).toBeNull();
		expect(user2.queue).toEqual([]);
		expect(user2Http.calls).toEqual([]);

		await user1.sync.handleRating(MOVIE);
		expect(user1.calls).toHaveLength(1);
		expect(user1.calls[0].body).toBe('{"movies":[{"rating":8,"ids":{"tmdb":"603"}}]}');
	});
});

describe('Simkl — push des notes', () => {
	it('pousse le corps exact après une écriture Jellyfin et vide la file', async () => {
		const { sync, storage, calls } = makeSync({
			storage: memoryStorage({ [tokenKey('user-1')]: 'token-abc' }),
			responses: [json({ added: { movies: 1 } }, 201)]
		});

		await sync.handleRating(MOVIE);

		expect(calls[0].url.pathname).toBe('/sync/ratings');
		expect(calls[0].body).toBe('{"movies":[{"rating":8,"ids":{"tmdb":"603"}}]}');
		expect(sync.queue).toEqual([]);
		expect(sync.pending).toBe(false);
		expect(readQueue(storage, 'user-1')).toEqual([]);
	});

	it('note retirée : POST /sync/ratings/remove avec les ids seuls', async () => {
		const { sync, calls } = makeSync({
			storage: memoryStorage({ [tokenKey('user-1')]: 'token-abc' }),
			responses: [json({ deleted: { movies: 1 } }, 201)]
		});

		await sync.handleRating({ ...MOVIE, rating: null });

		expect(calls[0].url.pathname).toBe('/sync/ratings/remove');
		expect(calls[0].body).toBe('{"movies":[{"ids":{"tmdb":"603"}}]}');
	});

	it('item sans ProviderIds : aucun appel, aucune file', async () => {
		const { sync, calls } = makeSync({
			storage: memoryStorage({ [tokenKey('user-1')]: 'token-abc' })
		});

		await sync.handleRating({ ...MOVIE, providerIds: {} });

		expect(calls).toEqual([]);
		expect(sync.queue).toEqual([]);
	});

	it('épisode ou type inconnu : aucun appel', async () => {
		const { sync, calls } = makeSync({
			storage: memoryStorage({ [tokenKey('user-1')]: 'token-abc' })
		});

		await sync.handleRating({ ...MOVIE, type: 'Episode' });

		expect(calls).toEqual([]);
	});

	it.each([429, 500])('HTTP %i : la note reste en file et l’indicateur reste en attente', async (status) => {
		const { sync, storage, calls } = makeSync({
			storage: memoryStorage({ [tokenKey('user-1')]: 'token-abc' }),
			responses: [json({ error: 'boom' }, status)]
		});

		await sync.handleRating(MOVIE);

		expect(calls).toHaveLength(1);
		expect(sync.pending).toBe(true);
		expect(sync.queue).toEqual([
			{ itemId: 'movie-1', kind: 'movies', idKey: 'tmdb', idValue: '603', rating: 8 }
		]);
		expect(readQueue(storage, 'user-1')).toHaveLength(1);
	});
});

describe('Simkl — retry borné au montage', () => {
	it('un montage retente au plus trois fois puis garde la file', async () => {
		const queued = [
			{ itemId: 'movie-1', kind: 'movies', idKey: 'tmdb', idValue: '603', rating: 8 }
		];
		const { sync, calls } = makeSync({
			storage: memoryStorage({
				[tokenKey('user-1')]: 'token-abc',
				[queueKey('user-1')]: JSON.stringify(queued)
			}),
			responses: [json({}, 500), json({}, 500), json({}, 500)]
		});

		await sync.start();

		expect(calls).toHaveLength(3);
		expect(sync.pending).toBe(true);
	});
});

describe('Simkl — PIN flow', () => {
	it('pending puis OK stocke le token sans exposer de secret', async () => {
		const storage = memoryStorage();
		const { sync, calls } = makeSync({
			storage,
			responses: [
				json({
					result: 'OK',
					user_code: '5G6JAH',
					verification_uri: 'https://simkl.com/pin',
					expires_in: 900,
					interval: 5
				}),
				json({ result: 'KO', message: 'Authorization pending' }),
				json({ result: 'OK', access_token: 'token-abc' })
			]
		});

		await sync.beginPin();
		expect(sync.pin).toMatchObject({ userCode: '5G6JAH' });
		expect(calls[0].url.pathname).toBe('/oauth/pin');

		await expect(sync.pollNow()).resolves.toEqual({ status: 'pending' });
		await expect(sync.pollNow()).resolves.toEqual({ status: 'ok', token: 'token-abc' });

		expect(sync.token).toBe('token-abc');
		expect(sync.pin).toBeNull();
		expect(storage.getItem(tokenKey('user-1'))).toBe('token-abc');
		expect(calls[2].url.pathname).toBe('/oauth/pin/5G6JAH');
	});

	it('expiration : arrête le poll sans nouvel appel réseau', async () => {
		let now = 0;
		const { sync, calls } = makeSync({
			now: () => now,
			responses: [
				json({
					result: 'OK',
					user_code: '5G6JAH',
					verification_uri: 'https://simkl.com/pin',
					expires_in: 900,
					interval: 5
				})
			]
		});

		await sync.beginPin();
		now = 900_001;

		await expect(sync.pollNow()).resolves.toEqual({ status: 'expired' });
		expect(sync.pin).toBeNull();
		expect(calls).toHaveLength(1);
	});
});

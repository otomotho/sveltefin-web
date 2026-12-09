import { describe, expect, it } from 'bun:test';

import type { RatingWrittenEvent } from '../../src/lib/plugins/events.js';
import {
	queueKey,
	readQueue,
	readSession,
	readSimklSettings,
	sessionKey
} from '../../src/lib/plugins/simkl/model.js';
import { createSimklSync } from '../../src/lib/plugins/simkl/sync.svelte.js';
import { memoryStorage } from '../helpers/memory-storage';

const SESSION = {
	accessToken: 'token-abc',
	refreshToken: 'refresh-abc',
	expiresAt: 9_999_999_999_999
};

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
		const storage = memoryStorage({ [sessionKey('user-1')]: JSON.stringify(SESSION) });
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
			storage: memoryStorage({ [sessionKey('user-1')]: JSON.stringify(SESSION) }),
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
			storage: memoryStorage({ [sessionKey('user-1')]: JSON.stringify(SESSION) }),
			responses: [json({ deleted: { movies: 1 } }, 201)]
		});

		await sync.handleRating({ ...MOVIE, rating: null });

		expect(calls[0].url.pathname).toBe('/sync/ratings/remove');
		expect(calls[0].body).toBe('{"movies":[{"ids":{"tmdb":"603"}}]}');
	});

	it('item sans ProviderIds : aucun appel, aucune file', async () => {
		const { sync, calls } = makeSync({
			storage: memoryStorage({ [sessionKey('user-1')]: JSON.stringify(SESSION) })
		});

		await sync.handleRating({ ...MOVIE, providerIds: {} });

		expect(calls).toEqual([]);
		expect(sync.queue).toEqual([]);
	});

	it('épisode ou type inconnu : aucun appel', async () => {
		const { sync, calls } = makeSync({
			storage: memoryStorage({ [sessionKey('user-1')]: JSON.stringify(SESSION) })
		});

		await sync.handleRating({ ...MOVIE, type: 'Episode' });

		expect(calls).toEqual([]);
	});

	it.each([429, 500])('HTTP %i : la note reste en file et l’indicateur reste en attente', async (status) => {
		const { sync, storage, calls } = makeSync({
			storage: memoryStorage({ [sessionKey('user-1')]: JSON.stringify(SESSION) }),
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
				[sessionKey('user-1')]: JSON.stringify(SESSION),
				[queueKey('user-1')]: JSON.stringify(queued)
			}),
			responses: [json({}, 500), json({}, 500), json({}, 500)]
		});

		await sync.start();

		expect(calls).toHaveLength(3);
		expect(sync.pending).toBe(true);
	});
});

describe('Simkl — device flow AUTH V2', () => {
	const DEVICE = {
		device_code: 'DEVICE_CODE',
		user_code: 'BDWP-HQPK',
		verification_uri: 'https://simkl.com/pin',
		verification_uri_complete: 'https://simkl.com/pin?user_code=BDWP-HQPK',
		expires_in: 900,
		interval: 5
	};

	it('pending puis OK stocke la session sans exposer de secret', async () => {
		const now = 1_000;
		const storage = memoryStorage();
		const { sync, calls } = makeSync({
			storage,
			now: () => now,
			responses: [
				json(DEVICE),
				json({ error: 'authorization_pending' }, 400),
				json({
					access_token: 'simkl_at_abc',
					refresh_token: 'simkl_rt_abc',
					expires_in: 604800,
					scope: 'media:read media:write'
				})
			]
		});

		await sync.beginDeviceAuth();
		expect(sync.auth).toMatchObject({ userCode: 'BDWP-HQPK' });
		expect(calls[0].url.pathname).toBe('/oauth2/device');

		await expect(sync.pollNow()).resolves.toEqual({ status: 'pending' });
		await expect(sync.pollNow()).resolves.toMatchObject({ status: 'ok' });

		expect(sync.connected).toBe(true);
		expect(sync.token).toBe('simkl_at_abc');
		expect(sync.auth).toBeNull();
		expect(readSession(storage, 'user-1')).toEqual({
			accessToken: 'simkl_at_abc',
			refreshToken: 'simkl_rt_abc',
			expiresAt: now + 604800_000
		});
		expect(calls[2].url.pathname).toBe('/oauth2/token');
	});

	it('slow_down ajoute 5 s à l’intervalle de poll', async () => {
		const { sync } = makeSync({
			responses: [json(DEVICE), json({ error: 'slow_down' }, 400)]
		});

		await sync.beginDeviceAuth();
		await sync.pollNow();

		expect(sync.auth?.intervalSeconds).toBe(10);
	});

	it('expiration : arrête le poll sans nouvel appel réseau', async () => {
		let now = 0;
		const { sync, calls } = makeSync({
			now: () => now,
			responses: [json(DEVICE)]
		});

		await sync.beginDeviceAuth();
		now = 900_001;

		await expect(sync.pollNow()).resolves.toEqual({ status: 'expired' });
		expect(sync.auth).toBeNull();
		expect(calls).toHaveLength(1);
	});
});

describe('Simkl — rafraîchissement de la session', () => {
	it('session expirée : rafraîchit avant de pousser la note', async () => {
		const storage = memoryStorage({
			[sessionKey('user-1')]: JSON.stringify({ ...SESSION, expiresAt: 1 })
		});
		const { sync, calls } = makeSync({
			storage,
			responses: [
				json({ access_token: 'simkl_at_new', expires_in: 604800 }),
				json({ added: { movies: 1 } }, 201)
			]
		});

		await sync.handleRating(MOVIE);

		expect(new URLSearchParams(String(calls[0].body)).get('grant_type')).toBe('refresh_token');
		expect(calls[1].url.pathname).toBe('/sync/ratings');
		expect(readSession(storage, 'user-1')?.accessToken).toBe('simkl_at_new');
	});

	it('refresh token refusé : session effacée, file vide, aucun push', async () => {
		const storage = memoryStorage({
			[sessionKey('user-1')]: JSON.stringify({ ...SESSION, expiresAt: 1 })
		});
		const { sync, calls } = makeSync({
			storage,
			responses: [json({ error: 'invalid_grant' }, 400)]
		});

		await sync.handleRating(MOVIE);

		expect(calls).toHaveLength(1);
		expect(sync.connected).toBe(false);
		expect(readSession(storage, 'user-1')).toBeNull();
		expect(sync.queue).toEqual([]);
	});
});

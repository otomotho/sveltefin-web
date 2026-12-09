import { describe, expect, it } from 'bun:test';

import {
	pollPin,
	pushRating,
	removeBody,
	removeRating,
	requestPin,
	ratingBody,
	simklUrl,
	type SimklClientConfig
} from '../../src/lib/plugins/simkl/api.js';
import { targetFromRatingEvent } from '../../src/lib/plugins/simkl/model.js';

const CONFIG: SimklClientConfig = {
	clientId: 'client-123',
	appName: 'sveltefin-web',
	appVersion: '1.2.3',
	baseUrl: 'https://api.simkl.test'
};

interface Call {
	readonly url: URL;
	readonly init: RequestInit;
}

function recorder(responses: Response[]): { calls: Call[]; fetchImpl: typeof fetch } {
	const calls: Call[] = [];
	const fetchImpl = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
		calls.push({ url: new URL(String(input)), init });
		const response = responses.shift();
		if (!response) throw new Error('réponse Simkl manquante dans le test');
		return response;
	}) as typeof fetch;
	return { calls, fetchImpl };
}

function json(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json' }
	});
}

const movieTarget = targetFromRatingEvent({
	itemId: 'movie-1',
	type: 'Movie',
	providerIds: { Tmdb: '603' },
	rating: 8
})!;

const showTarget = targetFromRatingEvent({
	itemId: 'series-1',
	type: 'Series',
	providerIds: { Imdb: 'tt1234567' },
	rating: null
})!;

describe('Simkl — URL et paramètres requis', () => {
	it('met client_id, app-name et app-version en query', () => {
		const url = new URL(simklUrl(CONFIG, '/oauth/pin'));

		expect(url.origin + url.pathname).toBe('https://api.simkl.test/oauth/pin');
		expect(url.searchParams.get('client_id')).toBe('client-123');
		expect(url.searchParams.get('app-name')).toBe('sveltefin-web');
		expect(url.searchParams.get('app-version')).toBe('1.2.3');
	});
});

describe('Simkl — PIN flow', () => {
	it('demande un code et renvoie user_code, verification_uri, expires_in et interval', async () => {
		const { calls, fetchImpl } = recorder([
			json({
				result: 'OK',
				device_code: 'DEVICE_CODE',
				user_code: '5G6JAH',
				verification_uri: 'https://simkl.com/pin',
				expires_in: 900,
				interval: 5
			})
		]);

		const pin = await requestPin({ ...CONFIG, fetchImpl });

		expect(pin).toEqual({
			userCode: '5G6JAH',
			verificationUri: 'https://simkl.com/pin',
			expiresIn: 900,
			interval: 5
		});
		expect(calls[0].init.method).toBe('GET');
		expect(new Headers(calls[0].init.headers).get('User-Agent')).toBe('sveltefin-web/1.2.3');
		expect(new Headers(calls[0].init.headers).has('Authorization')).toBe(false);
	});

	it('polls pending puis OK avec le token', async () => {
		const { calls, fetchImpl } = recorder([
			json({ result: 'KO', message: 'Authorization pending' }),
			json({ result: 'OK', access_token: 'token-abc' })
		]);
		const config = { ...CONFIG, fetchImpl };

		await expect(pollPin('5G6JAH', config)).resolves.toEqual({ status: 'pending' });
		await expect(pollPin('5G6JAH', config)).resolves.toEqual({
			status: 'ok',
			token: 'token-abc'
		});
		expect(calls[1].url.pathname).toBe('/oauth/pin/5G6JAH');
	});

	it('un code inconnu (forme d’initialisation) est expiré', async () => {
		const { fetchImpl } = recorder([
			json({
				result: 'OK',
				device_code: 'DEVICE_CODE',
				user_code: 'NEWCODE',
				verification_uri: 'https://simkl.com/pin',
				expires_in: 900,
				interval: 5
			})
		]);

		await expect(pollPin('OLD', { ...CONFIG, fetchImpl })).resolves.toEqual({
			status: 'expired'
		});
	});
});

describe('Simkl — corps exacts', () => {
	it('les constructions de corps sont octet pour octet celles de la spec', () => {
		expect(JSON.stringify(ratingBody(movieTarget, 8))).toBe(
			'{"movies":[{"rating":8,"ids":{"tmdb":"603"}}]}'
		);
		expect(JSON.stringify(removeBody(showTarget))).toBe(
			'{"shows":[{"ids":{"imdb":"tt1234567"}}]}'
		);
	});

	it('POST /sync/ratings : query, User-Agent, Bearer et corps exact', async () => {
		const { calls, fetchImpl } = recorder([json({ added: { movies: 1 } }, 201)]);

		await pushRating(movieTarget, 8, 'token-abc', { ...CONFIG, fetchImpl });

		const [call] = calls;
		expect(call.url.pathname).toBe('/sync/ratings');
		expect(call.url.searchParams.get('client_id')).toBe('client-123');
		expect(call.url.searchParams.get('app-name')).toBe('sveltefin-web');
		expect(call.url.searchParams.get('app-version')).toBe('1.2.3');
		const headers = new Headers(call.init.headers);
		expect(headers.get('Authorization')).toBe('Bearer token-abc');
		expect(headers.get('User-Agent')).toBe('sveltefin-web/1.2.3');
		expect(headers.get('Content-Type')).toBe('application/json');
		expect(call.init.body).toBe('{"movies":[{"rating":8,"ids":{"tmdb":"603"}}]}');
	});

	it('POST /sync/ratings/remove : ids seuls, jamais rating ni 0', async () => {
		const { calls, fetchImpl } = recorder([json({ deleted: { shows: 1 } }, 201)]);

		await removeRating(showTarget, 'token-abc', { ...CONFIG, fetchImpl });

		const [call] = calls;
		expect(call.url.pathname).toBe('/sync/ratings/remove');
		expect(call.init.body).toBe('{"shows":[{"ids":{"imdb":"tt1234567"}}]}');
		expect(String(call.init.body)).not.toContain('rating');
		expect(String(call.init.body)).not.toContain('"0"');
	});

	it('429 et 500 sont retryables, 401 est une erreur d’authentification', async () => {
		for (const [status, kind] of [
			[429, 'retryable'],
			[500, 'retryable'],
			[401, 'auth']
		] as const) {
			const { fetchImpl } = recorder([json({ error: 'boom' }, status)]);
			await expect(
				pushRating(movieTarget, 8, 'token-abc', { ...CONFIG, fetchImpl })
			).rejects.toMatchObject({ kind, status });
		}
	});
});

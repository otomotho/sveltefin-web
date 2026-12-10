import { describe, expect, it } from 'bun:test';

import {
	pollDeviceToken,
	pushRating,
	refreshTokens,
	removeBody,
	removeRating,
	requestDeviceCode,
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
		const url = new URL(simklUrl(CONFIG, '/sync/ratings'));

		expect(url.origin + url.pathname).toBe('https://api.simkl.test/sync/ratings');
		expect(url.searchParams.get('client_id')).toBe('client-123');
		expect(url.searchParams.get('app-name')).toBe('sveltefin-web');
		expect(url.searchParams.get('app-version')).toBe('1.2.3');
	});
});

describe('Simkl — device flow AUTH V2', () => {
	it('demande un code et renvoie user_code, les deux URLs, expires_in et interval', async () => {
		const { calls, fetchImpl } = recorder([
			json({
				device_code: 'DEVICE_CODE',
				user_code: 'BDWP-HQPK',
				verification_uri: 'https://simkl.com/pin',
				verification_uri_complete: 'https://simkl.com/pin?user_code=BDWP-HQPK',
				expires_in: 900,
				interval: 5
			})
		]);

		const code = await requestDeviceCode({ ...CONFIG, fetchImpl });

		expect(code).toEqual({
			deviceCode: 'DEVICE_CODE',
			userCode: 'BDWP-HQPK',
			verificationUri: 'https://simkl.com/pin',
			verificationUriComplete: 'https://simkl.com/pin?user_code=BDWP-HQPK',
			expiresIn: 900,
			interval: 5
		});
		const [call] = calls;
		expect(call.url.pathname).toBe('/oauth2/device');
		expect(call.init.method).toBe('POST');
		const form = new URLSearchParams(String(call.init.body));
		expect(form.get('client_id')).toBe('client-123');
		expect(form.get('scope')).toBe('media:read media:write');
		expect(new Headers(call.init.headers).get('User-Agent')).toBe('sveltefin-web/1.2.3');
		expect(new Headers(call.init.headers).has('Authorization')).toBe(false);
	});

	it('poll : pending, slow_down, expiré puis jetons', async () => {
		const { calls, fetchImpl } = recorder([
			json({ error: 'authorization_pending' }, 400),
			json({ error: 'slow_down' }, 400),
			json({ error: 'expired_token' }, 400),
			json({
				access_token: 'simkl_at_abc',
				refresh_token: 'simkl_rt_abc',
				expires_in: 604800,
				scope: 'media:read media:write'
			})
		]);
		const config = { ...CONFIG, fetchImpl };

		await expect(pollDeviceToken('DEVICE_CODE', config)).resolves.toEqual({ status: 'pending' });
		await expect(pollDeviceToken('DEVICE_CODE', config)).resolves.toEqual({
			status: 'slow_down'
		});
		await expect(pollDeviceToken('DEVICE_CODE', config)).resolves.toEqual({ status: 'expired' });
		await expect(pollDeviceToken('DEVICE_CODE', config)).resolves.toEqual({
			status: 'ok',
			grant: {
				accessToken: 'simkl_at_abc',
				refreshToken: 'simkl_rt_abc',
				expiresIn: 604800,
				scope: 'media:read media:write'
			}
		});
		const form = new URLSearchParams(String(calls[3].init.body));
		expect(form.get('grant_type')).toBe('urn:ietf:params:oauth:grant-type:device_code');
		expect(form.get('client_id')).toBe('client-123');
		expect(form.get('device_code')).toBe('DEVICE_CODE');
		expect(calls[3].url.pathname).toBe('/oauth2/token');
	});

	it('invalid_client au poll est une erreur d’authentification', async () => {
		const { fetchImpl } = recorder([json({ error: 'invalid_client' }, 401)]);

		await expect(pollDeviceToken('DEVICE_CODE', { ...CONFIG, fetchImpl })).rejects.toMatchObject(
			{ kind: 'auth', status: 401 }
		);
	});

	it('refresh : garde le refresh token si la réponse n’en renvoie pas', async () => {
		const { calls, fetchImpl } = recorder([
			json({ access_token: 'simkl_at_new', expires_in: 604800, scope: 'media:read media:write' })
		]);

		const grant = await refreshTokens('simkl_rt_abc', { ...CONFIG, fetchImpl });

		expect(grant).toEqual({
			accessToken: 'simkl_at_new',
			refreshToken: 'simkl_rt_abc',
			expiresIn: 604800,
			scope: 'media:read media:write'
		});
		const form = new URLSearchParams(String(calls[0].init.body));
		expect(form.get('grant_type')).toBe('refresh_token');
		expect(form.get('refresh_token')).toBe('simkl_rt_abc');
	});

	it('refresh refusé (invalid_grant) est une erreur d’authentification', async () => {
		const { fetchImpl } = recorder([json({ error: 'invalid_grant' }, 400)]);

		await expect(refreshTokens('mort', { ...CONFIG, fetchImpl })).rejects.toMatchObject({
			kind: 'auth'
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

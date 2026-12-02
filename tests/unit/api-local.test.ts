import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';
import { fetchLocalJson } from '../../src/lib/api/index.js';
import { server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const BASE = 'http://config.test/app/';

describe('fetchLocalJson — assets locaux', () => {
	it('résout un chemin relatif contre la base fournie', async () => {
		server.use(
			http.get(`${BASE}config.json`, () =>
				HttpResponse.json({ servers: ['http://alpha.test'] })
			)
		);

		await expect(fetchLocalJson('config.json', { baseUrl: BASE })).resolves.toEqual({
			servers: ['http://alpha.test']
		});
	});

	it('résout un sous-chemin relatif', async () => {
		server.use(http.get(`${BASE}sub/config.json`, () => HttpResponse.json({ ok: true })));

		await expect(fetchLocalJson('sub/config.json', { baseUrl: BASE })).resolves.toEqual({
			ok: true
		});
	});

	it('retourne null pour une réponse non-JSON', async () => {
		server.use(
			http.get(
				`${BASE}config.json`,
				() =>
					new HttpResponse('<html>pas du json</html>', {
						status: 200,
						headers: { 'content-type': 'text/html' }
					})
			)
		);

		await expect(fetchLocalJson('config.json', { baseUrl: BASE })).resolves.toBeNull();
	});

	it('retourne null sur une panne réseau', async () => {
		server.use(http.get(`${BASE}config.json`, () => HttpResponse.error()));

		await expect(fetchLocalJson('config.json', { baseUrl: BASE })).resolves.toBeNull();
	});

	it('retourne null quand le fichier est absent', async () => {
		server.use(
			http.get(`${BASE}config.json`, () => new HttpResponse(null, { status: 404 }))
		);

		await expect(fetchLocalJson('config.json', { baseUrl: BASE })).resolves.toBeNull();
	});

	it('refuse une URL absolue (seuls les assets relatifs sont lus)', async () => {
		await expect(
			fetchLocalJson('http://alpha.test/config.json', { baseUrl: BASE })
		).rejects.toThrow(TypeError);
		await expect(fetchLocalJson('//alpha.test/config.json', { baseUrl: BASE })).rejects.toThrow(
			TypeError
		);
	});
});

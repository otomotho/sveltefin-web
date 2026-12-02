import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';
import { loadConfigCandidates } from '../../src/lib/connection/index.js';
import { server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const CONFIG_BASE = 'http://config.test/';

describe('config.json — serveurs déclarés', () => {
	it('lit les URLs de servers[] dans l’ordre du fichier', async () => {
		server.use(
			http.get(`${CONFIG_BASE}config.json`, () =>
				HttpResponse.json({
					servers: ['  Http://alpha.test:8096/ ', 'https://beta.test'],
					multiserver: true
				})
			)
		);

		const candidates = await loadConfigCandidates({ baseUrl: CONFIG_BASE });

		expect(candidates).toEqual([
			{
				source: 'config',
				url: 'http://alpha.test:8096',
				mode: 2,
				manualAddressOnly: true
			},
			{
				source: 'config',
				url: 'https://beta.test',
				mode: 2,
				manualAddressOnly: true
			}
		]);
	});

	it('tolère un config.json absent (404) sans jeter', async () => {
		server.use(
			http.get(`${CONFIG_BASE}config.json`, () => new HttpResponse(null, { status: 404 }))
		);

		await expect(loadConfigCandidates({ baseUrl: CONFIG_BASE })).resolves.toEqual([]);
	});

	it('tolère un JSON invalide sans jeter', async () => {
		server.use(
			http.get(
				`${CONFIG_BASE}config.json`,
				() => new HttpResponse('{ pas du json', { status: 200 })
			)
		);

		await expect(loadConfigCandidates({ baseUrl: CONFIG_BASE })).resolves.toEqual([]);
	});

	it('tolère une panne réseau sans jeter', async () => {
		server.use(http.get(`${CONFIG_BASE}config.json`, () => HttpResponse.error()));

		await expect(loadConfigCandidates({ baseUrl: CONFIG_BASE })).resolves.toEqual([]);
	});

	it('ignore servers absent, non tableau ou composé de valeurs non textuelles', async () => {
		server.use(
			http.get(`${CONFIG_BASE}config.json`, () =>
				HttpResponse.json({ servers: ['http://ok.test', '', 42, null, 'http://deux.test'] })
			)
		);

		const candidates = await loadConfigCandidates({ baseUrl: CONFIG_BASE });
		expect(candidates.map((candidate) => candidate.url)).toEqual([
			'http://ok.test',
			'http://deux.test'
		]);

		server.use(http.get(`${CONFIG_BASE}config.json`, () => HttpResponse.json({ servers: {} })));
		expect(await loadConfigCandidates({ baseUrl: CONFIG_BASE })).toEqual([]);

		server.use(http.get(`${CONFIG_BASE}config.json`, () => HttpResponse.json({})));
		expect(await loadConfigCandidates({ baseUrl: CONFIG_BASE })).toEqual([]);
	});
});
